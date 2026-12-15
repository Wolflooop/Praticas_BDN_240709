/** Verifica credenciales y acceso a ambos motores. Solo lectura. */
import { loadEnv } from '../src/config/env.js';
import { createMongo } from '../src/db/mongo.js';
import { createPostgres } from '../src/db/postgres.js';

const env = loadEnv();
let failed = false;
for (const store of [createPostgres(env), createMongo(env)]) {
  try {
    await store.ping();
    console.log(`${store.name}: OK`);
  } catch (error) {
    failed = true;
    console.log(`${store.name}: FALLO (${(error as Error).name})`);
  } finally {
    await store.close();
  }
}
process.exit(failed ? 1 : 0);
