import { Router } from 'express';
import { z } from 'zod';
import { setAuditContext } from '../db/audit-context.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute, one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination } from '../http/pagination.js';
import { currentRequestId } from '../http/request-context.js';
import { requireRoles } from '../security/rbac.js';
import {
  actor,
  assertOrderItem,
  assertProduct,
  canManageOrder,
  canReadOrder,
  getOrder,
  idParam,
  money,
  parseBody,
  sendAsync,
} from './common.js';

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

const orderPatchSchema = z
  .object({
    subtotal: z.coerce.number().min(0).optional(),
    shipping_cost: z.coerce.number().min(0).optional(),
    fulfillment_status: z.enum(ORDER_STATES).optional(),
    status: z.boolean().optional(),
    purchase_group_id: z.number().int().positive().nullable().optional(),
  })
  .strict();

const itemSchema = z
  .object({
    product_id: z.number().int().positive(),
    provider_id: z.number().int().positive(),
    product_name: z.string().trim().min(1).max(255),
    quantity: z.number().int().min(1).max(100000),
    unit_price: z.coerce.number().min(0),
  })
  .strict();

export function ordersRouter(pg: PostgresStore): Router {
  const router = Router();

  router.get('/orders', sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const status = typeof req.query.fulfillment_status === 'string' ? req.query.fulfillment_status.slice(0, 20) : '';
    const buyerId = req.query.buyer_id === undefined ? null : Number(req.query.buyer_id);
    const sellerId = req.query.seller_id === undefined ? null : Number(req.query.seller_id);
    for (const [name, value] of [['buyer_id', buyerId], ['seller_id', sellerId]] as const) {
      if (value !== null && (!Number.isSafeInteger(value) || value < 1)) {
        throw new AppError(422, 'INVALID_FILTER', `${name} no válido`);
      }
    }
    const privileged = current.role === 'admin' || current.role === 'superadmin' || current.role === 'support';
    const ownership =
      current.role === 'seller'
        ? 'o.seller_id = :actorId'
        : current.role === 'buyer'
          ? 'o.buyer_id = :actorId'
          : privileged
            ? 'TRUE'
            : 'FALSE';
    const filter = `${ownership}
      AND (:status = '' OR o.fulfillment_status = :status)
      AND (:buyerId IS NULL OR o.buyer_id = :buyerId)
      AND (:sellerId IS NULL OR o.seller_id = :sellerId)`;
    const values = { actorId: current.id, status, buyerId, sellerId, limit, offset };
    const data = await rows(
      pg,
      `SELECT o.id, o.purchase_group_id, o.seller_id, o.buyer_id, o.subtotal, o.shipping_cost,
              o.fulfillment_status, o.status, o.creation_date, o.last_update
         FROM public.tb_orders o WHERE ${filter}
        ORDER BY o.id DESC LIMIT :limit OFFSET :offset`,
      values,
    );
    const total = await one<{ count: string }>(
      pg,
      `SELECT COUNT(*)::text AS count FROM public.tb_orders o WHERE ${filter}`,
      values,
    );
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.get('/orders/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await one<{
      id: number;
      buyer_id: number | null;
      seller_id: number;
      fulfillment_status: string;
    }>(
      pg,
      `SELECT id, purchase_group_id, seller_id, buyer_id, subtotal, shipping_cost,
              fulfillment_status, status, creation_date, last_update
         FROM public.tb_orders WHERE id = :id`,
      { id: orderId },
    );
    if (!order || !canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    const items = await rows(
      pg,
      `SELECT id, seller_order_id, product_id, provider_id, product_name, quantity, unit_price, subtotal
         FROM public.tbd_order_items WHERE seller_order_id = :orderId ORDER BY id`,
      { orderId },
    );
    res.json({ order, items });
  }));

  router.patch('/orders/:id', requireRoles('seller', 'admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (!canManageOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    const body = parseBody(orderPatchSchema, req.body);
    if (body.purchase_group_id !== undefined && body.purchase_group_id !== null) {
      const group = await one<{ id: number }>(pg, 'SELECT id FROM public.tb_orders WHERE id = :id', {
        id: body.purchase_group_id,
      });
      if (!group) throw new AppError(422, 'PURCHASE_GROUP_INVALID', 'El grupo de compra no existe');
    }
    if (
      body.fulfillment_status !== undefined &&
      !TRANSITIONS[order.fulfillment_status]?.includes(body.fulfillment_status)
    ) {
      throw new AppError(409, 'INVALID_TRANSITION', 'La transición de estado no está permitida');
    }
    if ((body.subtotal !== undefined || body.shipping_cost !== undefined) && current.role === 'seller') {
      throw new AppError(403, 'FIELD_NOT_ALLOWED', 'El vendedor no puede alterar importes');
    }
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: orderId };
    for (const [key, column] of [
      ['subtotal', 'subtotal'],
      ['shipping_cost', 'shipping_cost'],
      ['fulfillment_status', 'fulfillment_status'],
      ['status', 'status'],
      ['purchase_group_id', 'purchase_group_id'],
    ] as const) {
      const value = body[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_orders SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, purchase_group_id, seller_id, buyer_id, subtotal,
                    shipping_cost, fulfillment_status, status, last_update`,
        values,
        transaction,
      );
    });
    res.json({ order: updated });
  }));

  router.delete('/orders/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_orders SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: orderId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    res.status(204).end();
  }));

  // ------------------------------ Partidas --------------------------------
  router.get('/orders/:id/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const order = await getOrder(pg, orderId);
    if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    const data = await rows(
      pg,
      `SELECT id, seller_order_id, product_id, provider_id, product_name, quantity, unit_price, subtotal
         FROM public.tbd_order_items WHERE seller_order_id = :orderId ORDER BY id`,
      { orderId },
    );
    res.json({ data });
  }));

  router.post('/orders/:id/items', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const body = parseBody(itemSchema, req.body);
    await assertProduct(pg, body.product_id);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const order = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_orders WHERE id = :orderId AND status = TRUE',
        { orderId },
        transaction,
      );
      if (!order) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
      const provider = await one<{ user_id: number }>(
        pg,
        `SELECT user_id FROM public.tbd_products_users_providers
          WHERE user_id = :providerId AND product_id = :productId AND status = TRUE`,
        { providerId: body.provider_id, productId: body.product_id },
        transaction,
      );
      if (!provider) throw new AppError(422, 'PROVIDER_INVALID', 'El proveedor no ofrece ese producto');
      const created = await one(
        pg,
        `INSERT INTO public.tbd_order_items
           (seller_order_id, product_id, provider_id, product_name, quantity, unit_price)
         VALUES (:orderId, :productId, :providerId, :productName, :quantity, :unitPrice)
         RETURNING id, seller_order_id, product_id, provider_id, product_name, quantity, unit_price, subtotal`,
        {
          orderId,
          productId: body.product_id,
          providerId: body.provider_id,
          productName: body.product_name,
          quantity: body.quantity,
          unitPrice: body.unit_price,
        },
        transaction,
      );
      await execute(
        pg,
        `UPDATE public.tb_orders SET subtotal = COALESCE((
           SELECT SUM(subtotal) FROM public.tbd_order_items WHERE seller_order_id = :orderId
         ), 0), last_update = CURRENT_TIMESTAMP WHERE id = :orderId`,
        { orderId },
        transaction,
      );
      return created;
    });
    res.status(201).json({ order_item: item });
  }));

  router.patch('/orders/:id/items/:itemId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const body = parseBody(
      z
        .object({
          product_name: z.string().trim().min(1).max(255).optional(),
          quantity: z.number().int().min(1).max(100000).optional(),
          unit_price: z.coerce.number().min(0).optional(),
        })
        .strict(),
      req.body,
    );
    await assertOrderItem(pg, orderId, itemId);
    const fields: string[] = [];
    const values: Record<string, unknown> = { itemId, orderId };
    for (const [key, column] of [
      ['product_name', 'product_name'],
      ['quantity', 'quantity'],
      ['unit_price', 'unit_price'],
    ] as const) {
      if (body[key] !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const updated = await one(
        pg,
        `UPDATE public.tbd_order_items SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :itemId AND seller_order_id = :orderId
          RETURNING id, seller_order_id, product_id, provider_id, product_name, quantity, unit_price, subtotal`,
        values,
        transaction,
      );
      await execute(
        pg,
        `UPDATE public.tb_orders SET subtotal = COALESCE((
           SELECT SUM(subtotal) FROM public.tbd_order_items WHERE seller_order_id = :orderId
         ), 0), last_update = CURRENT_TIMESTAMP WHERE id = :orderId`,
        { orderId },
        transaction,
      );
      return updated;
    });
    res.json({ order_item: item });
  }));

  router.delete('/orders/:id/items/:itemId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const orderId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const removed = await one(
        pg,
        `DELETE FROM public.tbd_order_items
          WHERE id = :itemId AND seller_order_id = :orderId RETURNING id`,
        { itemId, orderId },
        transaction,
      );
      if (!removed) throw new AppError(404, 'NOT_FOUND', 'Partida no encontrada');
      await execute(
        pg,
        `UPDATE public.tb_orders SET subtotal = COALESCE((
           SELECT SUM(subtotal) FROM public.tbd_order_items WHERE seller_order_id = :orderId
         ), 0), last_update = CURRENT_TIMESTAMP WHERE id = :orderId`,
        { orderId },
        transaction,
      );
      return removed;
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Partida no encontrada');
    res.status(204).end();
  }));

  return router;
}
