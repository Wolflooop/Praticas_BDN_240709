import { Router } from 'express';
import { z } from 'zod';
import { setAuditContext } from '../db/audit-context.js';
import type { PostgresStore } from '../db/postgres.js';
import { one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination } from '../http/pagination.js';
import { currentRequestId } from '../http/request-context.js';
import { isPrivileged, requireRoles } from '../security/rbac.js';
import {
  actor,
  assertOrderItem,
  assertProduct,
  canReadOrder,
  getOrder,
  idParam,
  parseBody,
  sendAsync,
} from './common.js';

const SHIPPING_STATES = [
  'Preparing',
  'In_Transit',
  'Delivery_Attempt_Failed',
  'At_Pickup_Point',
  'Collected',
  'Delivered',
  'Failed',
] as const;
const REQUEST_STATES = ['Requested', 'Approved', 'Rejected', 'Completed'] as const;

const nullableDate = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'Fecha no válida')
  .nullable()
  .optional();

const shipmentSchema = z
  .object({
    order_id: z.number().int().positive(),
    address_id: z.number().int().positive().nullable().optional(),
    return_id: z.number().int().positive().nullable().optional(),
    product_id: z.number().int().positive().nullable().optional(),
    quantity: z.number().int().min(1).max(100000).default(1),
    tracking_number: z.string().trim().min(5).max(100).nullable().optional(),
    carrier: z.string().trim().min(2).max(100).nullable().optional(),
    shipping_status: z.enum(SHIPPING_STATES).default('Preparing'),
    shipped_date: nullableDate,
    delivered_date: nullableDate,
    pickup_point_code: z.string().trim().max(30).nullable().optional(),
    pickup_point_name: z.string().trim().max(150).nullable().optional(),
    pickup_point_address: z.string().trim().max(2000).nullable().optional(),
    pickup_point_phone: z.string().trim().max(20).nullable().optional(),
    pickup_point_hours: z.string().trim().max(150).nullable().optional(),
    delivery_attempt_date: nullableDate,
    pickup_available_date: nullableDate,
    collected_date: nullableDate,
  })
  .strict();

const shipmentPatchSchema = shipmentSchema
  .partial()
  .extend({
    quantity: z.number().int().min(1).max(100000).optional(),
    shipping_status: z.enum(SHIPPING_STATES).optional(),
  })
  .omit({ order_id: true });

const returnSchema = z
  .object({
    order_id: z.number().int().positive(),
    reason: z.string().trim().min(3).max(4000),
    status: z.enum(REQUEST_STATES).default('Requested'),
  })
  .strict();

const returnItemSchema = z
  .object({
    order_id: z.number().int().positive(),
    product_id: z.number().int().positive().nullable().optional(),
    quantity: z.number().int().min(1).max(100000).default(1),
    reason: z.string().trim().min(3).max(4000),
    status: z.enum(REQUEST_STATES).default('Requested'),
  })
  .strict();

const cancellationSchema = z
  .object({
    order_id: z.number().int().positive(),
    reason: z.string().trim().min(3).max(4000),
    status: z.enum(REQUEST_STATES).default('Requested'),
  })
  .strict();

const cancellationItemSchema = z
  .object({
    order_id: z.number().int().positive(),
    order_item_id: z.number().int().positive().nullable().optional(),
    quantity: z.number().int().min(1).max(100000).default(1),
    reason: z.string().trim().min(3).max(4000),
  })
  .strict();

interface RequestRow {
  id: number;
  order_id: number;
  requested_by: number;
  status: string;
}

function canRequest(current: { id: number; role: string }, order: { buyer_id: number | null; seller_id: number }): boolean {
  return (
    current.role === 'admin' ||
    current.role === 'superadmin' ||
    current.role === 'support' ||
    current.role === 'seller' ||
    current.role === 'buyer' ||
    current.role === 'common'
  ) && (order.buyer_id === current.id || order.seller_id === current.id || current.role === 'admin' || current.role === 'superadmin' || current.role === 'support');
}

