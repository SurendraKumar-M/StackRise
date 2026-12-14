import type { SqlDatabase } from './database';
import { CURRENT_SCHEMA_VERSION, SCHEMA_V1_SQL } from './schema';

interface UserVersionRow {
  user_version: number;
}

/**
 * Applies schema migrations up to CURRENT_SCHEMA_VERSION using
 * `PRAGMA user_version`. Safe to call repeatedly: at the current version it
 * is a no-op, and every DDL statement is idempotent. A database newer than
 * this build understands is an error rather than a silent downgrade.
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
      await txn.execAsync(SCHEMA_V1_SQL);
      await txn.execAsync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    });
    return;
  }
  throw new Error(`No migration path from database version ${currentVersion}.`);
}
