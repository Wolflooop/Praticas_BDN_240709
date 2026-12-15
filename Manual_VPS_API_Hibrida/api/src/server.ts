import { pino } from 'pino';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createMongo } from './db/mongo.js';
import { createPostgres } from './db/postgres.js';
import { processOutboxOnce } from './modules/hybrid.js';

const env = loadEnv();
const logger = pino({ level: env.LOG_LEVEL });
const pg = createPostgres(env);
const mongo = createMongo(env);
const stores = [pg, mongo];
const app = createApp({ stores, pg, mongo, env, logger, trustProxyHops: env.TRUST_PROXY_HOPS });

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT }, 'API escuchando');
});

// Reintenta eventos híbridos confirmados en PostgreSQL cuando MongoDB se recupera.
const outboxTimer = setInterval(() => {
  void processOutboxOnce(pg, mongo, logger).catch((error: unknown) => {
    logger.warn({ error: error instanceof Error ? error.name : 'OutboxError' }, 'outbox no disponible; se reintentará');
  });
}, 15000);
outboxTimer.unref();

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  clearInterval(outboxTimer);
  logger.info({ signal }, 'cerrando');
  const hardStop = setTimeout(() => process.exit(1), 10000);
  hardStop.unref();
  server.close(async () => {
    await Promise.allSettled(stores.map((store) => store.close()));
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
