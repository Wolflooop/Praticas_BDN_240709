import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Recurso no encontrado'));
};

interface PgLikeError {
  code?: string;
  constraint?: string;
  detail?: string;
}

export function translateDbError(error: unknown): AppError | null {
  const db = error as PgLikeError | undefined;
  if (!db || typeof db !== 'object' || typeof db.code !== 'string') return null;
  switch (db.code) {
    case '23505':
      return new AppError(409, 'CONFLICT', 'El registro ya existe o viola una restricción única');
    case '23503':
      return new AppError(422, 'REFERENCE_INVALID', 'La referencia relacionada no existe');
    case '23502':
      return new AppError(422, 'REQUIRED_FIELD', 'Falta un campo obligatorio');
    case '23514':
      return new AppError(422, 'CHECK_VIOLATION', 'El valor no cumple una regla del esquema');
    case '22P02':
      return new AppError(400, 'INVALID_VALUE', 'El valor enviado no tiene el tipo esperado');
    case '22001':
      return new AppError(422, 'VALUE_TOO_LONG', 'El valor excede la longitud permitida');
    default:
      return null;
  }
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, _req, res, next) => {
    if (res.headersSent) return next(err);

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Error interno';
    let details: unknown;

    if (err instanceof AppError) {
      ({ status, code, message, details } = err);
    } else if (err instanceof ZodError) {
      status = 422;
      code = 'VALIDATION_ERROR';
      message = 'Datos inválidos';
      details = err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
    } else if (err?.type === 'entity.parse.failed') {
      [status, code, message] = [400, 'INVALID_JSON', 'El cuerpo no es un JSON válido'];
    } else if (err?.type === 'entity.too.large') {
      [status, code, message] = [413, 'PAYLOAD_TOO_LARGE', 'El cuerpo excede el límite'];
    } else {
      const translated = translateDbError(err);
      if (translated) {
        status = translated.status;
        code = translated.code;
        message = translated.message;
      }
    }

    if (status >= 500) {
      logger.error(
        { requestId: res.locals.requestId, error: err?.name },
        'request failed',
      );
    }
    const body: Record<string, unknown> = {
      error: { code, message },
      request_id: res.locals.requestId,
    };
    if (details !== undefined) (body.error as Record<string, unknown>).details = details;
    res.status(status).json(body);
  };
}
