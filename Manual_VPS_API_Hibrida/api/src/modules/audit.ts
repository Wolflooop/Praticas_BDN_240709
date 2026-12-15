import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import type { MongoStore } from '../db/mongo.js';
import type { PostgresStore } from '../db/postgres.js';
import { execute } from '../db/query.js';
import type { Actor } from '../security/types.js';

const OMIT_PATHS = ['/health', '/api/v1/health/ready', '/openapi.json', '/docs', '/swagger-init.js'];

export interface AuditTarget {
  table: string;
  resource: string;
  engine: 'postgres' | 'mongodb' | 'hybrid' | 'api' | 'graphql';
  collection: string;
}

export function targetFor(path: string): AuditTarget {
  const clean = path.replace(/^\/api\/v1/, '');
  const segments = clean.split('/').filter(Boolean);
  const resource = segments[0] ?? 'api';

  if (segments.includes('addresses') && !segments.includes('sql-addresses')) {
    return { table: 'col_users_adress', resource: 'addresses', engine: 'mongodb', collection: 'col_users_adress' };
  }
  if (segments.includes('reviews')) {
    return { table: 'col_products_reviews', resource: 'reviews', engine: 'mongodb', collection: 'col_products_reviews' };
  }
  if (segments.includes('tracking')) {
    return { table: 'col_shipment_tracking', resource: 'tracking', engine: 'mongodb', collection: 'col_shipment_tracking' };
  }
  if (segments.includes('profile') || segments.includes('detail')) {
    return { table: `tb_${resource}`, resource, engine: 'hybrid', collection: 'api' };
  }
  if (resource === 'graphql') {
    return { table: 'graphql', resource: 'graphql', engine: 'graphql', collection: 'col_logs' };
  }

  const tableByResource: Record<string, string> = {
    auth: 'tb_users',
    users: 'tb_users',
    products: 'tb_products',
    categories: 'tbc_categories',
    orders: 'tb_orders',
    payments: 'tb_payments',
    refunds: 'tb_refunds',
    shipments: 'tb_shipments',
    returns: 'tb_returns',
    cancellations: 'tb_order_cancellations',
    'payment-methods': 'tb_payment_methods',
    'payment-method-types': 'tbc_payment_methods_types',
    logs: 'tb_logs',
    simulation: 'api_outbox',
  };
  const table = tableByResource[resource] ?? 'api';
  return {
    table,
    resource,
    engine: resource === 'simulation' || resource === 'auth' ? 'api' : table === 'api' ? 'api' : 'postgres',
    collection: 'api',
  };
}

function documentId(path: string): string {
  const segments = path.split('/').filter(Boolean);
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const value = segments[index];
    if (value && (/^\d+$/.test(value) || /^[a-f0-9]{24}$/i.test(value))) return value;
  }
  return '-';
}

function operationFor(method: string, status: number): {
  operation: 'CREATE' | 'READ' | 'UPDATE' | 'DELETE' | 'AUTH_DENIED';
  tableOperation: 'Create' | 'Read' | 'Update' | 'Delete';
} {
  if (status === 401 || status === 403) {
    return { operation: 'AUTH_DENIED', tableOperation: method === 'POST' ? 'Create' : method === 'DELETE' ? 'Delete' : method === 'GET' ? 'Read' : 'Update' };
  }
  switch (method) {
    case 'POST':
      return { operation: 'CREATE', tableOperation: 'Create' };
    case 'DELETE':
      return { operation: 'DELETE', tableOperation: 'Delete' };
    case 'PATCH':
    case 'PUT':
      return { operation: 'UPDATE', tableOperation: 'Update' };
    default:
      return { operation: 'READ', tableOperation: 'Read' };
  }
}

function outcomeFor(status: number): 'success' | 'denied' | 'error' {
  if (status >= 500) return 'error';
  if (status >= 400) return 'denied';
  return 'success';
}

