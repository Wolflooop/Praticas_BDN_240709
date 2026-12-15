import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export interface RequestContext {
  requestId: string;
}

/** Disponible en cualquier capa para correlacionar auditoría y outbox. */
export const requestContext = new AsyncLocalStorage<RequestContext>();

export const assignRequestId: RequestHandler = (_req, res, next) => {
  // Lo genera el servidor; se ignora cualquier valor enviado por el cliente.
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  requestContext.run({ requestId }, next);
};

export function currentRequestId(res: { locals: Record<string, unknown> }): string {
  return String(res.locals.requestId ?? requestContext.getStore()?.requestId ?? '');
}
