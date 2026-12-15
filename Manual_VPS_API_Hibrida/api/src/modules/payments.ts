import { Router } from 'express';
import { z } from 'zod';
import { setAuditContext } from '../db/audit-context.js';
import type { PostgresStore } from '../db/postgres.js';
import { one, rows } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { pageParams, pagination } from '../http/pagination.js';
import { currentRequestId } from '../http/request-context.js';
import { isPrivileged, requireRoles } from '../security/rbac.js';
import { actor, canReadOrder, getOrder, idParam, parseBody, sendAsync } from './common.js';

const PAYMENT_STATES = ['Pending', 'Approved', 'Rejected', 'Refunded'] as const;

const typeSchema = z
  .object({
    code: z.string().trim().min(2).max(30),
    description: z.string().trim().min(1).max(2000),
    status: z.boolean().optional(),
  })
  .strict();

const methodSchema = z
  .object({
    payment_method_type_id: z.number().int().positive(),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.boolean().optional(),
  })
  .strict();

const paymentSchema = z
  .object({
    order_id: z.number().int().positive().nullable().optional(),
    purchase_group_id: z.number().int().positive().nullable().optional(),
    user_payment_method_id: z.number().int().positive().nullable().optional(),
    amount: z.coerce.number().min(0.01),
    installment_number: z.number().int().min(1).max(32767).nullable().optional(),
    installment_total: z.number().int().min(1).max(32767).nullable().optional(),
    payment_status: z.enum(PAYMENT_STATES).default('Pending'),
  })
  .strict();

const paymentPatchSchema = paymentSchema.partial().extend({
  payment_status: z.enum(PAYMENT_STATES).optional(),
});

const transactionSchema = z
  .object({
    transaction_reference: z.string().trim().min(3).max(255),
    gateway_response: z.string().trim().max(20000).nullable().optional(),
    status: z.boolean().optional(),
  })
  .strict();

const refundSchema = z
  .object({
    payment_id: z.number().int().positive(),
    amount: z.coerce.number().min(0.01),
    reason: z.string().trim().max(4000).nullable().optional(),
  })
  .strict();

