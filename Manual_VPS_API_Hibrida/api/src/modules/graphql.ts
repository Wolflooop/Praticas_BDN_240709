import { Router } from 'express';
import { Int32 } from 'mongodb';
import { buildSchema, graphql, type GraphQLSchema } from 'graphql';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { setAuditContext } from '../db/audit-context.js';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { currentRequestId } from '../http/request-context.js';
import type { Actor } from '../security/types.js';
import { auditGraphql } from './audit.js';
import { canReadOrder, getOrder } from './common.js';

const schema: GraphQLSchema = buildSchema(`
  type User {
    id: ID!
    email: String!
    nick: String!
    status: Boolean!
    role: String
    given_names: String
    family_names: String
    phone: String
  }

  type Category { id: ID!, name: String!, description: String }

  type Product {
    id: ID!
    sku: String!
    name: String!
    description: String
    current_price: String!
    current_stock: Int!
    categories: [Category!]!
    average_rating: Float
    total_reviews: Int!
  }

  type OrderItem {
    id: ID!
    product_id: ID!
    product_name: String!
    quantity: Int!
    unit_price: String!
    subtotal: String!
  }

  type Order {
    id: ID!
    seller_id: ID!
    buyer_id: ID
    subtotal: String!
    shipping_cost: String!
    fulfillment_status: String!
    items: [OrderItem!]!
  }

  type Cancellation {
    id: ID!
    order_id: ID!
    status: String!
    reason: String!
  }

  type Review {
    id: String!
    product_id: ID!
    user_id: ID!
    rating: Int!
    comment: String!
    verified_purchase: Boolean!
    created_at: String!
  }

  type Profile {
    user: User!
    addresses: [Address!]!
  }

  type Address {
    id: String!
    street: String!
    city: String!
    state: String!
    postal_code: String!
    is_default: Boolean!
  }

  type Query {
    me: User!
    user(id: ID!): User
    products(search: String, categoryId: ID, limit: Int = 20): [Product!]!
    product(id: ID!): Product
    orders: [Order!]!
    order(id: ID!): Order
    profile(id: ID!): Profile!
    reviews(productId: ID!, limit: Int = 20): [Review!]!
  }

  type Mutation {
    updateMyProfile(nick: String, givenNames: String, phone: String): User!
    addReview(productId: ID!, rating: Int!, comment: String!): Review!
    cancelOrder(orderId: ID!, reason: String!): Cancellation!
    setOrderStatus(orderId: ID!, status: String!): Order!
  }
`);

interface GraphqlContext {
  pg: PostgresStore;
  mongo: MongoStore;
  actor: Actor | null;
  requestId: string;
}

const ORDER_STATES = ['Pending', 'Accepted', 'Preparing', 'Sent', 'Delivered', 'Canceled', 'Returned'] as const;
const TRANSITIONS: Record<string, readonly string[]> = {
  Pending: ['Accepted', 'Canceled'],
  Accepted: ['Preparing', 'Canceled'],
  Preparing: ['Sent', 'Canceled'],
  Sent: ['Delivered'],
  Delivered: ['Returned'],
  Canceled: [],
  Returned: [],
};

function requireActor(context: GraphqlContext): Actor {
  if (!context.actor) throw new AppError(401, 'AUTH_REQUIRED', 'Se requiere autenticación');
  return context.actor;
}

function parseId(value: unknown, label: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, 'INVALID_ID', `${label} no válido`);
  return id;
}

async function loadUser(pg: PostgresStore, userId: number) {
  return one(
    pg,
    `SELECT u.id, u.email, u.nick, u.status, r.role, p.given_names, p.family_names, p.phone
       FROM public.tb_users u
       LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
       LEFT JOIN public.tb_people p ON p.user_id = u.id AND p.status = TRUE
      WHERE u.id = :id`,
    { id: userId },
  );
}

async function loadProduct(pg: PostgresStore, mongo: MongoStore, productId: number) {
  const product = await one<Record<string, unknown>>(
    pg,
    `SELECT id, sku, name, description, current_price, current_stock
       FROM public.tb_products WHERE id = :id AND status = TRUE`,
    { id: productId },
  );
  if (!product) return null;
  const categories = await rows(
    pg,
    `SELECT c.id, c.name, c.description FROM public.tbd_products_categories pc
       JOIN public.tbc_categories c ON c.id = pc.category_id
      WHERE pc.product_id = :id AND pc.status = TRUE`,
    { id: productId },
  );
  const [summary] = await mongo.db
    .collection('col_products_reviews')
    .aggregate([
      { $match: { product_id: new Int32(productId) } },
      { $group: { _id: '$product_id', average_rating: { $avg: '$rating' }, total_reviews: { $sum: 1 } } },
    ])
    .toArray();
  return {
    ...product,
    categories,
    average_rating: summary?.average_rating ?? null,
    total_reviews: summary?.total_reviews ?? 0,
  };
}

