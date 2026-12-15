import type { SqlDatabase } from './database';
import { CURRENT_SCHEMA_VERSION, GAME_SESSION_TABLE, SCHEMA_V2_SQL, SINGLETON_ID } from './schema';
import { createSessionId } from './session-id';

interface UserVersionRow {
  user_version: number;
}

interface TableInfoRow {
  name: string;
}

interface ExistingSessionIdentityRow {
  session_id: string;
  revision: number;
}

/**
 * Applies schema migrations up to CURRENT_SCHEMA_VERSION using
 * `PRAGMA user_version`. Safe to call repeatedly: at the current version it
 * is a no-op, and every DDL statement is idempotent. Existing v1 databases
 * are migrated in place without discarding saved games or player statistics.
 * A database newer than this build understands is an error rather than a
 * silent downgrade.
 */
export async function runMigrations(db: SqlDatabase): Promise<void> {
  const row = await db.getFirstAsync<UserVersionRow>('PRAGMA user_version;');
  const currentVersion = row?.user_version ?? 0;

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported database version ${currentVersion}; this build supports up to ${CURRENT_SCHEMA_VERSION}.`
    );
  }
  if (currentVersion === CURRENT_SCHEMA_VERSION) {
    return;
  }
  if (currentVersion === 0) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(SCHEMA_V2_SQL);
      await txn.execAsync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    });
    return;
  }
  if (currentVersion === 1) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      const columns = await txn.getAllAsync<TableInfoRow>(
        `PRAGMA table_info(${GAME_SESSION_TABLE});`
      );
      const columnNames = new Set(columns.map((column) => column.name));
      if (!columnNames.has('session_id')) {
        await txn.execAsync(
          `ALTER TABLE ${GAME_SESSION_TABLE} ADD COLUMN session_id TEXT NOT NULL DEFAULT '';`
        );
      }
      if (!columnNames.has('revision')) {
        await txn.execAsync(
          `ALTER TABLE ${GAME_SESSION_TABLE} ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;`
        );
      }
      const existing = await txn.getFirstAsync<ExistingSessionIdentityRow>(
        `SELECT session_id, revision FROM ${GAME_SESSION_TABLE} WHERE id = ?;`,
        [SINGLETON_ID]
      );
      if (existing !== null) {
        const nextSessionId =
          typeof existing.session_id === 'string' && existing.session_id.trim().length > 0
            ? existing.session_id
            : createSessionId();
        const nextRevision =
          Number.isSafeInteger(existing.revision) && existing.revision >= 1 ? existing.revision : 1;
        await txn.runAsync(
          `UPDATE ${GAME_SESSION_TABLE} SET session_id = ?, revision = ? WHERE id = ?;`,
          [nextSessionId, nextRevision, SINGLETON_ID]
        );
      }
      await txn.execAsync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    });
    return;
  }
  throw new Error(`No migration path from database version ${currentVersion}.`);
}
