import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SqlBindParams, SqlBindValue, SqlDatabase } from './database';

function isArrayParams(params: SqlBindParams | undefined): params is readonly SqlBindValue[] {
  return Array.isArray(params);
}

type PreparedStatement = ReturnType<DatabaseSync['prepare']>;

function runStatement(statement: PreparedStatement, params?: SqlBindParams) {
  if (isArrayParams(params)) {
    return statement.run(...params);
  }
  if (params !== undefined) {
    return statement.run(params);
  }
  return statement.run();
}

function getStatement(statement: PreparedStatement, params?: SqlBindParams) {
  if (isArrayParams(params)) {
    return statement.get(...params);
  }
  if (params !== undefined) {
    return statement.get(params);
  }
  return statement.get();
}

function allStatement(statement: PreparedStatement, params?: SqlBindParams) {
  if (isArrayParams(params)) {
    return statement.all(...params);
  }
  if (params !== undefined) {
    return statement.all(params);
  }
  return statement.all();
}

/**
 * Reads integers as BigInt so out-of-safe-range SQLite integers do not throw
 * on read (Node's default Number conversion raises RangeError above 2^53).
 * Values are converted back to Number — possibly imprecise — so repository
 * validation (e.g. Number.isSafeInteger checks) sees and rejects them,
 * mirroring the expo-sqlite JS boundary.
 */
function normalizeRow(row: unknown): unknown {
  if (row === null || typeof row !== 'object') {
    return row;
  }
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    normalized[key] = typeof value === 'bigint' ? Number(value) : value;
  }
  return normalized;
}

class NodeSqliteConnection implements SqlDatabase {
  constructor(private readonly db: DatabaseSync) {}

  async execAsync(source: string): Promise<void> {
    this.db.exec(source);
  }

  async runAsync(
    source: string,
    params?: SqlBindParams
  ): Promise<{ changes: number; lastInsertRowId: number }> {
    const statement = this.db.prepare(source);
    const result = runStatement(statement, params);
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  }

  async getFirstAsync<T>(source: string, params?: SqlBindParams): Promise<T | null> {
    const statement = this.db.prepare(source);
    statement.setReadBigInts(true);
    const row = getStatement(statement, params);
    return row === undefined ? null : (normalizeRow(row) as unknown as T);
  }

  async getAllAsync<T>(source: string, params?: SqlBindParams): Promise<T[]> {
    const statement = this.db.prepare(source);
    statement.setReadBigInts(true);
    const rows = allStatement(statement, params);
    return rows.map((row) => normalizeRow(row)) as unknown as T[];
  }

  async withTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void> {
    this.db.exec('BEGIN');
    try {
      await task(this);
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Preserve the original failure; a failed rollback adds no signal.
      }
      throw error;
    }
  }

  async withExclusiveTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void> {
    // On a single-connection adapter there is no second connection to
    // isolate with; NodeSqliteDatabase overrides this with a real second
    // connection. Direct use still transacts atomically.
    return this.withTransactionAsync(task);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Test-only adapter implementing the persistence SqlDatabase surface on top
 * of Node's built-in SQLite, backed by a temporary on-disk database with a
 * main connection plus a fresh connection per exclusive transaction,
 * mirroring expo-sqlite semantics (overlapping exclusive transactions
 * contend on the write lock instead of nesting on a shared connection).
 * Lets repository, migration, transaction, and isolation tests execute
 * real SQL under `tsx --test` without the native expo-sqlite module. Never
 * imported by application code.
 */
export class NodeSqliteDatabase implements SqlDatabase {
  private readonly directory: string;
  private readonly filename: string;
  private readonly ownsDirectory: boolean;
  private readonly mainConnection: NodeSqliteConnection;

  constructor(existingDirectory?: string) {
    this.ownsDirectory = existingDirectory === undefined;
    this.directory =
      existingDirectory ?? mkdtempSync(join(tmpdir(), 'stackrise-persistence-test-'));
    this.filename = join(this.directory, 'test.db');
    const mainDb = new DatabaseSync(this.filename);
    mainDb.exec('PRAGMA journal_mode = WAL;');
    this.mainConnection = new NodeSqliteConnection(mainDb);
  }

  getDirectory(): string {
    return this.directory;
  }

  execAsync(source: string): Promise<void> {
    return this.mainConnection.execAsync(source);
  }

  runAsync(
    source: string,
    params?: SqlBindParams
  ): Promise<{ changes: number; lastInsertRowId: number }> {
    return this.mainConnection.runAsync(source, params);
  }

  getFirstAsync<T>(source: string, params?: SqlBindParams): Promise<T | null> {
    return this.mainConnection.getFirstAsync<T>(source, params);
  }

  getAllAsync<T>(source: string, params?: SqlBindParams): Promise<T[]> {
    return this.mainConnection.getAllAsync<T>(source, params);
  }

  withTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void> {
    return this.mainConnection.withTransactionAsync(task);
  }

  async withExclusiveTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void> {
    // Per-transaction connection, mirroring expo-sqlite: each exclusive
    // transaction runs on its own new connection with BEGIN IMMEDIATE, so
    // overlapping exclusive transactions contend on the SQLite write lock
    // (the later BEGIN fails busy) instead of corrupting a shared
    // connection with nested BEGINs. The connection is closed afterwards.
    const exclusive = new NodeSqliteConnection(new DatabaseSync(this.filename));
    try {
      await exclusive.execAsync('BEGIN IMMEDIATE');
      await task(exclusive);
      await exclusive.execAsync('COMMIT');
    } catch (error) {
      try {
        await exclusive.execAsync('ROLLBACK');
      } catch {
        // Preserve the original failure.
      }
      throw error;
    } finally {
      exclusive.close();
    }
  }

  close(): void {
    this.mainConnection.close();
    if (this.ownsDirectory) {
      rmSync(this.directory, { recursive: true, force: true });
    }
  }
}
