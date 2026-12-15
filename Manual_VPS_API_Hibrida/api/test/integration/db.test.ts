/** Requiere motores reales definidos por las variables de entorno. Solo hace ping. */
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createMongo } from '../../src/db/mongo.js';
import { createPostgres } from '../../src/db/postgres.js';

const env = loadEnv();
const pg = createPostgres(env);
const mongo = createMongo(env);
const stores = [pg, mongo];
const logger = pino({ level: 'silent' });

afterAll(async () => {
  await Promise.all(stores.map((s) => s.close()));
});

describe('conexiones reales', () => {
  it('responde ready con PostgreSQL y MongoDB autenticados', async () => {
    const res = await request(createApp({ stores, pg, mongo, env, logger })).get('/api/v1/health/ready');
    expect(res.body.dependencies).toEqual({ postgres: 'up', mongodb: 'up' });
  });
  it('marca down ante contraseñas incorrectas', async () => {
    const bad = { ...env, PG_PASSWORD: 'incorrecta', MONGO_PASSWORD: 'incorrecta' };
    const wrongPg = createPostgres(bad);
    const wrongMongo = createMongo(bad);
    const wrong = [wrongPg, wrongMongo];
    const res = await request(createApp({ stores: wrong, pg: wrongPg, mongo: wrongMongo, env: bad, logger })).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.dependencies).toEqual({ postgres: 'down', mongodb: 'down' });
    await Promise.all(wrong.map((s) => s.close()));
  });
});
