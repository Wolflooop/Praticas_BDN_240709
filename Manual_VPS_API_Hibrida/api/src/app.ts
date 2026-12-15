import express, { type Express, type RequestHandler } from 'express';
import path from 'node:path';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env.js';
import type { MongoStore } from './db/mongo.js';
import type { PostgresStore } from './db/postgres.js';
import type { Datastore } from './db/types.js';
import { errorHandler, notFound } from './http/errors.js';
import { healthRouter } from './http/health.js';
import { assignRequestId } from './http/request-context.js';
import { auditMiddleware } from './modules/audit.js';
import { authenticationRouter, optionalAuth, requireAuth } from './modules/auth.js';
import { catalogAdminRouter, publicCatalogRouter } from './modules/catalog.js';
import { graphqlRouter } from './modules/graphql.js';
import { hybridRouter } from './modules/hybrid.js';
import { logisticsRouter } from './modules/logistics.js';
import { logsRouter } from './modules/logs.js';
import { mongoRouter } from './modules/mongo.js';
import { ordersRouter } from './modules/orders.js';
import { paymentsRouter } from './modules/payments.js';
import { simulationRouter } from './modules/simulation.js';
import { usersRouter } from './modules/users.js';

export interface AppDeps {
  stores: Datastore[];
  pg: PostgresStore;
  mongo: MongoStore;
  env: Env;
  logger: Logger;
  trustProxyHops?: number;
}

function cors(origins: string): RequestHandler {
  const allowed = origins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return (req, res, next) => {
    const origin = req.header('origin');
    res.setHeader('Vary', 'Origin');
    if (origin && (allowed.includes(origin) || allowed.includes('*'))) {
      res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-Request-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export function createApp({ stores, pg, mongo, env, logger, trustProxyHops = 0 }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxyHops);

  app.use(assignRequestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => (res as express.Response).locals.requestId,
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, path: String(req.url).split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      strictTransportSecurity: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://unpkg.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(cors(env.CORS_ORIGINS));
  app.use(express.json({ limit: '100kb' }));

  app.use(healthRouter(stores));
  app.get('/openapi.json', (_req, res) => res.sendFile(path.join(process.cwd(), 'docs', 'openapi.json')));
  app.get('/docs', (_req, res) => {
    res
      .type('html')
      .send(
        `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>API híbrida · Swagger</title><link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script><script src="/swagger-init.js"></script></body></html>`,
      );
  });
  app.get('/swagger-init.js', (_req, res) => {
    res.type('application/javascript').send("SwaggerUIBundle({url:'/openapi.json',dom_id:'#swagger-ui',persistAuthorization:true});");
  });

  // El JWT se resuelve una sola vez; las rutas públicas lo aprovechan si viene
  // y las privadas exigen que exista.
  app.use(optionalAuth(pg, env));

  app.use('/api/v1', auditMiddleware(pg, mongo, logger));
  app.use('/api/v1', authenticationRouter(pg, env));
  app.use('/api/v1', publicCatalogRouter(pg, mongo));
  app.use('/api/v1', requireAuth(pg, env));
  app.use('/api/v1', usersRouter(pg));
  app.use('/api/v1', catalogAdminRouter(pg));
  app.use('/api/v1', ordersRouter(pg));
  app.use('/api/v1', paymentsRouter(pg));
  app.use('/api/v1', logisticsRouter(pg));
  app.use('/api/v1', mongoRouter(mongo, pg));
  app.use('/api/v1', hybridRouter(pg, mongo, logger));
  app.use('/api/v1', logsRouter(pg, mongo));
  app.use('/api/v1', simulationRouter(pg, mongo, env, logger));

  // GraphQL tiene su propio endpoint y auditoría explícita.
  app.use(graphqlRouter(pg, mongo, logger, env));

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
