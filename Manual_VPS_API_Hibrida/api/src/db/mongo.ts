import { MongoClient, type Db } from 'mongodb';
import type { Env } from '../config/env.js';
import type { Datastore } from './types.js';

export interface MongoStore extends Datastore {
  readonly db: Db;
  readonly client: MongoClient;
}

export function createMongo(env: Env): MongoStore {
  // Usuario y contraseña van separados de la URI para evitar problemas de
  // escape con caracteres especiales.
  const client = new MongoClient(`mongodb://${env.MONGO_HOST}:${env.MONGO_PORT_INTERNAL}`, {
    auth: { username: env.MONGO_USER, password: env.MONGO_PASSWORD },
    authSource: env.MONGO_AUTH_SOURCE,
    serverSelectionTimeoutMS: 3000,
    connectTimeoutMS: 3000,
    appName: 'api-hibrida-utxj',
  });
  const db = client.db(env.MONGO_DATABASE);

  return {
    name: 'mongodb',
    db,
    client,
    async ping() {
      await db.command({ ping: 1 });
    },
    async close() {
      await client.close();
    },
  };
}
