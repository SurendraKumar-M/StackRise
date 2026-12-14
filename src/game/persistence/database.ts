import * as SQLite from 'expo-sqlite';

import { runMigrations } from './migrations';
import { DATABASE_NAME } from './schema';

export type SqlBindValue = string | number | null;
export type SqlBindParams = readonly SqlBindValue[] | Record<string, SqlBindValue>;

/**
 * The async database surface the repositories depend on. `expo-sqlite`'s
 * `SQLiteDatabase` satisfies this structurally; tests inject an adapter
 * backed by Node's built-in SQLite instead.
 */
export interface SqlDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(
    source: string,
    params?: SqlBindParams
  ): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(source: string, params?: SqlBindParams): Promise<T | null>;
  getAllAsync<T>(source: string, params?: SqlBindParams): Promise<T[]>;
  /**
   * Transaction on this connection. Per the expo-sqlite docs, any query
   * issued on the same connection while the transaction is active joins it,
   * including queries from unrelated callers — suitable only for the
   * serialized queue's own work, never for overlapping writers.
   */
  withTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void>;
  /**
   * Exclusive transaction on a separate connection (SDK 58
   * `withExclusiveTransactionAsync`): only statements issued through the
   * provided `txn` handle participate, so concurrent single-statement
   * writers on the main connection cannot interleave into (or roll back
   * with) this transaction. Connection-level PRAGMAs from the main handle
   * do not apply inside; all persistence transactions use this API.
   */
  withExclusiveTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void>;
}

let openingPromise: Promise<SqlDatabase> | null = null;

/**
 * Opens (once) and migrates the StackRise database. Concurrent callers share
 * the same in-flight promise. A failed open clears the cache so a later
 * caller can retry instead of being stuck with a rejected singleton.
 */
export function getStackRiseDatabase(): Promise<SqlDatabase> {
  if (openingPromise === null) {
    openingPromise = openDatabase().catch((error: unknown) => {
      openingPromise = null;
      throw error;
    });
  }
  return openingPromise;
}

async function openDatabase(): Promise<SqlDatabase> {
  const db = (await SQLite.openDatabaseAsync(DATABASE_NAME)) as unknown as SqlDatabase;
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await runMigrations(db);
  return db;
}
