import { Router } from 'express';
import { z } from 'zod';
import { setAuditContext } from '../db/audit-context.js';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination } from '../http/pagination.js';
import { currentRequestId } from '../http/request-context.js';
import { requireRoles } from '../security/rbac.js';
import {
  actor,
  assertCategory,
  assertProduct,
  idParam,
  money,
  optionalText,
  parseBody,
  sellerOwnsProduct,
  sendAsync,
} from './common.js';

const categorySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(4000).nullable().optional(),
    sup_id_category: z.number().int().positive().nullable().optional(),
    status: z.boolean().optional(),
  })
  .strict();

const productSchema = z
  .object({
    sku: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(250),
    description: z.string().trim().max(10000).nullable().optional(),
    current_price: z.coerce.number().min(0).max(9999999999),
    current_stock: z.coerce.number().int().min(0).max(2147483647),
    category_id: z.number().int().positive(),
    type_ownership: z.enum(['Owner', 'Reseller', 'Distributor']).default('Owner'),
  })
  .strict();

const productPatchSchema = productSchema.partial().strict();

const providerSchema = z
  .object({
    user_id: z.number().int().positive(),
    type_ownership: z.enum(['Owner', 'Reseller', 'Distributor']).default('Reseller'),
  })
  .strict();

const productCategorySchema = z.object({ category_id: z.number().int().positive() }).strict();

