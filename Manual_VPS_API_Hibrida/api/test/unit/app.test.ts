import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import type { Datastore } from '../../src/db/types.js';
import type { PostgresStore } from '../../src/db/postgres.js';
import type { MongoStore } from '../../src/db/mongo.js';

const fake = (name: Datastore['name'], up = true): Datastore => ({
  name,
  ping: async () => {
    if (!up) throw new Error('secreto-interno');
  },
  close: async () => {},
});
const env = loadEnv({
  JWT_SECRET: 'unit-test-secret-with-more-than-32-characters',
  PG_HOST: '127.0.0.1', PG_PORT: '5432', PG_DATABASE: 'test', PG_USER: 'test', PG_PASSWORD: 'test',
  MONGO_HOST: '127.0.0.1', MONGO_PORT_INTERNAL: '27017', MONGO_DATABASE: 'test',
  MONGO_USER: 'test', MONGO_PASSWORD: 'test', MONGO_AUTH_SOURCE: 'admin',
});
const fakePg = { name: 'postgres' as const, ping: async () => {}, close: async () => {}, sequelize: { query: async () => [] } } as unknown as PostgresStore;
const fakeMongo = { name: 'mongodb' as const, ping: async () => {}, close: async () => {}, db: { collection: () => ({ insertOne: async () => ({}) }) } } as unknown as MongoStore;
const app = (mongoUp = true) => {
  const pg = { ...fakePg, ping: async () => {} } as PostgresStore;
  const mongo = { ...fakeMongo, ping: async () => { if (!mongoUp) throw new Error('secreto-interno'); } } as MongoStore;
  return createApp({ stores: [pg, mongo], pg, mongo, env, logger: pino({ level: 'silent' }) });
};

describe('API base', () => {
  it('GET /health responde 200 y genera su propio request_id', async () => {
    const res = await request(app()).get('/health').set('X-Request-Id', 'falso');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('ready = 200 con ambos motores', async () => {
    const res = await request(app()).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.dependencies).toEqual({ postgres: 'up', mongodb: 'up' });
  });
  it('ready = 503 si cae MongoDB, sin filtrar el error', async () => {
    const res = await request(app(false)).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.dependencies.mongodb).toBe('down');
    expect(JSON.stringify(res.body)).not.toContain('secreto-interno');
  });
  it('catálogo público no exige JWT', async () => {
    const res = await request(app()).get('/api/v1/products');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
  it('recurso privado exige JWT', async () => {
    const res = await request(app()).get('/api/v1/users');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });
  it('ruta inexistente = 404 uniforme', async () => {
    const res = await request(app()).get('/nada');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
  it('JSON inválido = 400', async () => {
    const res = await request(app()).post('/x').set('Content-Type', 'application/json').send('{mal');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
  it('la configuración inválida nombra variables, no valores', () => {
    expect(() => loadEnv({ PG_PASSWORD: 'x9y8', API_PORT: 'abc' })).toThrow(/PG_HOST/);
    expect(() => loadEnv({ PG_PASSWORD: 'x9y8', API_PORT: 'abc' })).not.toThrow(/x9y8|abc/);
  });
});
