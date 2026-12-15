import { Router } from 'express';
import type { Datastore } from '../db/types.js';

const TIMEOUT_MS = 4000;

async function check(store: Datastore): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      store.ping(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      }),
    ]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export function healthRouter(stores: Datastore[]): Router {
  const router = Router();

  // Vida del proceso: no toca las bases (lo usa el healthcheck de Docker).
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Disponibilidad real de ambos motores. No expone hosts, usuarios ni errores.
  router.get('/api/v1/health/ready', async (_req, res) => {
    const entries = await Promise.all(stores.map(async (s) => [s.name, await check(s)] as const));
    const ready = entries.every(([, state]) => state === 'up');
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'degraded',
      dependencies: Object.fromEntries(entries),
      request_id: res.locals.requestId,
    });
  });

  return router;
}
