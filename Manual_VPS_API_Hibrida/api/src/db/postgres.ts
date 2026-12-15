import { Sequelize, type Transaction } from 'sequelize';
import type { Env } from '../config/env.js';
import type { Datastore } from './types.js';

export interface PostgresStore extends Datastore {
  readonly sequelize: Sequelize;
  withTransaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T>;
}

export function createPostgres(env: Env): PostgresStore {
  // Deliberadamente no se llama a sequelize.sync(): el esquema desplegado no se
  // altera desde el arranque de la API. Los cambios viven en sql/*.sql.
  const sequelize = new Sequelize(env.PG_DATABASE, env.PG_USER, env.PG_PASSWORD, {
    dialect: 'postgres',
    host: env.PG_HOST,
    port: env.PG_PORT,
    logging: false,
    pool: { max: env.PG_POOL_MAX, min: 0, acquire: 5000, idle: 10000 },
    dialectOptions: { connectionTimeoutMillis: 3000, statement_timeout: 15000 },
    define: { freezeTableName: true, timestamps: false },
  });

  return {
    name: 'postgres',
    sequelize,
    async ping() {
      await sequelize.query('SELECT 1');
    },
    async close() {
      await sequelize.close();
    },
    async withTransaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
      return sequelize.transaction(work);
    },
  };
}
