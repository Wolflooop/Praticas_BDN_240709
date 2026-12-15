import type { Transaction } from 'sequelize';
import type { PostgresStore } from '../db/postgres.js';
import type { Actor } from '../security/types.js';

/**
 * Propaga actor y request_id en la conexión actual. Los triggers de auditoría
 * leen estos valores con current_setting(..., true), por lo que la escritura y
 * el trigger deben compartir la misma transacción.
 */
export async function setAuditContext(
  pg: PostgresStore,
  transaction: Transaction,
  actor: Actor | null,
  requestId: string,
): Promise<void> {
  await pg.sequelize.query(
    `SELECT set_config('app.actor_id', :actorId, TRUE),
            set_config('app.actor_role', :actorRole, TRUE),
            set_config('app.request_id', :requestId, TRUE)`,
    {
      transaction,
      replacements: {
        actorId: actor ? String(actor.id) : '',
        actorRole: actor ? actor.role : 'not_registered',
        requestId: requestId.slice(0, 64),
      },
    },
  );
}
