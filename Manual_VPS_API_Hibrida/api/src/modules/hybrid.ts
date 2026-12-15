import { createHash, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Int32 } from 'mongodb';
import { z } from 'zod';
import type { Logger } from 'pino';
import { setAuditContext } from '../db/audit-context.js';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { currentRequestId } from '../http/request-context.js';
import { isPrivileged, requireRoles } from '../security/rbac.js';
import type { Actor } from '../security/types.js';
import {
  actor,
  assertProduct,
  canReadOrder,
  getOrder,
  idParam,
  parseBody,
  sendAsync,
} from './common.js';

const CARRIERS = ['DHL', 'FedEx', 'Estafeta', 'UPS'] as const;
const TRACKING_STATES = ['Preparando', 'En tránsito', 'En reparto', 'Entregado', 'Incidencia'] as const;

interface TrackingPayload {
  order_id: number;
  tracking_number: string;
  carrier: string;
  status: string;
  location: string;
  event_date: string;
}

const orderSchema = z
  .object({
    seller_id: z.number().int().positive(),
    shipping_cost: z.coerce.number().min(0).max(9999999999).default(0),
    items: z
      .array(
        z
          .object({
            product_id: z.number().int().positive(),
            quantity: z.number().int().min(1).max(1000),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    tracking: z
      .object({
        tracking_number: z.string().trim().min(5).max(100),
        carrier: z.enum(CARRIERS),
        status: z.enum(TRACKING_STATES).default('Preparando'),
        location: z.string().trim().min(3).max(255),
      })
      .strict(),
  })
  .strict();

function trackingPayload(orderId: number, tracking: z.infer<typeof orderSchema>['tracking']): TrackingPayload {
  return {
    order_id: orderId,
    tracking_number: tracking.tracking_number,
    carrier: tracking.carrier,
    status: tracking.status,
    location: tracking.location,
    event_date: new Date().toISOString(),
  };
}

/** Procesa eventos híbridos pendientes; se invoca desde el servidor y tras crear un pedido. */
export async function processOutboxOnce(pg: PostgresStore, mongo: MongoStore, logger: Logger): Promise<number> {
  const events = await rows<{ id: string; payload: TrackingPayload }>(
    pg,
    `SELECT id, payload FROM public.api_outbox
      WHERE status = 'PENDING' AND event_type = 'ORDER_CREATED_TRACKING'
      ORDER BY created_at ASC LIMIT 20`,
  );
  let processed = 0;
  for (const event of events) {
    try {
      const collection = mongo.db.collection('col_shipment_tracking');
      await collection.updateOne(
        { tracking_number: event.payload.tracking_number },
        {
          $setOnInsert: {
            order_id: new Int32(event.payload.order_id),
            tracking_number: event.payload.tracking_number,
          },
          $set: {
            carrier: event.payload.carrier,
            status: event.payload.status,
            location: event.payload.location,
            event_date: new Date(event.payload.event_date),
          },
          $push: {
            events: {
              status: event.payload.status,
              location: event.payload.location,
              event_date: new Date(event.payload.event_date),
            },
          },
        } as Document,
        { upsert: true },
      );
      await execute(
        pg,
        `UPDATE public.api_outbox SET status = 'PROCESSED', processed_at = CURRENT_TIMESTAMP,
                attempts = attempts + 1, last_error = NULL WHERE id = :id`,
        { id: event.id },
      );
      processed += 1;
    } catch (error) {
      await execute(
        pg,
        `UPDATE public.api_outbox SET attempts = attempts + 1, last_error = :error WHERE id = :id`,
        { id: event.id, error: error instanceof Error ? error.name : 'MongoWriteError' },
      ).catch(() => undefined);
      logger.warn({ outboxId: event.id }, 'evento híbrido pendiente de reconciliación');
    }
  }
  return processed;
}

export function hybridRouter(pg: PostgresStore, mongo: MongoStore, logger: Logger): Router {
  const router = Router();
  const addresses = mongo.db.collection('col_users_adress');
  const reviews = mongo.db.collection('col_products_reviews');
  const tracking = mongo.db.collection('col_shipment_tracking');

  router.get('/users/:id/profile', sendAsync(async (req, res) => {
    const current = actor(res);
    const userId = idParam(req.params.id);
    if (current.id !== userId && !isPrivileged(current) && current.role !== 'support') {
      throw new AppError(404, 'NOT_FOUND', 'Perfil no encontrado');
    }
    const profile = await one(
      pg,
      `SELECT u.id, u.email, u.nick, u.status, u.creation_date, u.last_login,
              p.person_id, p.given_names, p.family_names, p.phone, p.country_code,
              r.role
         FROM public.tb_users u
         LEFT JOIN public.tb_people p ON p.user_id = u.id AND p.status = TRUE
         LEFT JOIN public.api_user_roles r ON r.user_id = u.id AND r.active = TRUE
        WHERE u.id = :userId AND u.status = TRUE`,
      { userId },
    );
    if (!profile) throw new AppError(404, 'NOT_FOUND', 'Perfil no encontrado');
    const userAddresses = await addresses
      .find({ user_id: new Int32(userId), status: 'active' })
      .sort({ is_default: -1, _id: 1 })
      .toArray();
    res.json({ profile, addresses: userAddresses, request_id: currentRequestId(res) });
  }));

  router.get('/products/:id/detail', sendAsync(async (req, res) => {
    const productId = idParam(req.params.id);
    const products = await rows(
      pg,
      `SELECT p.id, p.sku, p.name, p.description, p.current_price, p.current_stock,
              p.status, p.creation_date, p.last_update
         FROM public.tb_products p WHERE p.id = :productId AND p.status = TRUE`,
      { productId },
    );
    if (!products[0]) throw new AppError(404, 'NOT_FOUND', 'Producto no encontrado');
    const categories = await rows(
      pg,
      `SELECT c.id, c.name FROM public.tbd_products_categories pc
         JOIN public.tbc_categories c ON c.id = pc.category_id
        WHERE pc.product_id = :productId AND pc.status = TRUE`,
      { productId },
    );
    const [summary] = await reviews
      .aggregate([
        { $match: { product_id: new Int32(productId) } },
        {
          $group: {
            _id: '$product_id',
            average_rating: { $avg: '$rating' },
            total_reviews: { $sum: 1 },
            verified_reviews: { $sum: { $cond: ['$verified_purchase', 1, 0] } },
          },
        },
      ])
      .toArray();
    const latestReviews = await reviews
      .find({ product_id: new Int32(productId) })
      .sort({ created_at: -1 })
      .limit(5)
      .toArray();
    res.json({
      product: products[0],
      categories,
      ratings: summary ?? { average_rating: null, total_reviews: 0, verified_reviews: 0 },
      latest_reviews: latestReviews,
    });
  }));

  router.get('/orders/:id/detail', sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    const items = await rows(
      pg,
      `SELECT id, product_id, provider_id, product_name, quantity, unit_price, subtotal
         FROM public.tbd_order_items WHERE seller_order_id = :orderId ORDER BY id`,
      { orderId },
    );
    const shipmentEvents = await tracking
      .find({ order_id: new Int32(orderId) })
      .sort({ event_date: 1, _id: 1 })
      .toArray();
    res.json({ order, items, tracking: shipmentEvents, request_id: currentRequestId(res) });
  }));

  /**
   * Creación híbrida: PostgreSQL confirma el pedido y registra un evento de
   * outbox; MongoDB recibe el seguimiento inicial o queda pendiente de
   * reconciliación. La clave de idempotencia evita duplicados por reintentos.
   */
  router.post('/orders', requireRoles('buyer'), sendAsync(async (req, res) => {
    const current = actor(res);
    const requestId = currentRequestId(res) || randomUUID();
    const idempotencyKey = req.header('idempotency-key')?.trim() ?? '';
    if (idempotencyKey.length < 8 || idempotencyKey.length > 120) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envía Idempotency-Key con 8 a 120 caracteres');
    }
    const body = parseBody(orderSchema, req.body);
    if (body.seller_id === current.id) {
      throw new AppError(422, 'INVALID_SELLER', 'No puedes comprar tus propios productos');
    }
    if (new Set(body.items.map((item) => item.product_id)).size !== body.items.length) {
      throw new AppError(422, 'DUPLICATE_ORDER_ITEM', 'No repitas productos; consolida las cantidades');
    }
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({ sellerId: body.seller_id, items: body.items, tracking: body.tracking, shipping: body.shipping_cost }))
      .digest('hex');

    const previous = await one<{ request_hash: string; response_json: Record<string, unknown> }>(
      pg,
      `SELECT request_hash, response_json FROM public.api_idempotency
        WHERE user_id = :userId AND idempotency_key = :key`,
      { userId: current.id, key: idempotencyKey },
    );
    if (previous) {
      if (previous.request_hash !== payloadHash) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'La clave ya fue usada con otra solicitud');
      }
      const stored = { ...previous.response_json };
      const outboxId = String(stored.outbox_id ?? '');
      if (outboxId) {
        const outbox = await one<{ status: string }>(
          pg,
          'SELECT status FROM public.api_outbox WHERE id = :id',
          { id: outboxId },
        );
        stored.tracking_status = outbox?.status === 'PROCESSED' ? 'PROCESSED' : 'PENDING_RECONCILIATION';
      }
      res.status(200).json({ ...stored, idempotent_replay: true });
      return;
    }

    const duplicate = await tracking.findOne({ tracking_number: body.tracking.tracking_number });
    if (duplicate) {
      throw new AppError(409, 'TRACKING_EXISTS', 'El número de seguimiento ya está asociado a otro envío');
    }

    let responseData: Record<string, unknown> | null = null;
    let outboxId = '';
    await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, requestId);
      const productIds = body.items.map((item) => item.product_id);
      const products = await rows<{
        id: number;
        name: string;
        current_price: string | number;
        current_stock: number;
        seller_id: number;
      }>(
        pg,
        `SELECT p.id, p.name, p.current_price, p.current_stock, provider.user_id AS seller_id
           FROM public.tb_products p
           JOIN public.tbd_products_users_providers provider
             ON provider.product_id = p.id AND provider.status = TRUE
          WHERE p.id IN (:productIds) AND p.status = TRUE AND provider.user_id = :sellerId
          FOR UPDATE OF p`,
        { productIds, sellerId: body.seller_id },
        transaction,
      );
      if (products.length !== body.items.length) {
        throw new AppError(422, 'PRODUCT_REFERENCE_INVALID', 'Uno o más productos no pertenecen al vendedor o están inactivos');
      }
      const byId = new Map(products.map((product) => [Number(product.id), product]));
      let subtotal = 0;
      for (const item of body.items) {
        const product = byId.get(item.product_id);
        if (!product) throw new AppError(422, 'PRODUCT_REFERENCE_INVALID', 'Producto no disponible');
        if (Number(product.current_stock) < item.quantity) {
          throw new AppError(409, 'INSUFFICIENT_STOCK', `Existencia insuficiente para producto ${item.product_id}`);
        }
        subtotal += Number(product.current_price) * item.quantity;
      }
      const order = await one<{ id: number }>(
        pg,
        `INSERT INTO public.tb_orders(seller_id, buyer_id, subtotal, shipping_cost, fulfillment_status, status)
         VALUES (:sellerId, :buyerId, :subtotal, :shippingCost, 'Pending', TRUE) RETURNING id`,
        {
          sellerId: body.seller_id,
          buyerId: current.id,
          subtotal: subtotal.toFixed(2),
          shippingCost: body.shipping_cost.toFixed(2),
        },
        transaction,
      );
      if (!order) throw new AppError(500, 'ORDER_CREATE_FAILED', 'No fue posible crear el pedido');
      const orderId = Number(order.id);
      for (const item of body.items) {
        const product = byId.get(item.product_id);
        if (!product) throw new AppError(422, 'PRODUCT_REFERENCE_INVALID', 'Producto no disponible');
        await execute(
          pg,
          `INSERT INTO public.tbd_order_items
             (seller_order_id, product_id, provider_id, product_name, quantity, unit_price)
           VALUES (:orderId, :productId, :providerId, :productName, :quantity, :unitPrice)`,
          {
            orderId,
            productId: item.product_id,
            providerId: body.seller_id,
            productName: product.name,
            quantity: item.quantity,
            unitPrice: product.current_price,
          },
          transaction,
        );
        await execute(
          pg,
          `UPDATE public.tb_products SET current_stock = current_stock - :quantity,
                  last_update = CURRENT_TIMESTAMP
            WHERE id = :productId AND current_stock >= :quantity`,
          { quantity: item.quantity, productId: item.product_id },
          transaction,
        );
      }
      const event = trackingPayload(orderId, body.tracking);
      const outbox = await one<{ id: string }>(
        pg,
        `INSERT INTO public.api_outbox(event_type, payload, request_id, status)
         VALUES ('ORDER_CREATED_TRACKING', CAST(:payload AS jsonb), :requestId, 'PENDING')
         RETURNING id`,
        { payload: JSON.stringify(event), requestId },
        transaction,
      );
      if (!outbox) throw new AppError(500, 'OUTBOX_CREATE_FAILED', 'No fue posible registrar el evento híbrido');
      outboxId = String(outbox.id);
      responseData = {
        order: {
          id: orderId,
          seller_id: body.seller_id,
          buyer_id: current.id,
          subtotal: Number(subtotal.toFixed(2)),
          shipping_cost: body.shipping_cost,
          fulfillment_status: 'Pending',
        },
        request_id: requestId,
        tracking_status: 'PENDING',
        outbox_id: outboxId,
      };
      await execute(
        pg,
        `INSERT INTO public.api_idempotency(user_id, idempotency_key, request_hash, response_json)
         VALUES (:userId, :key, :requestHash, CAST(:response AS jsonb))`,
        {
          userId: current.id,
          key: idempotencyKey,
          requestHash: payloadHash,
          response: JSON.stringify(responseData),
        },
        transaction,
      );
    });

    await processOutboxOnce(pg, mongo, logger);
    const pending = await one<{ status: string }>(
      pg,
      'SELECT status FROM public.api_outbox WHERE id = :id',
      { id: outboxId },
    );
    const processed = pending?.status === 'PROCESSED';
    if (responseData) {
      (responseData as Record<string, unknown>).tracking_status = processed ? 'PROCESSED' : 'PENDING_RECONCILIATION';
    }
    res.status(processed ? 201 : 202).json(responseData);
  }));

  return router;
}

type Document = Record<string, unknown>;
