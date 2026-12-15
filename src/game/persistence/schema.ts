export const DATABASE_NAME = 'stackrise.db';
export const CURRENT_SCHEMA_VERSION = 2;

export const GAME_SESSION_TABLE = 'game_session';
export const PLAYER_STATS_TABLE = 'player_stats';
export const APP_SETTINGS_TABLE = 'app_settings';

/** Singleton row id for the one unfinished game and the one stats record. */
export const SINGLETON_ID = 1;

export const SCHEMA_V2_SQL = `
CREATE TABLE IF NOT EXISTS ${GAME_SESSION_TABLE} (
  id INTEGER PRIMARY KEY CHECK (id = ${SINGLETON_ID}),
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  snapshot_version INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  accounted_lines INTEGER NOT NULL DEFAULT 0,
  saved_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ${PLAYER_STATS_TABLE} (
  id INTEGER PRIMARY KEY CHECK (id = ${SINGLETON_ID}),
  high_score INTEGER NOT NULL DEFAULT 0,
  best_level INTEGER NOT NULL DEFAULT 0,
  lifetime_lines INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ${APP_SETTINGS_TABLE} (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO ${PLAYER_STATS_TABLE} (id) VALUES (${SINGLETON_ID});
`;
