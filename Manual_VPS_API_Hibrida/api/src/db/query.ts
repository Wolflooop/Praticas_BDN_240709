import { QueryTypes, type Transaction } from 'sequelize';
import type { PostgresStore } from '../db/postgres.js';

export async function rows<T extends object>(
  pg: PostgresStore,
  sql: string,
  replacements: Record<string, unknown> = {},
  transaction?: Transaction,
): Promise<T[]> {
  return pg.sequelize.query<T>(sql, {
    type: QueryTypes.SELECT,
    replacements,
    ...(transaction ? { transaction } : {}),
  });
}

export async function one<T extends object>(
  pg: PostgresStore,
  sql: string,
  replacements: Record<string, unknown> = {},
  transaction?: Transaction,
): Promise<T | null> {
  const result = await rows<T>(pg, sql, replacements, transaction);
  return result[0] ?? null;
}

export async function execute(
  pg: PostgresStore,
  sql: string,
  replacements: Record<string, unknown> = {},
  transaction?: Transaction,
): Promise<void> {
  await pg.sequelize.query(sql, {
    replacements,
    ...(transaction ? { transaction } : {}),
  });
}

/** Verifica que una fila exista y esté activa en una tabla con columna status. */
export async function assertActive(
  pg: PostgresStore,
  table: string,
  id: number,
  column = 'id',
  transaction?: Transaction,
): Promise<boolean> {
  const found = await one<{ ok: number }>(
    pg,
    `SELECT 1 AS ok FROM public.${table} WHERE ${column} = :id AND status = TRUE LIMIT 1`,
    { id },
    transaction,
  );
  return found !== null;
}