/** Rutas de catálogo que no requieren JWT. Solo lectura. */
export function publicCatalogRouter(pg: PostgresStore, mongo: MongoStore): Router {
  const router = Router();
  const reviews = mongo.db.collection('col_products_reviews');

  router.get('/categories', sendAsync(async (req, res) => {
    const parent = req.query.parent_id === undefined ? null : Number(req.query.parent_id);
    if (parent !== null && (!Number.isSafeInteger(parent) || parent < 1)) {
      throw new AppError(422, 'INVALID_FILTER', 'parent_id no válido');
    }
    const data = await rows(
      pg,
      `SELECT id, name, description, sup_id_category, creation_date, last_update
         FROM public.tbc_categories
        WHERE status = TRUE AND (:parentId IS NULL OR sup_id_category = :parentId)
        ORDER BY name ASC`,
      { parentId: parent },
    );
    res.json({ data });
  }));

  router.get('/categories/:id', sendAsync(async (req, res) => {
    const categoryId = idParam(req.params.id);
    const category = await one(
      pg,
      `SELECT id, name, description, sup_id_category, creation_date, last_update
         FROM public.tbc_categories WHERE id = :id AND status = TRUE`,
      { id: categoryId },
    );
    if (!category) throw new AppError(404, 'NOT_FOUND', 'Categoría no encontrada');
    res.json({ category });
  }));

  router.get('/products', sendAsync(async (req, res) => {
    const { page, limit, offset } = pageParams(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const categoryId = req.query.category_id === undefined ? null : Number(req.query.category_id);
    const sellerId = req.query.seller_id === undefined ? null : Number(req.query.seller_id);
    const minPrice = req.query.min_price === undefined ? null : Number(req.query.min_price);
    const maxPrice = req.query.max_price === undefined ? null : Number(req.query.max_price);
    for (const [name, value] of [['category_id', categoryId], ['seller_id', sellerId]] as const) {
      if (value !== null && (!Number.isSafeInteger(value) || value < 1)) {
        throw new AppError(422, 'INVALID_FILTER', `${name} no válido`);
      }
    }
    if (
      (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) ||
      (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0)) ||
      (minPrice !== null && maxPrice !== null && minPrice > maxPrice)
    ) {
      throw new AppError(422, 'INVALID_FILTER', 'Rango de precio no válido');
    }
    const filter = `
      p.status = TRUE
      AND (:search = '' OR p.name ILIKE :pattern OR p.sku ILIKE :pattern)
      AND (:categoryId IS NULL OR EXISTS (
        SELECT 1 FROM public.tbd_products_categories pc
         WHERE pc.product_id = p.id AND pc.category_id = :categoryId AND pc.status = TRUE))
      AND (:sellerId IS NULL OR EXISTS (
        SELECT 1 FROM public.tbd_products_users_providers pu
         WHERE pu.product_id = p.id AND pu.user_id = :sellerId AND pu.status = TRUE))
      AND (:minPrice IS NULL OR p.current_price >= :minPrice)
      AND (:maxPrice IS NULL OR p.current_price <= :maxPrice)`;
    const values = { search, pattern: `%${search}%`, categoryId, sellerId, minPrice, maxPrice, limit, offset };
    const data = await rows(
      pg,
      `SELECT p.id, p.sku, p.name, p.description, p.current_price, p.current_stock,
              p.creation_date, p.last_update
         FROM public.tb_products p
        WHERE ${filter}
        ORDER BY p.id DESC LIMIT :limit OFFSET :offset`,
      values,
    );
    const total = await one<{ count: string }>(
      pg,
      `SELECT COUNT(*)::text AS count FROM public.tb_products p WHERE ${filter}`,
      values,
    );
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.get('/products/:id', sendAsync(async (req, res) => {
    const productId = idParam(req.params.id);
    const product = await one(
      pg,
      `SELECT p.id, p.sku, p.name, p.description, p.current_price, p.current_stock,
              p.creation_date, p.last_update
         FROM public.tb_products p WHERE p.id = :id AND p.status = TRUE`,
      { id: productId },
    );
    if (!product) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    const categories = await rows(
      pg,
      `SELECT c.id, c.name FROM public.tbd_products_categories pc
         JOIN public.tbc_categories c ON c.id = pc.category_id
        WHERE pc.product_id = :id AND pc.status = TRUE`,
      { id: productId },
    );
    res.json({ product, categories });
  }));

  router.get('/products/:id/reviews', sendAsync(async (req, res) => {
    const productId = idParam(req.params.id);
    await assertProduct(pg, productId);
    const { page, limit, offset } = pageParams(req);
    const filter: Record<string, unknown> = { product_id: productId };
    if (req.query.rating !== undefined) {
      const rating = Number(req.query.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new AppError(422, 'INVALID_FILTER', 'rating debe ser 1-5');
      }
      filter.rating = rating;
    }
    const [data, total] = await Promise.all([
      reviews.find(filter).sort({ created_at: -1, _id: -1 }).skip(offset).limit(limit).toArray(),
      reviews.countDocuments(filter),
    ]);
    res.json({ data, pagination: pagination(page, limit, total) });
  }));

  router.get('/products/:id/reviews/:reviewId', sendAsync(async (req, res) => {
    const productId = idParam(req.params.id);
    const { ObjectId } = await import('mongodb');
    const reviewId = req.params.reviewId;
    if (typeof reviewId !== 'string' || !ObjectId.isValid(reviewId)) {
      throw new AppError(400, 'INVALID_DOCUMENT_ID', 'Id MongoDB no válido');
    }
    const review = await reviews.findOne({ _id: new ObjectId(reviewId), product_id: productId });
    if (!review) throw new AppError(404, 'NOT_FOUND', 'Reseña no encontrada');
    res.json({ review });
  }));

  return router;
}

/** Mutaciones de catálogo; siempre detrás de requireAuth. */
export function catalogAdminRouter(pg: PostgresStore): Router {
  const router = Router();

  router.post('/categories', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(categorySchema, req.body);
    if (body.sup_id_category) await assertCategory(pg, body.sup_id_category);
    const category = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbc_categories(name, description, sup_id_category, status)
         VALUES (:name, :description, :parentId, :status)
         RETURNING id, name, description, sup_id_category, status`,
        {
          name: body.name,
          description: body.description ?? null,
          parentId: body.sup_id_category ?? null,
          status: body.status ?? true,
        },
        transaction,
      );
    });
    res.status(201).json({ category });
  }));

  router.patch('/categories/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const categoryId = idParam(req.params.id);
    const body = parseBody(categorySchema.partial().strict(), req.body);
    if (body.sup_id_category === categoryId) {
      throw new AppError(422, 'INVALID_PARENT', 'Una categoría no puede ser su propio padre');
    }
    if (body.sup_id_category) await assertCategory(pg, body.sup_id_category);
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: categoryId };
    if (body.name !== undefined) {
      fields.push('name = :name');
      values.name = body.name;
    }
    if (body.description !== undefined) {
      fields.push('description = :description');
      values.description = body.description;
    }
    if (body.sup_id_category !== undefined) {
      fields.push('sup_id_category = :parentId');
      values.parentId = body.sup_id_category;
    }
    if (body.status !== undefined) {
      fields.push('status = :status');
      values.status = body.status;
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const category = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbc_categories SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, name, description, sup_id_category, status, last_update`,
        values,
        transaction,
      );
    });
    if (!category) throw new AppError(404, 'NOT_FOUND', 'Categoría no encontrada');
    res.json({ category });
  }));

  router.delete('/categories/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const categoryId = idParam(req.params.id);
    const category = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbc_categories SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: categoryId },
        transaction,
      );
    });
    if (!category) throw new AppError(404, 'NOT_FOUND', 'Categoría no encontrada');
    res.status(204).end();
  }));

  router.post('/products', requireRoles('seller', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(productSchema, req.body);
    if (current.role === 'seller') {
      // El vendedor solo puede registrarse a sí mismo como proveedor.
      body.type_ownership = 'Owner';
    }
    await assertCategory(pg, body.category_id);
    const product = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const created = await one<{ id: number }>(
        pg,
        `INSERT INTO public.tb_products(sku, name, description, current_price, current_stock, status)
         VALUES (:sku, :name, :description, :price, :stock, TRUE)
         RETURNING id`,
        {
          sku: body.sku,
          name: body.name,
          description: body.description ?? null,
          price: body.current_price,
          stock: body.current_stock,
        },
        transaction,
      );
      if (!created) throw new AppError(500, 'PRODUCT_CREATE_FAILED', 'No fue posible crear el producto');
      await execute(
        pg,
        `INSERT INTO public.tbd_products_users_providers
           (user_id, product_id, type_ownership, status, avalaible_date)
         VALUES (:userId, :productId, :ownership, TRUE, CURRENT_TIMESTAMP)`,
        { userId: current.id, productId: created.id, ownership: body.type_ownership },
        transaction,
      );
      await execute(
        pg,
        `INSERT INTO public.tbd_products_categories(product_id, category_id, status)
         VALUES (:productId, :categoryId, TRUE)`,
        { productId: created.id, categoryId: body.category_id },
        transaction,
      );
      return one(
        pg,
        `SELECT id, sku, name, description, current_price, current_stock, status, creation_date
           FROM public.tb_products WHERE id = :id`,
        { id: created.id },
        transaction,
      );
    });
    res.status(201).json({ product });
  }));

  router.patch('/products/:id', requireRoles('seller', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    if (current.role === 'seller' && !(await sellerOwnsProduct(pg, current.id, productId))) {
      throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    }
    const body = parseBody(productPatchSchema, req.body);
    if (body.category_id !== undefined) await assertCategory(pg, body.category_id);
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: productId };
    const mapping: Record<string, string> = {
      sku: 'sku',
      name: 'name',
      description: 'description',
      current_price: 'current_price',
      current_stock: 'current_stock',
    };
    for (const [key, column] of Object.entries(mapping)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (!fields.length && body.category_id === undefined) {
      throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    }
    const product = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      let updated: unknown = null;
      if (fields.length) {
        updated = await one(
          pg,
          `UPDATE public.tb_products SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
            WHERE id = :id AND status = TRUE
            RETURNING id, sku, name, description, current_price, current_stock, status, last_update`,
          values,
          transaction,
        );
        if (!updated) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
      }
      if (body.category_id !== undefined) {
        const exists = await one<{ id: number }>(
          pg,
          'SELECT id FROM public.tb_products WHERE id = :id AND status = TRUE',
          { id: productId },
          transaction,
        );
        if (!exists) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
        await execute(
          pg,
          `INSERT INTO public.tbd_products_categories(product_id, category_id, status)
           VALUES (:productId, :categoryId, TRUE)
           ON CONFLICT (product_id, category_id)
           DO UPDATE SET status = TRUE, last_update = CURRENT_TIMESTAMP`,
          { productId, categoryId: body.category_id },
          transaction,
        );
      }
      return updated ?? one(
        pg,
        `SELECT id, sku, name, description, current_price, current_stock, status, last_update
           FROM public.tb_products WHERE id = :id`,
        { id: productId },
        transaction,
      );
    });
    res.json({ product });
  }));

  router.delete('/products/:id', requireRoles('seller', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    if (current.role === 'seller' && !(await sellerOwnsProduct(pg, current.id, productId))) {
      throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    }
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_products SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: productId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    res.status(204).end();
  }));

  // ------------------------- Relaciones de producto -----------------------
  router.get('/products/:id/providers', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const productId = idParam(req.params.id);
    const data = await rows(
      pg,
      `SELECT user_id, product_id, type_ownership, status, avalaible_date, creation_date
         FROM public.tbd_products_users_providers WHERE product_id = :productId`,
      { productId },
    );
    res.json({ data });
  }));

  router.post('/products/:id/providers', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const body = parseBody(providerSchema, req.body);
    await assertProduct(pg, productId);
    const provider = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbd_products_users_providers
           (user_id, product_id, type_ownership, status, avalaible_date)
         VALUES (:userId, :productId, :ownership, TRUE, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id, product_id)
         DO UPDATE SET type_ownership = EXCLUDED.type_ownership, status = TRUE,
                       last_update = CURRENT_TIMESTAMP
         RETURNING user_id, product_id, type_ownership, status, avalaible_date`,
        { userId: body.user_id, productId, ownership: body.type_ownership },
        transaction,
      );
    });
    res.status(201).json({ provider });
  }));

  router.delete('/products/:id/providers/:userId', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const userId = idParam(req.params.userId, 'userId');
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_products_users_providers
            SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE user_id = :userId AND product_id = :productId AND status = TRUE
          RETURNING user_id, product_id`,
        { userId, productId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Proveedor no encontrado para el producto');
    res.status(204).end();
  }));

  router.post('/products/:id/categories', requireRoles('seller', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const body = parseBody(productCategorySchema, req.body);
    if (current.role === 'seller' && !(await sellerOwnsProduct(pg, current.id, productId))) {
      throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    }
    await assertProduct(pg, productId);
    if (body.category_id !== undefined) await assertCategory(pg, body.category_id);
    const relation = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbd_products_categories(product_id, category_id, status)
         VALUES (:productId, :categoryId, TRUE)
         ON CONFLICT (product_id, category_id)
         DO UPDATE SET status = TRUE, last_update = CURRENT_TIMESTAMP
         RETURNING product_id, category_id, status`,
        { productId, categoryId: body.category_id },
        transaction,
      );
    });
    res.status(201).json({ product_category: relation });
  }));

  router.delete('/products/:id/categories/:categoryId', requireRoles('seller', 'admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const productId = idParam(req.params.id);
    const categoryId = idParam(req.params.categoryId, 'categoryId');
    if (current.role === 'seller' && !(await sellerOwnsProduct(pg, current.id, productId))) {
      throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    }
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_products_categories
            SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE product_id = :productId AND category_id = :categoryId AND status = TRUE
          RETURNING product_id, category_id`,
        { productId, categoryId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Relación producto-categoría no encontrada');
    res.status(204).end();
  }));

  return router;
}
