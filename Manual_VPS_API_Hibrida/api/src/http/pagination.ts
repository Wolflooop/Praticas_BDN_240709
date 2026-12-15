import type { Request } from 'express';
import { AppError } from './errors.js';

const PAGE_MAX = 100;

export interface PageParams {
  page: number;
  limit: number;
  offset: number;
}

export function pageParams(req: Request, max = PAGE_MAX): PageParams {
  const rawPage = Number.parseInt(String(req.query.page ?? '1'), 10);
  const rawLimit = Number.parseInt(String(req.query.limit ?? '20'), 10);
  const page = Number.isFinite(rawPage) ? Math.max(1, rawPage) : 1;
  const limit = Number.isFinite(rawLimit) ? Math.min(max, Math.max(1, rawLimit)) : 20;
  return { page, limit, offset: (page - 1) * limit };
}

export function positiveId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > Number.MAX_SAFE_INTEGER) {
    throw new AppError(400, 'INVALID_ID', 'Identificador no válido');
  }
  return id;
}

export function mongoId(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new AppError(400, 'INVALID_ID', 'Identificador fuera del rango entero de MongoDB');
  }
  return value;
}

export function pagination(page: number, limit: number, total?: number) {
  return total === undefined ? { page, limit } : { page, limit, total };
}
