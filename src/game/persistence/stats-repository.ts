import type { SqlDatabase } from './database';
import { PLAYER_STATS_TABLE, SINGLETON_ID } from './schema';

export interface PlayerStats {
  readonly highScore: number;
  readonly bestLevel: number;
  readonly lifetimeLines: number;
  readonly gamesPlayed: number;
  readonly updatedAt: number;
}

export const DEFAULT_PLAYER_STATS: PlayerStats = {
  highScore: 0,
  bestLevel: 0,
  lifetimeLines: 0,
  gamesPlayed: 0,
  updatedAt: 0,
};

interface PlayerStatsRow {
  high_score: number;
  best_level: number;
  lifetime_lines: number;
  games_played: number;
  updated_at: number;
}

export async function loadPlayerStats(db: SqlDatabase): Promise<PlayerStats> {
  const row = await db.getFirstAsync<PlayerStatsRow>(
    `SELECT high_score, best_level, lifetime_lines, games_played, updated_at
     FROM ${PLAYER_STATS_TABLE} WHERE id = ?;`,
    [SINGLETON_ID]
  );
  if (row === null) {
    return DEFAULT_PLAYER_STATS;
  }
  return {
    highScore: row.high_score,
    bestLevel: row.best_level,
    lifetimeLines: row.lifetime_lines,
    gamesPlayed: row.games_played,
    updatedAt: row.updated_at,
  };
}

export async function savePlayerStats(db: SqlDatabase, stats: PlayerStats): Promise<void> {
  await db.runAsync(
    `INSERT INTO ${PLAYER_STATS_TABLE}
       (id, high_score, best_level, lifetime_lines, games_played, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       high_score = excluded.high_score,
       best_level = excluded.best_level,
       lifetime_lines = excluded.lifetime_lines,
       games_played = excluded.games_played,
       updated_at = excluded.updated_at;`,
    [
      SINGLETON_ID,
      stats.highScore,
      stats.bestLevel,
      stats.lifetimeLines,
      stats.gamesPlayed,
      stats.updatedAt,
    ]
  );
}

export interface ProgressCredit {
  readonly score: number;
  readonly level: number;
  /** Lines cleared since the last accounting; the caller computes the delta. */
  readonly linesDelta: number;
  readonly now: number;
  /** How many genuinely new games to add to games_played (default 0). */
  readonly gamesToCount?: number;
}

/**
 * Folds one session's progress into the lifetime stats: high score and best
 * level only ever rise, lifetime lines grow by the caller's delta. Callers
 * running this alongside session writes must wrap both in one transaction.
 */
export async function creditProgress(
  db: SqlDatabase,
  credit: ProgressCredit
): Promise<PlayerStats> {
  const current = await loadPlayerStats(db);
  const next: PlayerStats = {
    highScore: Math.max(current.highScore, credit.score),
    bestLevel: Math.max(current.bestLevel, credit.level),
    lifetimeLines: current.lifetimeLines + Math.max(0, credit.linesDelta),
    gamesPlayed: current.gamesPlayed + Math.max(0, credit.gamesToCount ?? 0),
    updatedAt: credit.now,
  };
  await savePlayerStats(db, next);
  return next;
}
