import type { SqlDatabase } from './database';
import { GAME_SESSION_TABLE, SINGLETON_ID } from './schema';

export interface GameSessionRecord {
  readonly snapshotVersion: number;
  readonly snapshotJson: string;
  readonly accountedLines: number;
  readonly savedAt: number;
}

interface GameSessionRow {
  snapshot_version: number;
  snapshot_json: string;
  accounted_lines: number;
  saved_at: number;
}

export async function loadGameSession(db: SqlDatabase): Promise<GameSessionRecord | null> {
  const row = await db.getFirstAsync<GameSessionRow>(
    `SELECT snapshot_version, snapshot_json, accounted_lines, saved_at
     FROM ${GAME_SESSION_TABLE} WHERE id = ?;`,
    [SINGLETON_ID]
  );
  if (row === null) {
    return null;
  }
  return {
    snapshotVersion: row.snapshot_version,
    snapshotJson: row.snapshot_json,
    accountedLines: row.accounted_lines,
    savedAt: row.saved_at,
  };
}

export async function saveGameSession(db: SqlDatabase, record: GameSessionRecord): Promise<void> {
  await db.runAsync(
    `INSERT INTO ${GAME_SESSION_TABLE}
       (id, snapshot_version, snapshot_json, accounted_lines, saved_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       snapshot_version = excluded.snapshot_version,
       snapshot_json = excluded.snapshot_json,
       accounted_lines = excluded.accounted_lines,
       saved_at = excluded.saved_at;`,
    [
      SINGLETON_ID,
      record.snapshotVersion,
      record.snapshotJson,
      record.accountedLines,
      record.savedAt,
    ]
  );
}

export async function clearGameSession(db: SqlDatabase): Promise<void> {
  await db.runAsync(`DELETE FROM ${GAME_SESSION_TABLE} WHERE id = ?;`, [SINGLETON_ID]);
}
