import type { SqlDatabase } from './database';
import { APP_SETTINGS_TABLE } from './schema';

interface SettingRow {
  value_json: string;
}

/**
 * Generic JSON settings storage. No settings UI exists yet (sound/haptics are
 * future phases); this only provides the durable key-value foundation.
 */
export async function getSetting<T>(db: SqlDatabase, key: string): Promise<T | null> {
  const row = await db.getFirstAsync<SettingRow>(
    `SELECT value_json FROM ${APP_SETTINGS_TABLE} WHERE key = ?;`,
    [key]
  );
  if (row === null) {
    return null;
  }
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

export async function setSetting(
  db: SqlDatabase,
  key: string,
  value: unknown,
  now: number
): Promise<void> {
  await db.runAsync(
    `INSERT INTO ${APP_SETTINGS_TABLE} (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at;`,
    [key, JSON.stringify(value), now]
  );
}