async function loadOrder(pg: PostgresStore, orderId: number) {
  const order = await one<Record<string, unknown>>(
    pg,
    `SELECT id, seller_id, buyer_id, subtotal, shipping_cost, fulfillment_status
       FROM public.tb_orders WHERE id = :id AND status = TRUE`,
    { id: orderId },
  );
  if (!order) return null;
  const items = await rows(
    pg,
    `SELECT id, product_id, product_name, quantity, unit_price, subtotal
       FROM public.tbd_order_items WHERE seller_order_id = :id ORDER BY id`,
    { id: orderId },
  );
  return { ...order, items };
}

const root = {
  me: async (_args: unknown, context: GraphqlContext) => {
    const actor = requireActor(context);
    return loadUser(context.pg, actor.id);
  },
  user: async ({ id }: { id: string }, context: GraphqlContext) => {
    const actor = requireActor(context);
    const userId = parseId(id, 'user id');
    if (actor.id !== userId && actor.role !== 'admin' && actor.role !== 'superadmin' && actor.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado');
    }
    return loadUser(context.pg, userId);
  },
  products: async (
    { search, categoryId, limit }: { search?: string; categoryId?: string; limit?: number },
    context: GraphqlContext,
  ) => {
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const normalized = typeof search === 'string' ? search.trim().slice(0, 100) : '';
    const category = categoryId === undefined ? null : parseId(categoryId, 'category id');
    const rowsRaw = await rows<{ id: number }>(
      context.pg,
      `SELECT p.id FROM public.tb_products p
        WHERE p.status = TRUE
          AND (:search = '' OR p.name ILIKE :pattern OR p.sku ILIKE :pattern)
          AND (:categoryId IS NULL OR EXISTS (
            SELECT 1 FROM public.tbd_products_categories pc
             WHERE pc.product_id = p.id AND pc.category_id = :categoryId AND pc.status = TRUE))
        ORDER BY p.id DESC LIMIT :limit`,
      { search: normalized, pattern: `%${normalized}%`, categoryId: category, limit: safeLimit },
    );
    const loaded = await Promise.all(rowsRaw.map((row) => loadProduct(context.pg, context.mongo, Number(row.id))));
    return loaded.filter((item) => item !== null);
  },
  product: ({ id }: { id: string }, context: GraphqlContext) =>
    loadProduct(context.pg, context.mongo, parseId(id, 'product id')),
  orders: async (_args: unknown, context: GraphqlContext) => {
    const actor = requireActor(context);
    const privileged = actor.role === 'admin' || actor.role === 'superadmin' || actor.role === 'support';
    const scope = privileged
      ? 'TRUE'
      : actor.role === 'seller'
        ? 'o.seller_id = :actorId'
        : 'o.buyer_id = :actorId';
    const found = await rows<{ id: number }>(
      context.pg,
      `SELECT o.id FROM public.tb_orders o WHERE ${scope} AND o.status = TRUE ORDER BY o.id DESC LIMIT 50`,
      { actorId: actor.id },
    );
    const loaded = await Promise.all(found.map((row) => loadOrder(context.pg, Number(row.id))));
    return loaded.filter((item) => item !== null);
  },
  order: async ({ id }: { id: string }, context: GraphqlContext) => {
    const actor = requireActor(context);
    const orderId = parseId(id, 'order id');
    const order = await getOrder(context.pg, orderId);
    if (!canReadOrder(actor, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    return loadOrder(context.pg, orderId);
  },
  profile: async ({ id }: { id: string }, context: GraphqlContext) => {
    const actor = requireActor(context);
    const userId = parseId(id, 'user id');
    if (actor.id !== userId && actor.role !== 'admin' && actor.role !== 'superadmin' && actor.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Perfil no encontrado');
    }
    const user = await loadUser(context.pg, userId);
    if (!user) throw new AppError(404, 'NOT_FOUND', 'Perfil no encontrado');
    const addresses = await context.mongo.db
      .collection('col_users_adress')
      .find({ user_id: new Int32(userId), status: 'active' })
      .sort({ is_default: -1 })
      .toArray();
    return {
      user,
      addresses: addresses.map((address) => ({
        id: String(address._id),
        street: address.street,
        city: address.city,
        state: address.state,
        postal_code: address.postal_code,
        is_default: address.is_default === true,
      })),
    };
  },
  reviews: async ({ productId, limit }: { productId: string; limit?: number }, context: GraphqlContext) => {
    const id = parseId(productId, 'product id');
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const found = await context.mongo.db
      .collection('col_products_reviews')
      .find({ product_id: new Int32(id) })
      .sort({ created_at: -1 })
      .limit(safeLimit)
      .toArray();
    return found.map((review) => ({
      id: String(review._id),
      product_id: review.product_id,
      user_id: review.user_id,
      rating: review.rating,
      comment: review.comment,
      verified_purchase: review.verified_purchase === true,
      created_at: new Date(review.created_at).toISOString(),
    }));
  },
  updateMyProfile: async (
    { nick, givenNames, phone }: { nick?: string; givenNames?: string; phone?: string },
    context: GraphqlContext,
  ) => {
    const actor = requireActor(context);
    if (nick !== undefined && (nick.trim().length < 3 || nick.trim().length > 50)) {
      throw new AppError(422, 'INVALID_NICK', 'Nick fuera de rango');
    }
    if (phone !== undefined && phone.trim().length > 25) {
      throw new AppError(422, 'INVALID_PHONE', 'Teléfono fuera de rango');
    }
    if (nick === undefined && givenNames === undefined && phone === undefined) {
      throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    }
    await context.pg.withTransaction(async (transaction) => {
      await setAuditContext(context.pg, transaction, actor, context.requestId);
      if (nick !== undefined) {
        await execute(
          context.pg,
          `UPDATE public.tb_users SET nick = :nick, last_update = CURRENT_TIMESTAMP WHERE id = :id`,
          { nick: nick.trim(), id: actor.id },
          transaction,
        );
      }
      if (givenNames !== undefined || phone !== undefined) {
        await execute(
          context.pg,
          `UPDATE public.tb_people SET given_names = COALESCE(:givenNames, given_names),
                  phone = COALESCE(:phone, phone), last_update = CURRENT_TIMESTAMP
            WHERE user_id = :id`,
          { givenNames: givenNames?.trim() ?? null, phone: phone?.trim() ?? null, id: actor.id },
          transaction,
        );
      }
    });
    return loadUser(context.pg, actor.id);
  },
  addReview: async (
    { productId, rating, comment }: { productId: string; rating: number; comment: string },
    context: GraphqlContext,
  ) => {
    const actor = requireActor(context);
    if (!['buyer', 'common', 'admin', 'superadmin'].includes(actor.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Tu rol no puede publicar reseñas');
    }
    const id = parseId(productId, 'product id');
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.trim().length < 5) {
      throw new AppError(422, 'INVALID_REVIEW', 'rating 1-5 y comentario de al menos 5 caracteres');
    }
    const product = await one<{ id: number }>(
      context.pg,
      'SELECT id FROM public.tb_products WHERE id = :id AND status = TRUE',
      { id },
    );
    if (!product) throw new AppError(422, 'PRODUCT_REFERENCE_INVALID', 'El producto no existe o está inactivo');
    const reviews = context.mongo.db.collection('col_products_reviews');
    const existing = await reviews.findOne({ product_id: new Int32(id), user_id: new Int32(actor.id) });
    if (existing) throw new AppError(409, 'REVIEW_EXISTS', 'Ya existe una reseña de este usuario para el producto');
    const purchase = await one<{ verified: boolean }>(
      context.pg,
      `SELECT EXISTS(
         SELECT 1 FROM public.tb_orders o JOIN public.tbd_order_items i ON i.seller_order_id = o.id
          WHERE o.buyer_id = :userId AND i.product_id = :productId
            AND o.fulfillment_status IN ('Delivered', 'Returned')) AS verified`,
      { userId: actor.id, productId: id },
    );
    const document = {
      product_id: new Int32(id),
      user_id: new Int32(actor.id),
      rating: new Int32(rating),
      comment: comment.trim(),
      verified_purchase: purchase?.verified === true,
      created_at: new Date(),
    };
    const result = await reviews.insertOne(document);
    return {
      id: String(result.insertedId),
      product_id: id,
      user_id: actor.id,
      rating,
      comment: document.comment,
      verified_purchase: document.verified_purchase,
      created_at: document.created_at.toISOString(),
    };
  },
  cancelOrder: async ({ orderId, reason }: { orderId: string; reason: string }, context: GraphqlContext) => {
    const actor = requireActor(context);
    const id = parseId(orderId, 'order id');
    if (reason.trim().length < 3) throw new AppError(422, 'INVALID_REASON', 'Motivo demasiado corto');
    const order = await getOrder(context.pg, id);
    if (actor.id !== order.buyer_id && actor.id !== order.seller_id && actor.role !== 'admin' && actor.role !== 'superadmin' && actor.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    }
    if (order.fulfillment_status === 'Delivered' || order.fulfillment_status === 'Returned') {
      throw new AppError(409, 'CANCELLATION_NOT_ALLOWED', 'El pedido ya no puede cancelarse');
    }
    return context.pg.withTransaction(async (transaction) => {
      await setAuditContext(context.pg, transaction, actor, context.requestId);
      const created = await one<Record<string, unknown>>(
        context.pg,
        `INSERT INTO public.tb_order_cancellations(order_id, requested_by, reason, status)
         VALUES (:orderId, :requestedBy, :reason, 'Requested')
         RETURNING id, order_id, status, reason`,
        { orderId: id, requestedBy: actor.id, reason: reason.trim() },
        transaction,
      );
      return created;
    });
  },
  setOrderStatus: async (
    { orderId, status }: { orderId: string; status: string },
    context: GraphqlContext,
  ) => {
    const actor = requireActor(context);
    const id = parseId(orderId, 'order id');
    if (!ORDER_STATES.includes(status as (typeof ORDER_STATES)[number])) {
      throw new AppError(422, 'INVALID_STATUS', 'Estado no válido');
    }
    const order = await getOrder(context.pg, id);
    const seller = actor.role === 'seller' && order.seller_id === actor.id;
    if (!seller && actor.role !== 'admin' && actor.role !== 'superadmin' && actor.role !== 'support') {
      throw new AppError(403, 'FORBIDDEN', 'No puedes cambiar el estado del pedido');
    }
    if (!TRANSITIONS[order.fulfillment_status]?.includes(status)) {
      throw new AppError(409, 'INVALID_TRANSITION', 'Transición no permitida');
    }
    await context.pg.withTransaction(async (transaction) => {
      await setAuditContext(context.pg, transaction, actor, context.requestId);
      await execute(
        context.pg,
        `UPDATE public.tb_orders SET fulfillment_status = :status, last_update = CURRENT_TIMESTAMP
          WHERE id = :id`,
        { status, id },
        transaction,
      );
    });
    return loadOrder(context.pg, id);
  },
};

function operationType(document: string): 'query' | 'mutation' | 'subscription' | null {
  if (/\bmutation\b/.test(document)) return 'mutation';
  if (/\bsubscription\b/.test(document)) return 'subscription';
  if (/\bquery\b/.test(document)) return 'query';
  return null;
}

export function graphqlRouter(pg: PostgresStore, mongo: MongoStore, logger: Logger, _env: Env): Router {
  const router = Router();

  router.post('/graphql', async (req, res, next) => {
    const started = Date.now();
    try {
      const source = typeof req.body?.query === 'string' ? req.body.query : '';
      if (!source.trim()) throw new AppError(400, 'GRAPHQL_QUERY_REQUIRED', 'Envía query en el cuerpo');
      if (source.length > 20000) throw new AppError(413, 'GRAPHQL_QUERY_TOO_LARGE', 'Consulta demasiado grande');
      const variableValues =
        req.body?.variables && typeof req.body.variables === 'object' ? req.body.variables : undefined;
      const context: GraphqlContext = {
        pg,
        mongo,
        actor: (res.locals.actor as Actor | undefined) ?? null,
        requestId: currentRequestId(res),
      };
      const result = await graphql({
        schema,
        source,
        rootValue: root,
        contextValue: context,
        variableValues,
        operationName: typeof req.body?.operationName === 'string' ? req.body.operationName : undefined,
      });
      const errors = result.errors ?? [];
      const type = operationType(source);
      const authRequired = errors.some(
        (error) =>
          error.originalError instanceof AppError &&
          error.originalError.code === 'AUTH_REQUIRED',
      );
      const status = authRequired ? 401 : errors.length && !result.data ? 400 : 200;
      res.status(status);
      await auditGraphql(pg, mongo, logger, {
        request: req,
        response: res,
        actor: context.actor,
        operationName: typeof req.body?.operationName === 'string' ? req.body.operationName : null,
        operationType: type,
        errors,
        durationMs: Date.now() - started,
      });
      res.json({
        ...result,
        request_id: context.requestId,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/graphql', (_req, res) => {
    res.status(405).json({
      error: { code: 'METHOD_NOT_ALLOWED', message: 'Usa POST /graphql con { query, variables, operationName }' },
    });
  });

  return router;
}

export type { GraphqlContext };