export function paymentsRouter(pg: PostgresStore): Router {
  const router = Router();

  // ------------------------- Catálogo de tipos ----------------------------
  router.get('/payment-method-types', sendAsync(async (_req, res) => {
    const data = await rows(
      pg,
      `SELECT id, code, description, status, creation_date, last_update
         FROM public.tbc_payment_methods_types WHERE status = TRUE ORDER BY code`,
    );
    res.json({ data });
  }));

  router.post('/payment-method-types', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(typeSchema, req.body);
    const type = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tbc_payment_methods_types(code, description, status)
         VALUES (:code, :description, :status)
         RETURNING id, code, description, status`,
        { code: body.code, description: body.description, status: body.status ?? true },
        transaction,
      );
    });
    res.status(201).json({ payment_method_type: type });
  }));

  router.patch('/payment-method-types/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const typeId = idParam(req.params.id);
    const body = parseBody(typeSchema.partial().strict(), req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: typeId };
    for (const [key, column] of [
      ['code', 'code'],
      ['description', 'description'],
      ['status', 'status'],
    ] as const) {
      if (body[key] !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const type = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbc_payment_methods_types SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, code, description, status, last_update`,
        values,
        transaction,
      );
    });
    if (!type) throw new AppError(404, 'NOT_FOUND', 'Tipo de método de pago no encontrado');
    res.json({ payment_method_type: type });
  }));

  router.delete('/payment-method-types/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const typeId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tbc_payment_methods_types SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: typeId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Tipo de método de pago no encontrado');
    res.status(204).end();
  }));

  // --------------------------- Catálogo de métodos ------------------------
  router.get('/payment-methods', sendAsync(async (_req, res) => {
    const data = await rows(
      pg,
      `SELECT m.id, m.payment_method_type_id, m.name, m.description, m.status,
              t.code AS type_code
         FROM public.tb_payment_methods m
         JOIN public.tbc_payment_methods_types t ON t.id = m.payment_method_type_id
        WHERE m.status = TRUE ORDER BY m.name`,
    );
    res.json({ data });
  }));

  router.post('/payment-methods', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(methodSchema, req.body);
    const type = await one<{ id: number }>(
      pg,
      'SELECT id FROM public.tbc_payment_methods_types WHERE id = :id AND status = TRUE',
      { id: body.payment_method_type_id },
    );
    if (!type) throw new AppError(422, 'TYPE_INVALID', 'El tipo de método de pago no existe o está inactivo');
    const method = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tb_payment_methods(payment_method_type_id, name, description, status)
         VALUES (:typeId, :name, :description, :status)
         RETURNING id, payment_method_type_id, name, description, status`,
        {
          typeId: body.payment_method_type_id,
          name: body.name,
          description: body.description ?? null,
          status: body.status ?? true,
        },
        transaction,
      );
    });
    res.status(201).json({ payment_method: method });
  }));

  router.patch('/payment-methods/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const methodId = idParam(req.params.id);
    const body = parseBody(methodSchema.partial().strict(), req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: methodId };
    for (const [key, column] of [
      ['payment_method_type_id', 'payment_method_type_id'],
      ['name', 'name'],
      ['description', 'description'],
      ['status', 'status'],
    ] as const) {
      if (body[key] !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const method = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payment_methods SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, payment_method_type_id, name, description, status, last_update`,
        values,
        transaction,
      );
    });
    if (!method) throw new AppError(404, 'NOT_FOUND', 'Método de pago no encontrado');
    res.json({ payment_method: method });
  }));

  router.delete('/payment-methods/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const methodId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payment_methods SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND status = TRUE RETURNING id`,
        { id: methodId },
        transaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Método de pago no encontrado');
    res.status(204).end();
  }));

  // ------------------------------- Pagos ----------------------------------
  router.get('/payments', sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const status = typeof req.query.payment_status === 'string' ? req.query.payment_status.slice(0, 20) : '';
    const privileged = isPrivileged(current) || current.role === 'support';
    const scope = privileged
      ? 'TRUE'
      : `(EXISTS (SELECT 1 FROM public.tb_orders o WHERE o.id = p.order_id AND o.buyer_id = :actorId)
          OR EXISTS (SELECT 1 FROM public.tbd_user_payment_methods m
                      WHERE m.id = p.user_payment_method_id AND m.user_id = :actorId))`;
    const filter = `${scope} AND (:status = '' OR p.payment_status = :status)`;
    const values = { actorId: current.id, status, limit, offset };
    const data = await rows(
      pg,
      `SELECT p.id, p.order_id, p.purchase_group_id, p.user_payment_method_id, p.amount,
              p.installment_number, p.installment_total, p.payment_status, p.creation_date, p.last_update
         FROM public.tb_payments p WHERE ${filter} ORDER BY p.id DESC LIMIT :limit OFFSET :offset`,
      values,
    );
    const total = await one<{ count: string }>(
      pg,
      `SELECT COUNT(*)::text AS count FROM public.tb_payments p WHERE ${filter}`,
      values,
    );
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.get('/payments/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const payment = await one(
      pg,
      `SELECT p.id, p.order_id, p.purchase_group_id, p.user_payment_method_id, p.amount,
              p.installment_number, p.installment_total, p.payment_status, p.creation_date, p.last_update
         FROM public.tb_payments p WHERE p.id = :id`,
      { id: paymentId },
    );
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    if (!isPrivileged(current) && current.role !== 'support') {
      const owned = await one<{ id: number }>(
        pg,
        `SELECT 1 AS id FROM public.tb_orders o
          WHERE o.id = (SELECT order_id FROM public.tb_payments WHERE id = :id) AND o.buyer_id = :actorId
         UNION ALL
         SELECT 1 AS id FROM public.tbd_user_payment_methods m
          WHERE m.id = (SELECT user_payment_method_id FROM public.tb_payments WHERE id = :id)
            AND m.user_id = :actorId LIMIT 1`,
        { id: paymentId, actorId: current.id },
      );
      if (!owned) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    }
    res.json({ payment });
  }));

  router.post('/payments', sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(paymentSchema, req.body);
    if (body.order_id === undefined && body.purchase_group_id === undefined) {
      throw new AppError(422, 'ORDER_REQUIRED', 'Indica order_id o purchase_group_id');
    }
    if (body.order_id) {
      const order = await getOrder(pg, body.order_id);
      if (!canReadOrder(current, order)) throw new AppError(404, 'NOT_FOUND', 'Pedido no encontrado');
      if (!isPrivileged(current) && current.role !== 'support' && order.buyer_id !== current.id) {
        throw new AppError(403, 'FORBIDDEN', 'Solo el comprador o administración puede registrar el pago');
      }
    }
    if (body.user_payment_method_id) {
      const method = await one<{ user_id: number }>(
        pg,
        'SELECT user_id FROM public.tbd_user_payment_methods WHERE id = :id AND status = TRUE',
        { id: body.user_payment_method_id },
      );
      if (!method) throw new AppError(422, 'PAYMENT_METHOD_INVALID', 'El método de pago no existe o está inactivo');
      if (!isPrivileged(current) && method.user_id !== current.id) {
        throw new AppError(403, 'FORBIDDEN', 'El método de pago no pertenece al usuario');
      }
    }
    const payment = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `INSERT INTO public.tb_payments
           (order_id, purchase_group_id, user_payment_method_id, amount,
            installment_number, installment_total, payment_status)
         VALUES (:orderId, :purchaseGroupId, :methodId, :amount,
                 :installmentNumber, :installmentTotal, :paymentStatus)
         RETURNING id, order_id, purchase_group_id, user_payment_method_id, amount,
                   installment_number, installment_total, payment_status, creation_date`,
        {
          orderId: body.order_id ?? null,
          purchaseGroupId: body.purchase_group_id ?? null,
          methodId: body.user_payment_method_id ?? null,
          amount: body.amount,
          installmentNumber: body.installment_number ?? null,
          installmentTotal: body.installment_total ?? null,
          paymentStatus: body.payment_status,
        },
        transaction,
      );
    });
    res.status(201).json({ payment });
  }));

  router.patch('/payments/:id', sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const body = parseBody(paymentPatchSchema, req.body);
    if (!isPrivileged(current) && current.role !== 'support') {
      if (body.payment_status !== undefined && body.payment_status !== 'Pending') {
        throw new AppError(403, 'FORBIDDEN', 'Solo administración puede aprobar o rechazar pagos');
      }
      const owned = await one<{ id: number }>(
        pg,
        `SELECT 1 AS id FROM public.tb_orders o
          WHERE o.id = (SELECT order_id FROM public.tb_payments WHERE id = :id) AND o.buyer_id = :actorId
         UNION ALL
         SELECT 1 AS id FROM public.tbd_user_payment_methods m
          WHERE m.id = (SELECT user_payment_method_id FROM public.tb_payments WHERE id = :id)
            AND m.user_id = :actorId LIMIT 1`,
        { id: paymentId, actorId: current.id },
      );
      if (!owned) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    }
    const fields: string[] = [];
    const values: Record<string, unknown> = { id: paymentId };
    for (const [key, column] of [
      ['order_id', 'order_id'],
      ['purchase_group_id', 'purchase_group_id'],
      ['user_payment_method_id', 'user_payment_method_id'],
      ['amount', 'amount'],
      ['installment_number', 'installment_number'],
      ['installment_total', 'installment_total'],
      ['payment_status', 'payment_status'],
    ] as const) {
      if (body[key] !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const payment = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payments SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, order_id, amount, payment_status, last_update`,
        values,
        transaction,
      );
    });
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    res.json({ payment });
  }));

  router.delete('/payments/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const payment = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payments SET payment_status = 'Rejected', last_update = CURRENT_TIMESTAMP
          WHERE id = :id AND payment_status <> 'Refunded' RETURNING id`,
        { id: paymentId },
        transaction,
      );
    });
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    res.status(204).end();
  }));

  // -------------------------- Transacciones -------------------------------
  router.get('/payments/:id/transactions', sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    if (!isPrivileged(current) && current.role !== 'support') {
      const owned = await one<{ id: number }>(
        pg,
        `SELECT 1 AS id FROM public.tb_orders o
          WHERE o.id = (SELECT order_id FROM public.tb_payments WHERE id = :id) AND o.buyer_id = :actorId`,
        { id: paymentId, actorId: current.id },
      );
      if (!owned) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
    }
    const data = await rows(
      pg,
      `SELECT id, payment_id, transaction_reference, gateway_response, status, creation_date, last_update
         FROM public.tb_payment_transaction WHERE payment_id = :paymentId ORDER BY id`,
      { paymentId },
    );
    res.json({ data });
  }));

  router.post('/payments/:id/transactions', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const body = parseBody(transactionSchema, req.body);
    const transaction = await pg.withTransaction(async (dbTransaction) => {
      await setAuditContext(pg, dbTransaction, current, currentRequestId(res));
      const payment = await one<{ id: number }>(
        pg,
        'SELECT id FROM public.tb_payments WHERE id = :id',
        { id: paymentId },
        dbTransaction,
      );
      if (!payment) throw new AppError(404, 'NOT_FOUND', 'Pago no encontrado');
      return one(
        pg,
        `INSERT INTO public.tb_payment_transaction
           (payment_id, transaction_reference, gateway_response, status)
         VALUES (:paymentId, :reference, :gateway, :status)
         RETURNING id, payment_id, transaction_reference, gateway_response, status, creation_date`,
        {
          paymentId,
          reference: body.transaction_reference,
          gateway: body.gateway_response ?? null,
          status: body.status ?? true,
        },
        dbTransaction,
      );
    });
    res.status(201).json({ payment_transaction: transaction });
  }));

  router.patch('/payments/:id/transactions/:transactionId', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const transactionId = idParam(req.params.transactionId, 'transactionId');
    const body = parseBody(transactionSchema.partial().strict(), req.body);
    const fields: string[] = [];
    const values: Record<string, unknown> = { transactionId, paymentId };
    for (const [key, column] of [
      ['transaction_reference', 'transaction_reference'],
      ['gateway_response', 'gateway_response'],
      ['status', 'status'],
    ] as const) {
      if (body[key] !== undefined) {
        fields.push(`${column} = :${key}`);
        values[key] = body[key];
      }
    }
    if (!fields.length) throw new AppError(422, 'EMPTY_UPDATE', 'No hay campos para actualizar');
    const transaction = await pg.withTransaction(async (dbTransaction) => {
      await setAuditContext(pg, dbTransaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payment_transaction SET ${fields.join(', ')}, last_update = CURRENT_TIMESTAMP
          WHERE id = :transactionId AND payment_id = :paymentId
          RETURNING id, payment_id, transaction_reference, gateway_response, status, last_update`,
        values,
        dbTransaction,
      );
    });
    if (!transaction) throw new AppError(404, 'NOT_FOUND', 'Transacción no encontrada');
    res.json({ payment_transaction: transaction });
  }));

  router.delete('/payments/:id/transactions/:transactionId', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const paymentId = idParam(req.params.id);
    const transactionId = idParam(req.params.transactionId, 'transactionId');
    const deleted = await pg.withTransaction(async (dbTransaction) => {
      await setAuditContext(pg, dbTransaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_payment_transaction SET status = FALSE, last_update = CURRENT_TIMESTAMP
          WHERE id = :transactionId AND payment_id = :paymentId AND status = TRUE RETURNING id`,
        { transactionId, paymentId },
        dbTransaction,
      );
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Transacción no encontrada');
    res.status(204).end();
  }));

  // ------------------------------ Reembolsos ------------------------------
  router.get('/refunds', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const current = actor(res);
    const { page, limit, offset } = pageParams(req);
    const data = await rows(
      pg,
      `SELECT id, payment_id, amount, reason, creation_date, last_update
         FROM public.tb_refunds ORDER BY id DESC LIMIT :limit OFFSET :offset`,
      { limit, offset },
    );
    void current;
    const total = await one<{ count: string }>(pg, 'SELECT COUNT(*)::text AS count FROM public.tb_refunds');
    res.json({ data, pagination: pagination(page, limit, Number(total?.count ?? 0)) });
  }));

  router.get('/refunds/:id', requireRoles('admin', 'superadmin', 'support'), sendAsync(async (req, res) => {
    const refundId = idParam(req.params.id);
    const refund = await one(
      pg,
      `SELECT id, payment_id, amount, reason, creation_date, last_update
         FROM public.tb_refunds WHERE id = :id`,
      { id: refundId },
    );
    if (!refund) throw new AppError(404, 'NOT_FOUND', 'Reembolso no encontrado');
    res.json({ refund });
  }));

  router.post('/refunds', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const body = parseBody(refundSchema, req.body);
    const refund = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      const payment = await one<{ id: number; amount: string; payment_status: string }>(
        pg,
        'SELECT id, amount, payment_status FROM public.tb_payments WHERE id = :id',
        { id: body.payment_id },
        transaction,
      );
      if (!payment) throw new AppError(422, 'PAYMENT_INVALID', 'El pago no existe');
      const already = await one<{ total: string }>(
        pg,
        'SELECT COALESCE(SUM(amount), 0)::text AS total FROM public.tb_refunds WHERE payment_id = :paymentId',
        { paymentId: body.payment_id },
        transaction,
      );
      if (Number(already?.total ?? 0) + body.amount > Number(payment.amount)) {
        throw new AppError(409, 'REFUND_EXCEEDS_PAYMENT', 'El reembolso excede el monto pagado');
      }
      return one(
        pg,
        `INSERT INTO public.tb_refunds(payment_id, amount, reason)
         VALUES (:paymentId, :amount, :reason)
         RETURNING id, payment_id, amount, reason, creation_date`,
        { paymentId: body.payment_id, amount: body.amount, reason: body.reason ?? null },
        transaction,
      );
    });
    res.status(201).json({ refund });
  }));

  router.patch('/refunds/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const refundId = idParam(req.params.id);
    const body = parseBody(refundSchema.partial().strict(), req.body);
    if (body.payment_id !== undefined || body.amount !== undefined) {
      throw new AppError(422, 'FIELD_NOT_ALLOWED', 'Solo se puede corregir el motivo del reembolso');
    }
    const refund = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(
        pg,
        `UPDATE public.tb_refunds SET reason = :reason, last_update = CURRENT_TIMESTAMP
          WHERE id = :id RETURNING id, payment_id, amount, reason, last_update`,
        { id: refundId, reason: body.reason ?? null },
        transaction,
      );
    });
    if (!refund) throw new AppError(404, 'NOT_FOUND', 'Reembolso no encontrado');
    res.json({ refund });
  }));

  router.delete('/refunds/:id', requireRoles('admin', 'superadmin'), sendAsync(async (req, res) => {
    const current = actor(res);
    const refundId = idParam(req.params.id);
    const deleted = await pg.withTransaction(async (transaction) => {
      await setAuditContext(pg, transaction, current, currentRequestId(res));
      return one(pg, 'DELETE FROM public.tb_refunds WHERE id = :id RETURNING id', { id: refundId }, transaction);
    });
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Reembolso no encontrado');
    res.status(204).end();
  }));

  return router;
}