export function auditMiddleware(pg: PostgresStore, mongo: MongoStore, logger: Logger): RequestHandler {
  return (req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      const path = req.path;
      if (OMIT_PATHS.some((item) => path === item || path.startsWith(`${item}/`))) return;

      const requestId = String(res.locals.requestId ?? randomUUID());
      const actor = res.locals.actor as Actor | undefined;
      const actorId = actor?.id ?? null;
      const actorRole = actor?.role ?? 'not_registered';
      const method = req.method.toUpperCase();
      const { operation, tableOperation } = operationFor(method, res.statusCode);
      const status = outcomeFor(res.statusCode);
      const target = targetFor(path);
      const durationMs = Date.now() - started;
      const description = `${method} ${path}; actor_id=${actorId ?? 'anonymous'}; actor_role=${actorRole}; http_status=${res.statusCode}; request_id=${requestId}`;
      const event = {
        event_id: randomUUID(),
        request_id: requestId,
        timestamp: new Date(),
        operation,
        user: actorId === null ? 'anonymous' : String(actorId),
        actor_id: actorId,
        role: actorRole,
        actor_role: actorRole,
        ip_address: req.ip || 'unknown',
        collection: target.collection,
        engine: target.engine,
        resource: target.resource,
        table: target.table,
        document_id: documentId(path),
        method,
        endpoint: path,
        description,
        status,
        outcome: status.toUpperCase(),
        http_status: res.statusCode,
        source: 'rest',
        duration_ms: durationMs,
      };

      // Esta escritura no se audita a sí misma: col_logs no pasa por el
      // middleware y tb_logs no tiene triggers de auditoría.
      void mongo.db.collection('col_logs').insertOne(event).catch((error: unknown) => {
        logger.warn(
          { requestId, error: error instanceof Error ? error.name : 'AuditWriteError' },
          'no se pudo persistir col_logs',
        );
      });

      // Las consultas de bitácora no se reinsertan en tb_logs para evitar
      // crecimiento recursivo; sí quedan registradas en col_logs.
      if (target.resource === 'logs') return;

      void execute(
        pg,
        `INSERT INTO public.tb_logs
           (table_name, record_id, table_operation, db_user, table_description,
            operation_date, operation_status, request_id, actor_id, actor_role,
            engine, resource, endpoint, outcome, http_status, source, duration_ms, ip_address)
         SELECT :tableName, CAST(:recordId AS BIGINT), :tableOperation, SESSION_USER, :description,
                CURRENT_TIMESTAMP, :success, :requestId, CAST(:actorId AS BIGINT), :actorRole,
                :engine, :resource, :endpoint, :outcome, CAST(:httpStatus AS SMALLINT),
                'rest', CAST(:durationMs AS INTEGER), CAST(:ipAddress AS INET)`,
        {
          tableName: target.table.slice(0, 80),
          recordId: documentId(path) === '-' ? null : documentId(path),
          tableOperation,
          description,
          success: res.statusCode < 400,
          requestId,
          actorId,
          actorRole,
          engine: target.engine,
          resource: target.resource,
          endpoint: path.slice(0, 500),
          outcome: status.toUpperCase(),
          httpStatus: res.statusCode,
          durationMs,
          ipAddress: req.ip || null,
        },
      ).catch((error: unknown) => {
        logger.warn(
          { requestId, error: error instanceof Error ? error.name : 'AuditWriteError' },
          'no se pudo persistir tb_logs',
        );
      });
    });
    next();
  };
}

export interface GraphqlAuditInput {
  request: Request;
  response: Response;
  actor: Actor | null;
  operationName: string | null;
  operationType: 'query' | 'mutation' | 'subscription' | null;
  errors: readonly unknown[];
  durationMs: number;
  resourceIds?: string[];
}

/** Auditoría explícita para GraphQL, que no pasa por auditMiddleware. */
export async function auditGraphql(
  pg: PostgresStore,
  mongo: MongoStore,
  logger: Logger,
  input: GraphqlAuditInput,
): Promise<void> {
  const requestId = String(input.response.locals.requestId ?? randomUUID());
  const actorId = input.actor?.id ?? null;
  const actorRole = input.actor?.role ?? 'not_registered';
  const operation = input.operationType === 'mutation' ? 'UPDATE' : 'READ';
  const status = input.errors.length ? 'error' : 'success';
  const description = `GraphQL ${input.operationName ?? 'anonymous'}; actor_id=${actorId ?? 'anonymous'}; actor_role=${actorRole}; errors=${input.errors.length}; request_id=${requestId}`;
  const documentId = input.resourceIds?.[0] ?? '-';
  const event = {
    event_id: randomUUID(),
    request_id: requestId,
    timestamp: new Date(),
    operation,
    user: actorId === null ? 'anonymous' : String(actorId),
    actor_id: actorId,
    role: actorRole,
    actor_role: actorRole,
    ip_address: input.request.ip || 'unknown',
    collection: 'col_logs',
    engine: 'graphql',
    resource: 'graphql',
    table: 'graphql',
    document_id: documentId,
    method: 'POST',
    endpoint: '/graphql',
    description,
    status,
    outcome: status.toUpperCase(),
    http_status: input.response.statusCode,
    source: 'graphql',
    duration_ms: input.durationMs,
    operation_name: input.operationName,
  };

  await Promise.allSettled([
    mongo.db.collection('col_logs').insertOne(event),
    execute(
      pg,
      `INSERT INTO public.tb_logs
         (table_name, record_id, table_operation, db_user, table_description,
          operation_date, operation_status, request_id, actor_id, actor_role,
          engine, resource, endpoint, outcome, http_status, source, duration_ms, ip_address)
       SELECT 'graphql', CAST(:recordId AS BIGINT), :tableOperation, SESSION_USER, :description,
              CURRENT_TIMESTAMP, :success, :requestId, CAST(:actorId AS BIGINT), :actorRole,
              'graphql', 'graphql', '/graphql', :outcome, CAST(:httpStatus AS SMALLINT), 'graphql', CAST(:durationMs AS INTEGER), CAST(:ipAddress AS INET)`,
      {
        recordId: /^\d+$/.test(documentId) ? documentId : null,
        tableOperation: operation === 'UPDATE' ? 'Update' : 'Read',
        description,
        success: input.errors.length === 0,
        requestId,
        actorId,
        actorRole,
        outcome: status.toUpperCase(),
        httpStatus: input.response.statusCode,
        durationMs: input.durationMs,
        ipAddress: input.request.ip || null,
      },
    ),
  ]).then((results) => {
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.warn({ requestId, error: 'AuditWriteError' }, 'no se pudo persistir auditoría GraphQL');
      }
    }
  });
}
