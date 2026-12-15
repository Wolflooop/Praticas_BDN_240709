import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { Int32 } from 'mongodb';
import { fakerES as faker } from '@faker-js/faker';
import { z } from 'zod';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { setAuditContext } from '../db/audit-context.js';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { currentRequestId } from '../http/request-context.js';
import { requireRoles } from '../security/rbac.js';
import { parseBody, sendAsync } from './common.js';
import { processOutboxOnce } from './hybrid.js';

type Entity = 'users' | 'products' | 'orders' | 'addresses' | 'reviews' | 'tracking';

interface Job {
  id: string;
  entity: Entity | 'all';
  requested: number;
  processed: number;
  failed: number;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  detail: Record<string, number>;
}

const requestSchema = z
  .object({
    entity: z.enum(['users', 'products', 'orders', 'addresses', 'reviews', 'tracking', 'all']).default('all'),
    count: z.number().int().min(1).max(50000),
  })
  .strict();

export function simulationRouter(pg: PostgresStore, mongo: MongoStore, env: Env, logger: Logger): Router {
  const router = Router();
  router.use(requireRoles('superadmin'));

  const jobs = new Map<string, Job>();
  // Hash único de costo bajo: los datos son sintéticos y no representan cuentas reales.
  const simulatedPasswordHash = bcrypt.hashSync('Simulacion-2026!', 4);

  async function createUsers(count: number, job: Job): Promise<number> {
    let created = 0;
    for (let index = 0; index < count; index += 1) {
      const email = `sim.${Date.now()}.${job.id.slice(0, 8)}.${index}@example.test`.toLowerCase();
      const nick = `sim_${job.id.slice(0, 6)}_${index}`.slice(0, 50);
      try {
        await pg.withTransaction(async (transaction) => {
          await setAuditContext(pg, transaction, null, job.id);
          const user = await one<{ id: number }>(
            pg,
            `INSERT INTO public.tb_users(email, nick, password, status)
             VALUES (:email, :nick, :password, TRUE) RETURNING id`,
            { email, nick, password: simulatedPasswordHash },
            transaction,
          );
          if (!user) throw new Error('user');
          await execute(
            pg,
            `INSERT INTO public.api_user_roles(user_id, role, active)
             VALUES (:userId, 'common', TRUE)`,
            { userId: user.id },
            transaction,
          );
        });
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.users_failed = (job.detail.users_failed ?? 0) + 1;
      }
    }
    job.detail.users = (job.detail.users ?? 0) + created;
    return created;
  }

  async function ensureSeller(): Promise<number> {
    const email = 'simulacion.seller@example.test';
    const existing = await one<{ id: number }>(
      pg,
      'SELECT id FROM public.tb_users WHERE lower(email) = :email',
      { email },
    );
    if (existing) return Number(existing.id);
    const created = await one<{ id: number }>(
      pg,
      `INSERT INTO public.tb_users(email, nick, password, status)
       VALUES (:email, 'simulacion_seller', :password, TRUE) RETURNING id`,
      { email, password: simulatedPasswordHash },
    );
    if (!created) throw new AppError(500, 'SIMULATION_SELLER_FAILED', 'No fue posible crear el vendedor sintético');
    await execute(
      pg,
      `INSERT INTO public.api_user_roles(user_id, role, active) VALUES (:userId, 'seller', TRUE)`,
      { userId: created.id },
    );
    return Number(created.id);
  }

  async function ensureCategory(name: string): Promise<number> {
    const existing = await one<{ id: number }>(
      pg,
      'SELECT id FROM public.tbc_categories WHERE lower(name) = lower(:name)',
      { name },
    );
    if (existing) return Number(existing.id);
    const created = await one<{ id: number }>(
      pg,
      `INSERT INTO public.tbc_categories(name, description, status)
       VALUES (:name, :description, TRUE) RETURNING id`,
      { name, description: `Categoría sintética ${name}` },
    );
    if (!created) throw new AppError(500, 'SIMULATION_CATEGORY_FAILED', 'No fue posible crear la categoría sintética');
    return Number(created.id);
  }

  async function createProducts(count: number, job: Job): Promise<number> {
    const sellerId = await ensureSeller();
    const categories = await Promise.all(
      ['Tecnología', 'Hogar', 'Deportes', 'Moda', 'Juguetes'].map((name) => ensureCategory(name)),
    );
    let created = 0;
    for (let index = 0; index < count; index += 1) {
      const categoryId = categories[index % categories.length];
      try {
        await pg.withTransaction(async (transaction) => {
          await setAuditContext(pg, transaction, null, job.id);
          const sku = `SIM-${job.id.slice(0, 8)}-${String(index).padStart(5, '0')}`;
          const product = await one<{ id: number }>(
            pg,
            `INSERT INTO public.tb_products(sku, name, description, current_price, current_stock, status)
             VALUES (:sku, :name, :description, :price, :stock, TRUE) RETURNING id`,
            {
              sku,
              name: faker.commerce.productName().slice(0, 250),
              description: faker.commerce.productDescription().slice(0, 2000),
              price: Number(faker.commerce.price({ min: 10, max: 5000 })),
              stock: faker.number.int({ min: 0, max: 500 }),
            },
            transaction,
          );
          if (!product || !categoryId) throw new Error('product');
          await execute(
            pg,
            `INSERT INTO public.tbd_products_users_providers
               (user_id, product_id, type_ownership, status, avalaible_date)
             VALUES (:sellerId, :productId, 'Owner', TRUE, CURRENT_TIMESTAMP)`,
            { sellerId, productId: product.id },
            transaction,
          );
          await execute(
            pg,
            `INSERT INTO public.tbd_products_categories(product_id, category_id, status)
             VALUES (:productId, :categoryId, TRUE)`,
            { productId: product.id, categoryId },
            transaction,
          );
        });
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.products_failed = (job.detail.products_failed ?? 0) + 1;
      }
    }
    job.detail.products = (job.detail.products ?? 0) + created;
    return created;
  }

  async function createOrders(count: number, job: Job): Promise<number> {
    const sellerId = await ensureSeller();
    const buyers = await rows<{ id: number }>(
      pg,
      `SELECT u.id FROM public.tb_users u
        WHERE u.status = TRUE AND u.id <> :sellerId
        ORDER BY u.id LIMIT 200`,
      { sellerId },
    );
    const products = await rows<{ id: number; name: string; current_price: string; current_stock: number }>(
      pg,
      `SELECT p.id, p.name, p.current_price, p.current_stock
         FROM public.tb_products p
         JOIN public.tbd_products_users_providers pu
           ON pu.product_id = p.id AND pu.user_id = :sellerId AND pu.status = TRUE
        WHERE p.status = TRUE AND p.current_stock > 0
        ORDER BY p.id LIMIT 200`,
      { sellerId },
    );
    if (!buyers.length || !products.length) {
      return 0;
    }
    let created = 0;
    for (let index = 0; index < count; index += 1) {
      const buyer = buyers[index % buyers.length];
      const product = products[index % products.length];
      if (!buyer || !product) continue;
      const quantity = faker.number.int({ min: 1, max: Math.min(5, Math.max(1, product.current_stock)) });
      const subtotal = Number(product.current_price) * quantity;
      try {
        await pg.withTransaction(async (transaction) => {
          await setAuditContext(pg, transaction, null, job.id);
          const order = await one<{ id: number }>(
            pg,
            `INSERT INTO public.tb_orders(seller_id, buyer_id, subtotal, shipping_cost, fulfillment_status, status)
             VALUES (:sellerId, :buyerId, :subtotal, :shipping, 'Pending', TRUE) RETURNING id`,
            { sellerId, buyerId: buyer.id, subtotal: subtotal.toFixed(2), shipping: '99.00' },
            transaction,
          );
          if (!order) throw new Error('order');
          await execute(
            pg,
            `INSERT INTO public.tbd_order_items
               (seller_order_id, product_id, provider_id, product_name, quantity, unit_price)
             VALUES (:orderId, :productId, :providerId, :productName, :quantity, :unitPrice)`,
            {
              orderId: order.id,
              productId: product.id,
              providerId: sellerId,
              productName: product.name,
              quantity,
              unitPrice: product.current_price,
            },
            transaction,
          );
          await execute(
            pg,
            `UPDATE public.tb_products SET current_stock = current_stock - :quantity,
                    last_update = CURRENT_TIMESTAMP
              WHERE id = :productId AND current_stock >= :quantity`,
            { quantity, productId: product.id },
            transaction,
          );
          await execute(
            pg,
            `INSERT INTO public.api_outbox(event_type, payload, request_id, status)
             VALUES ('ORDER_CREATED_TRACKING', CAST(:payload AS jsonb), :requestId, 'PENDING')`,
            {
              payload: JSON.stringify({
                order_id: Number(order.id),
                tracking_number: `SIMTRK${job.id.slice(0, 6)}${String(index).padStart(6, '0')}`,
                carrier: 'DHL',
                status: 'Preparando',
                location: 'Xicotepec, Puebla',
                event_date: new Date().toISOString(),
              }),
              requestId: job.id,
            },
            transaction,
          );
        });
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.orders_failed = (job.detail.orders_failed ?? 0) + 1;
      }
    }
    job.detail.orders = (job.detail.orders ?? 0) + created;
    return created;
  }


  async function createAddresses(count: number, job: Job): Promise<number> {
    const users = await rows<{ id: number }>(
      pg,
      `SELECT id FROM public.tb_users WHERE status = TRUE ORDER BY id LIMIT 5000`,
    );
    if (!users.length) return 0;
    let created = 0;
    const collection = mongo.db.collection('col_users_adress');
    for (let index = 0; index < count; index += 1) {
      const user = users[index % users.length];
      if (!user) continue;
      try {
        const document = {
          user_id: new Int32(Number(user.id)),
          street: `${faker.location.streetAddress().slice(0, 240)}`,
          city: faker.location.city().slice(0, 120),
          state: faker.location.state().slice(0, 120),
          postal_code: faker.location.zipCode('#####'),
          is_default: false,
          status: 'active',
          simulation_job_id: job.id,
        };
        await collection.insertOne(document);
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.addresses_failed = (job.detail.addresses_failed ?? 0) + 1;
      }
    }
    job.detail.addresses = (job.detail.addresses ?? 0) + created;
    return created;
  }

  async function createReviews(count: number, job: Job): Promise<number> {
    const products = await rows<{ id: number }>(
      pg,
      `SELECT id FROM public.tb_products WHERE status = TRUE ORDER BY id LIMIT 5000`,
    );
    const users = await rows<{ id: number }>(
      pg,
      `SELECT id FROM public.tb_users WHERE status = TRUE ORDER BY id LIMIT 5000`,
    );
    if (!products.length || !users.length) return 0;
    const collection = mongo.db.collection('col_products_reviews');
    let created = 0;
    for (let index = 0; index < count; index += 1) {
      const product = products[index % products.length];
      const user = users[(index * 7) % users.length];
      if (!product || !user) continue;
      const productId = Number(product.id);
      const userId = Number(user.id);
      try {
        const already = await collection.findOne({
          product_id: new Int32(productId),
          user_id: new Int32(userId),
        });
        if (already) {
          job.detail.reviews_skipped_duplicate = (job.detail.reviews_skipped_duplicate ?? 0) + 1;
          continue;
        }
        const document = {
          product_id: new Int32(productId),
          user_id: new Int32(userId),
          rating: new Int32(faker.number.int({ min: 1, max: 5 })),
          comment: faker.lorem.sentences({ min: 1, max: 3 }).slice(0, 4000),
          verified_purchase: false,
          created_at: faker.date.recent({ days: 365 }),
          simulation_job_id: job.id,
        };
        await collection.insertOne(document);
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.reviews_failed = (job.detail.reviews_failed ?? 0) + 1;
      }
    }
    job.detail.reviews = (job.detail.reviews ?? 0) + created;
    return created;
  }

  async function createTracking(count: number, job: Job): Promise<number> {
    const orders = await rows<{ id: number }>(
      pg,
      `SELECT id FROM public.tb_orders WHERE status = TRUE ORDER BY id DESC LIMIT 5000`,
    );
    if (!orders.length) return 0;
    const collection = mongo.db.collection('col_shipment_tracking');
    let created = 0;
    const carriers = ['DHL', 'FedEx', 'Estafeta', 'UPS'] as const;
    const states = ['Preparando', 'En tránsito', 'En reparto', 'Entregado', 'Incidencia'] as const;
    for (let index = 0; index < count; index += 1) {
      const order = orders[index % orders.length];
      if (!order) continue;
      const orderId = Number(order.id);
      const trackingNumber = `SIM-${job.id.slice(4, 12)}-${String(index).padStart(6, '0')}`;
      try {
        const existing = await collection.findOne({ tracking_number: trackingNumber });
        if (existing) {
          job.detail.tracking_skipped_duplicate = (job.detail.tracking_skipped_duplicate ?? 0) + 1;
          continue;
        }
        const status = states[index % states.length] ?? 'Preparando';
        const eventDate = faker.date.recent({ days: 30 });
        await collection.insertOne({
          order_id: new Int32(orderId),
          tracking_number: trackingNumber,
          carrier: carriers[index % carriers.length] ?? 'DHL',
          status,
          location: faker.location.city().slice(0, 255),
          event_date: eventDate,
          events: [{ status, location: 'Origen sintético', event_date: eventDate, actor_id: null }],
          simulation_job_id: job.id,
        });
        created += 1;
      } catch {
        job.failed += 1;
        job.detail.tracking_failed = (job.detail.tracking_failed ?? 0) + 1;
      }
    }
    job.detail.tracking = (job.detail.tracking ?? 0) + created;
    return created;
  }

  async function runJob(job: Job): Promise<void> {
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    try {
      const entities: Entity[] =
        job.entity === 'all' ? ['users', 'products', 'orders', 'addresses', 'reviews', 'tracking'] : [job.entity];
      for (const entity of entities) {
        if (entity === 'users') await createUsers(job.requested, job);
        if (entity === 'products') await createProducts(job.requested, job);
        if (entity === 'orders') {
          await createOrders(job.requested, job);
          await processOutboxOnce(pg, mongo, logger);
        }
        if (entity === 'addresses') await createAddresses(job.requested, job);
        if (entity === 'reviews') await createReviews(job.requested, job);
        if (entity === 'tracking') await createTracking(job.requested, job);
        job.processed += job.requested;
      }
      job.status = 'completed';
    } catch (error) {
      job.status = 'failed';
      job.error = error instanceof Error ? error.message : 'Error de simulación';
    } finally {
      job.finishedAt = new Date().toISOString();
    }
  }

  router.get('/simulation/jobs', (_req, res) => {
    const data = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50);
    res.json({ data });
  });

  router.get('/simulation/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) throw new AppError(404, 'NOT_FOUND', 'Trabajo de simulación no encontrado');
    res.json({ job });
  });


  router.get('/simulation/statistics', sendAsync(async (_req, res) => {
    const [users, products, orders, addresses, reviews, tracking] = await Promise.all([
      one<{ total: string }>(pg, 'SELECT COUNT(*)::text AS total FROM public.tb_users WHERE status = TRUE'),
      one<{ total: string }>(pg, 'SELECT COUNT(*)::text AS total FROM public.tb_products WHERE status = TRUE'),
      one<{ total: string }>(pg, 'SELECT COUNT(*)::text AS total FROM public.tb_orders WHERE status = TRUE'),
      mongo.db.collection('col_users_adress').countDocuments({ status: 'active' }),
      mongo.db.collection('col_products_reviews').countDocuments({}),
      mongo.db.collection('col_shipment_tracking').countDocuments({}),
    ]);
    res.json({
      totals: {
        users: Number(users?.total ?? 0),
        products: Number(products?.total ?? 0),
        orders: Number(orders?.total ?? 0),
        addresses,
        reviews,
        tracking,
      },
      jobs: {
        total: jobs.size,
        completed: [...jobs.values()].filter((job) => job.status === 'completed').length,
        failed: [...jobs.values()].filter((job) => job.status === 'failed').length,
        running: [...jobs.values()].filter((job) => job.status === 'running' || job.status === 'queued').length,
      },
    });
  }));

  router.post('/simulation/run', sendAsync(async (req, res) => {
    const body = parseBody(requestSchema, req.body);
    if (body.count > env.SIMULATION_MAX_RECORDS) {
      throw new AppError(422, 'SIMULATION_LIMIT', `El máximo configurado es ${env.SIMULATION_MAX_RECORDS}`);
    }
    // El id del trabajo también sirve como request_id de auditoría de los datos.
    const job: Job = {
      id: `sim-${randomUUID()}`,
      entity: body.entity,
      requested: body.count,
      processed: 0,
      failed: 0,
      status: 'running',
      createdAt: new Date().toISOString(),
      detail: {},
    };
    jobs.set(job.id, job);

    if (body.count > env.SIMULATION_ASYNC_THRESHOLD) {
      job.status = 'queued';
      res.status(202).json({
        job_id: job.id,
        status: job.status,
        message: 'Trabajo aceptado; consulta /api/v1/simulation/jobs/{id}',
        request_id: currentRequestId(res),
      });
      setImmediate(() => {
        void runJob(job);
      });
      return;
    }

    await runJob(job);
    res.status(job.status === 'completed' ? 201 : 500).json({
      job_id: job.id,
      job,
      request_id: currentRequestId(res),
    });
  }));

  return router;
}
