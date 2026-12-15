import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { PostgresStore } from '../db/postgres.js';
import { one } from '../db/query.js';
import { AppError } from '../http/errors.js';
import { positiveId } from '../http/pagination.js';
import { currentActor } from '../security/rbac.js';
import type { Actor } from '../security/types.js';

export function sendAsync(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => void handler(req, res, next).catch(next);
}

export function actor(res: Response): Actor {
  return currentActor(res);
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  return schema.parse(body ?? {});
}

export function idParam(value: unknown, name = 'id'): number {
  try {
    return positiveId(value);
  } catch {
    throw new AppError(400, 'INVALID_ID', `Identificador ${name} no válido`);
  }
}

export async function assertUser(pg: PostgresStore, userId: number, activeOnly = true): Promise<void> {
  const row = await one<{ id: number }>(
    pg,
    `SELECT id FROM public.tb_users WHERE id = :id${activeOnly ? ' AND status = TRUE' : ''}`,
    { id: userId },
  );
  if (!row) throw new AppError(422, 'USER_REFERENCE_INVALID', 'El usuario relacionado no existe o está inactivo');
}

export async function assertProduct(pg: PostgresStore, productId: number): Promise<void> {
  const row = await one<{ id: number }>(
    pg,
    'SELECT id FROM public.tb_products WHERE id = :id AND status = TRUE',
    { id: productId },
  );
  if (!row) throw new AppError(422, 'PRODUCT_REFERENCE_INVALID', 'El producto relacionado no existe o está inactivo');
}

export async function assertCategory(pg: PostgresStore, categoryId: number): Promise<void> {
  const row = await one<{ id: number }>(
    pg,
    'SELECT id FROM public.tbc_categories WHERE id = :id AND status = TRUE',
    { id: categoryId },
  );
  if (!row) throw new AppError(422, 'CATEGORY_REFERENCE_INVALID', 'La categoría no existe o está inactiva');
}

export interface OrderReference {
  id: number;
  buyer_id: number | null;
  seller_id: number;
  fulfillment_status: string;
  status: boolean;
}

export async function getOrder(pg: PostgresStore, orderId: number): Promise<OrderReference> {
  const row = await one<OrderReference>(
    pg,
    'SELECT id, buyer_id, seller_id, fulfillment_status, status FROM public.tb_orders WHERE id = :id',
    { id: orderId },
  );
  if (!row) throw new AppError(422, 'ORDER_REFERENCE_INVALID', 'El pedido relacionado no existe');
  return row;
}

export function canReadOrder(actorUser: Actor, order: { buyer_id: number | null; seller_id: number }): boolean {
  return (
    actorUser.role === 'admin' ||
    actorUser.role === 'superadmin' ||
    actorUser.role === 'support' ||
    order.buyer_id === actorUser.id ||
    order.seller_id === actorUser.id
  );
}

export function canManageOrder(actorUser: Actor, order: { buyer_id: number | null; seller_id: number }): boolean {
  return (
    actorUser.role === 'admin' ||
    actorUser.role === 'superadmin' ||
    actorUser.role === 'support' ||
    order.seller_id === actorUser.id
  );
}

export async function sellerOwnsProduct(pg: PostgresStore, userId: number, productId: number): Promise<boolean> {
  const row = await one<{ exists: boolean }>(
    pg,
    `SELECT EXISTS(
       SELECT 1 FROM public.tbd_products_users_providers
        WHERE user_id = :userId AND product_id = :productId AND status = TRUE
     ) AS exists`,
    { userId, productId },
  );
  return row?.exists === true;
}

export async function assertOrderItem(
  pg: PostgresStore,
  orderId: number,
  orderItemId: number,
): Promise<void> {
  const row = await one<{ id: number }>(
    pg,
    'SELECT id FROM public.tbd_order_items WHERE id = :id AND seller_order_id = :orderId',
    { id: orderItemId, orderId },
  );
  if (!row) throw new AppError(422, 'ORDER_ITEM_INVALID', 'El detalle de pedido no pertenece al pedido');
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function optionalText(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new AppError(422, 'INVALID_TEXT', 'Se esperaba una cadena de texto');
  const trimmed = value.trim();
  if (trimmed.length > max) throw new AppError(422, 'VALUE_TOO_LONG', 'El texto excede la longitud permitida');
  return trimmed;
}

export function requiredText(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string') throw new AppError(422, 'INVALID_TEXT', `${field} es obligatorio`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new AppError(422, 'INVALID_TEXT', `${field} debe tener entre ${min} y ${max} caracteres`);
  }
  return trimmed;
}

export function money(value: unknown, field: string, allowZero = true): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || (!allowZero && parsed === 0)) {
    throw new AppError(422, 'INVALID_AMOUNT', `${field} no es un monto válido`);
  }
  return Math.round(parsed * 100) / 100;
}

export function integer(value: unknown, field: string, min = 0): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new AppError(422, 'INVALID_INTEGER', `${field} debe ser un entero mayor o igual a ${min}`);
  }
  return parsed;
}