export function logisticsRouter(pg: PostgresStore): Router {
  const router = Router();

  // ------------------------------- Envíos ---------------------------------
  router.get('/shipments', sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const orderId = req.query.order_id === undefined ? null : Number(req.query.order_id);
    if (orderId !== null && (!Number.isSafeInteger(orderId) || orderId < 1)) {
      throw new AppError(422, 'INVALID_FILTER', 'order_id no válido');
    }
    const privileged = isPrivileged(current) || current.role === 'support';
    const scope = privileged
      ? 'TRUE'
      : `EXISTS (SELECT 1 FROM public.tb_orders o WHERE o.id = s.order_id
                 AND (o.buyer_id = :actorId OR o.seller_id = :actorId))`;
    const data = await rows(
      pg,
      `SELECT s.id, s.order_id, s.address_id, s.return_id, s.product_id, s.quantity,
              s.tracking_number, s.carrier, s.shipping_status, s.shipped_date, s.delivered_date,
              s.pickup_point_code, s.pickup_point_name, s.pickup_point_address, s.pickup_point_phone,
              s.pickup_point_hours, s.delivery_attempt_date, s.pickup_available_date, s.collected_date,
              s.last_update
         FROM public.tb_shipments s
        WHERE ${scope} AND (:orderId IS NULL OR s.order_id = :orderId)
        ORDER BY s.id DESC LIMIT :limit OFFSET :offset`,
      { actorId: current.id, orderId, limit, offset },
    );
    res.json({ data, pagination: pagination(page, limit) });
  }));

  router.get('/shipments/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const shipmentId = idParam(req.params.id);
    const shipment = await one<{ order_id: number }>(
      pg,
      `SELECT id, order_id, address_id, return_id, product_id, quantity, tracking_number, carrier,
              shipping_status, shipped_date, delivered_date, pickup_point_code, pickup_point_name,
              pickup_point_address, pickup_point_phone, pickup_point_hours, delivery_attempt_date,
              pickup_available_date, collected_date, last_update
         FROM public.tb_shipments WHERE id = :id`,
      { id: shipmentId },
    );
    if (!shipment) throw new AppError(404, 'NOT_FOUND', 'Envío no encontrado');
    if (!isPrivileged(current) && current.role !== 'support') {
      const order = await getOrder(pg, shipment.order_id);
      if (order.buyer_id !== current.id && order.seller_id !== current.id) {
        throw new AppError(404, 'NOT_FOUND', 'Envío no encontrado');
      }
    }
    res.json({ shipment });
  }));

  router.post('/shipments', requireRoles('seller', 'admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(shipmentSchema, req.body);
    const order = await getOrder(pg, body.order_id);
    if (current.role === 'seller' && order.seller_id !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    }
    if (
      (body.address_id || body.return_id || body.product_id) &&
      !isPrivileged(current) &&
      current.role !== 'support' &&
      current.role !== 'seller'
    ) {
      throw new AppError(403, 'FORBIDDEN', 'No puedes asociar referencias al envío');
    }
    const shipment = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      if (body.product_id) await assertProduct(pg, body.product_id);
      if (body.address_id) {
        const address = await one<{ id: number }>(
          pg,
          'SELECT id FROM public.tb_user_addresses WHERE id = :id AND status = TRUE',
          { id: body.address_id },
          transaction,
        );
        if (!address) throw new AppError(422, 'ADDRESS_INVALID', 'El domicilio no existe o está inactivo');
      }
      return one(
        pg,
        `INSERT INTO public.tb_shipments
           (order_id, address_id, return_id, product_id, quantity, tracking_number, carrier,
            shipping_status, shipped_date, delivered_date, pickup_point_code, pickup_point_name,
            pickup_point_address, pickup_point_phone, pickup_point_hours, delivery_attempt_date,
            pickup_available_date, collected_date)
         VALUES (:orderId, :addressId, :returnId, :productId, :quantity, :trackingNumber, :carrier,
                 :shippingStatus, :shippedDate, :deliveredDate, :pickupCode, :pickupName,
                 :pickupAddress, :pickupPhone, :pickupHours, :deliveryAttemptDate,
                 :pickupAvailableDate, :collectedDate)
         RETURNING id, order_id, address_id, return_id, product_id, quantity, tracking_number, carrier,
                   shipping_status, shipped_date, delivered_date, pickup_point_code, pickup_point_name,
                   pickup_point_address, pickup_point_phone, pickup_point_hours, delivery_attempt_date,
                   pickup_available_date, collected_date, last_update`,
        {
          orderId: body.order_id,
          addressId: body.address_id ?? null,
          returnId: body.return_id ?? null,
          productId: body.product_id ?? null,
          quantity: body.quantity,
          trackingNumber: body.tracking_number ?? null,
          carrier: body.carrier ?? null,
          shippingStatus: body.shipping_status,
          shippedDate: body.shipped_date ?? null,
          deliveredDate: body.delivered_date ?? null,
          pickupCode: body.pickup_point_code ?? null,
          pickupName: body.pickup_point_name ?? null,
          pickupAddress: body.pickup_point_address ?? null,
          pickupPhone: body.pickup_point_phone ?? null,
          pickupHours: body.pickup_point_hours ?? null,
          deliveryAttemptDate: body.delivery_attempt_date ?? null,
          pickupAvailableDate: body.pickup_available_date ?? null,
          collectedDate: body.collected_date ?? null,
        },
        transaction,
      );
    });
    res.status(201).json({ shipment });
  }));

  router.patch('/shipments/:id', requireRoles('seller', 'admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const shipmentId = idParam(req.params.id);
    const body = parseBody(shipmentPatchSchema, req.body);
    if (body.shipped_date !== undefined && body.shipped_date !== null) {
      // fecha ya validada por el esquema
    }
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: shipmentId };
    const mapping: Record<string, string> = {
      address_id: 'address_id',
      return_id: 'return_id',
      product_id: 'product_id',
      quantity: 'quantity',
      tracking_number: 'tracking_number',
      carrier: 'carrier',
      shipping_status: 'shipping_status',
      shipped_date: 'shipped_date',
      delivered_date: 'delivered_date',
      pickup_point_code: 'pickup_point_code',
      pickup_point_name: 'pickup_point_name',
      pickup_point_address: 'pickup_point_address',
      pickup_point_phone: 'pickup_point_phone',
      pickup_point_hours: 'pickup_point_hours',
      delivery_attempt_date: 'delivery_attempt_date',
      pickup_available_date: 'pickup_available_date',
      collected_date: 'collected_date',
    };
    for (const [key, column] of Object.entries(mapping)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = value;
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const existing = await one<{ order_id: number }>(
      pg,
      'SELECT order_id FROM public.tb_shipments WHERE id = :id',
      { id: shipmentId },
    );
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Envío no encontrado');
    if (current.role === 'seller') {
      const order = await getOrder(pg, existing.order_id);
      if (order.seller_id !== current.id) throw new AppError(404, 'NOT_FOUND', 'Envío no encontrado');
    }
    const shipment = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_shipments SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, order_id, shipping_status, tracking_number, delivered_date, last_update`,
        values,
        transaction,
      );
    });
    res.json({ shipment });
  }));

  router.delete('/shipments/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const shipmentId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_shipments SET shipping_status = 'Failed', last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND shipping_status <> 'Failed' RETURNING id`,
        { id: shipmentId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Envío no encontrado');
    res.status(204).end();
  }));

  // ----------------------------- Devoluciones -----------------------------
  router.get('/returns', sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const requestedBy = req.query.requested_by === undefined ? null : Number(req.query.requested_by);
    const status = typeof req.query.status === 'string' ? req.query.status.slice(0, 20) : '';
    const privileged = isPrivileged(current) || current.role === 'support';
    const scope = privileged ? 'TRUE' : 'r.requested_by = :actorId';
    const data = await rows(
      pg,
      `SELECT r.id, r.order_id, r.requested_by, r.reason, r.status, r.creation_date, r.last_update
         FROM public.tb_returns r
        WHERE ${scope}
          AND (:requestedBy IS NULL OR r.requested_by = :requestedBy)
          AND (:status = '' OR r.status = :status)
        ORDER BY r.id DESC LIMIT :limit OFFSET :offset`,
      { actorId: current.id, requestedBy, status, limit, offset },
    );
    res.json({ data, pagination: pagination(page, limit) });
  }));

  router.get('/returns/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const found = await one<RequestRow>(
      pg,
      `SELECT id, order_id, requested_by, status FROM public.tb_returns WHERE id = :id`,
      { id: returnId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      const order = await getOrder(pg, found.order_id);
      if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    }
    const items = await rows(
      pg,
      `SELECT id, return_id, order_id, product_id, quantity, reason, status
         FROM public.tbd_return_items WHERE return_id = :returnId ORDER BY id`,
      { returnId },
    );
    res.json({ return: found, items });
  }));

  router.post('/returns', sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(returnSchema, req.body);
    const order = await getOrder(pg, body.order_id);
    if (!canRequest(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    const created = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tb_returns(order_id, requested_by, reason, status)
         VALUES (:orderId, :requestedBy, :reason, :status)
         RETURNING id, order_id, requested_by, reason, status, creation_date`,
        {
          orderId: body.order_id,
          requestedBy: current.id,
          reason: body.reason,
          status: body.status,
        },
        transaction,
      );
    });
    res.status(201).json({ return: created });
  }));

  router.patch('/returns/:id', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const body = parseBody(
      z.object({ status: z.enum(REQUEST_STATES), reason: z.string().trim().min(3).max(4000).optional() }).strict(),
      req.body,
    );
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_returns SET status = :status,
                reason = COALESCE(:reason, reason), last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, order_id, requested_by, status, last_update`,
        { id: returnId, status: body.status, reason: body.reason ?? null },
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    res.json({ return: updated });
  }));

  router.delete('/returns/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_returns SET status = 'Rejected', last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status <> 'Rejected' RETURNING id`,
        { id: returnId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    res.status(204).end();
  }));

  // --------------------------- Partidas devolución ------------------------
  router.get('/returns/:id/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const found = await one<RequestRow>(
      pg,
      'SELECT id, order_id, requested_by, status FROM public.tb_returns WHERE id = :id',
      { id: returnId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    }
    const data = await rows(
      pg,
      `SELECT id, return_id, order_id, product_id, quantity, reason, status
         FROM public.tbd_return_items WHERE return_id = :returnId ORDER BY id`,
      { returnId },
    );
    res.json({ data });
  }));

  router.post('/returns/:id/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const body = parseBody(returnItemSchema, req.body);
    const found = await one<RequestRow>(
      pg,
      'SELECT id, order_id, requested_by, status FROM public.tb_returns WHERE id = :id',
      { id: returnId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Devolución no encontrada');
    }
    if (body.product_id) await assertProduct(pg, body.product_id);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbd_return_items
           (return_id, order_id, product_id, quantity, reason, status)
         VALUES (:returnId, :orderId, :productId, :quantity, :reason, :status)
         RETURNING id, return_id, order_id, product_id, quantity, reason, status`,
        {
          returnId,
          orderId: body.order_id,
          productId: body.product_id ?? null,
          quantity: body.quantity,
          reason: body.reason,
          status: body.status,
        },
        transaction,
      );
    });
    res.status(201).json({ return_item: item });
  }));

  router.patch('/returns/:id/items/:itemId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const body = parseBody(
      z
        .object({
          quantity: z.number().int().min(1).max(100000).optional(),
          reason: z.string().trim().min(3).max(4000).optional(),
          status: z.enum(REQUEST_STATES).optional(),
        })
        .strict(),
      req.body,
    );
    const fields: string[] = [];
    const values: Record<string, unknown> = { itemId, returnId };
    for (const key of ['quantity', 'reason', 'status'] as const) {
      if (body[key] !== undefined) {
        fields.push(`${key} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_return_items SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :itemId AND return_id = :returnId
          RETURNING id, return_id, quantity, reason, status, last_update`,
        values,
        transaction,
      );
    });
    if (!item) throw new AppError(404, 'NOT_FOUND', 'Partida de devolución no encontrada');
    res.json({ return_item: item });
  }));

  router.delete('/returns/:id/items/:itemId', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const returnId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_return_items SET status = 'Rejected', last_update = CURRENT_TIMESTAMP
          WHERE id = :itemId AND return_id = :returnId AND status <> 'Rejected' RETURNING id`,
        { itemId, returnId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Partida de devolución no encontrada');
    res.status(204).end();
  }));

  // ----------------------------- Cancelaciones ----------------------------
  router.get('/cancellations', sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const privileged = isPrivileged(current) || current.role === 'support';
    const data = await rows(
      pg,
      `SELECT c.id, c.order_id, c.requested_by, c.reason, c.status, c.creation_date, c.last_update
         FROM public.tb_order_cancellations c
        WHERE (:privileged OR c.requested_by = :actorId)
        ORDER BY c.id DESC LIMIT :limit OFFSET :offset`,
      { privileged, actorId: current.id, limit, offset },
    );
    res.json({ data, pagination: pagination(page, limit) });
  }));

  router.get('/cancellations/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const found = await one<RequestRow>(
      pg,
      `SELECT id, order_id, requested_by, status FROM public.tb_order_cancellations WHERE id = :id`,
      { id: cancellationId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    }
    const items = await rows(
      pg,
      `SELECT id, cancellation_id, order_id, order_item_id, quantity, reason, requested_by
         FROM public.tbd_cancellation_items WHERE cancellation_id = :id ORDER BY id`,
      { id: cancellationId },
    );
    res.json({ cancellation: found, items });
  }));

  router.post('/cancellations', sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(cancellationSchema, req.body);
    const order = await getOrder(pg, body.order_id);
    if (!canRequest(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
    if (order.fulfillment_status === 'Delivered' || order.fulfillment_status === 'Returned') {
      throw new AppError(409, 'CANCELLATION_NOT_ALLOWED', 'El pedido ya no puede cancelarse');
    }
    const created = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tb_order_cancellations(order_id, requested_by, reason, status)
         VALUES (:orderId, :requestedBy, :reason, :status)
         RETURNING id, order_id, requested_by, reason, status, creation_date`,
        { orderId: body.order_id, requestedBy: current.id, reason: body.reason, status: body.status },
        transaction,
      );
    });
    res.status(201).json({ cancellation: created });
  }));

  router.patch('/cancellations/:id', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const body = parseBody(
      z
        .object({
          status: z.enum(REQUEST_STATES),
          reason: z.string().trim().min(3).max(4000).optional(),
        })
        .strict(),
      req.body,
    );
    const updated = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_order_cancellations SET status = :status,
                reason = COALESCE(:reason, reason), last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, order_id, requested_by, status, last_update`,
        { id: cancellationId, status: body.status, reason: body.reason ?? null },
        transaction,
      );
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    res.json({ cancellation: updated });
  }));

  router.delete('/cancellations/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_order_cancellations SET status = 'Rejected', last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status <> 'Rejected' RETURNING id`,
        { id: cancellationId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    res.status(204).end();
  }));

  // -------------------------- Partidas cancelación ------------------------
  router.get('/cancellations/:id/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const found = await one<RequestRow>(
      pg,
      'SELECT id, order_id, requested_by, status FROM public.tb_order_cancellations WHERE id = :id',
      { id: cancellationId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    }
    const data = await rows(
      pg,
      `SELECT id, cancellation_id, order_id, order_item_id, quantity, reason, requested_by
         FROM public.tbd_cancellation_items WHERE cancellation_id = :id ORDER BY id`,
      { id: cancellationId },
    );
    res.json({ data });
  }));

  router.post('/cancellations/:id/items', sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const body = parseBody(cancellationItemSchema, req.body);
    const found = await one<RequestRow>(
      pg,
      'SELECT id, order_id, requested_by, status FROM public.tb_order_cancellations WHERE id = :id',
      { id: cancellationId },
    );
    if (!found) throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    if (!isPrivileged(current) && current.role !== 'support' && found.requested_by !== current.id) {
      throw new AppError(404, 'NOT_FOUND', 'Cancelación no encontrada');
    }
    if (body.order_item_id) await assertOrderItem(pg, body.order_id, body.order_item_id);
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbd_cancellation_items
           (cancellation_id, order_id, order_item_id, quantity, reason, requested_by)
         VALUES (:cancellationId, :orderId, :orderItemId, :quantity, :reason, :requestedBy)
         RETURNING id, cancellation_id, order_id, order_item_id, quantity, reason, requested_by`,
        {
          cancellationId,
          orderId: body.order_id,
          orderItemId: body.order_item_id ?? null,
          quantity: body.quantity,
          reason: body.reason,
          requestedBy: current.id,
        },
        transaction,
      );
    });
    res.status(201).json({ cancellation_item: item });
  }));

  router.patch('/cancellations/:id/items/:itemId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const body = parseBody(
      z
        .object({
          quantity: z.number().int().min(1).max(100000).optional(),
          reason: z.string().trim().min(3).max(4000).optional(),
        })
        .strict(),
      req.body,
    );
    const fields: string[] = [];
    const values: Record<string, unknown> = { itemId, cancellationId };
    for (const key of ['quantity', 'reason'] as const) {
      if (body[key] !== undefined) {
        fields.push(`${key} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const item = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbd_cancellation_items SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :itemId AND cancellation_id = :cancellationId
          RETURNING id, cancellation_id, quantity, reason, last_update`,
        values,
        transaction,
      );
    });
    if (!item) throw new AppError(404, 'NOT_FOUND', 'Partida de cancelación no encontrada');
    res.json({ cancellation_item: item });
  }));

  router.delete('/cancellations/:id/items/:itemId', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const cancellationId = idParam(req.params.id);
    const itemId = idParam(req.params.itemId, 'itemId');
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `DELETE FROM public.tbd_cancellation_items
          WHERE id = :itemId AND cancellation_id = :cancellationId RETURNING id`,
        { itemId, cancellationId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Partida de cancelación no encontrada');
    res.status(204).end();
  }));

  return router;
}
