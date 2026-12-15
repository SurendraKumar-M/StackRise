import { test } from 'node:test';
import assert from 'node:assert/strict';

import { GameState, createGame, hardDrop } from '@/game/engine';
import { AutosaveQueue } from './autosave-queue';
import type { SqlDatabase } from './database';
import { SNAPSHOT_VERSION, serializeGameSnapshot } from './game-snapshot';
import { clearGameSession, loadGameSession, saveGameSession } from './game-repository';
import { LazyStoreLoader } from './lazy-store';
import { runMigrations } from './migrations';
import { NodeSqliteDatabase } from './node-sqlite-adapter';
import { CURRENT_SCHEMA_VERSION } from './schema';
import { GameSessionStore } from './session-store';
import { getSetting, setSetting } from './settings-repository';
import { loadPlayerStats } from './stats-repository';

async function migratedDb(): Promise<NodeSqliteDatabase> {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);
  return db;
}

function stateWith(score: number, totalLines: number): GameState {
  let state = createGame(99);
  // Deterministic score/lines overrides keep these tests focused on the
  // persistence accounting rather than engine play.
  state = { ...state, score, totalLines, level: 1 + Math.floor(totalLines / 10) };
  return state;
}

test('migration from an empty database creates the schema and is idempotent', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  assert.equal(versionRow?.user_version, CURRENT_SCHEMA_VERSION);

  const stats = await loadPlayerStats(db);
  assert.deepEqual(stats, {
    highScore: 0,
    bestLevel: 0,
    lifetimeLines: 0,
    gamesPlayed: 0,
    updatedAt: 0,
  });

  // Second run is a no-op and preserves existing rows.
  await saveGameSession(db, {
    sessionId: 'sess-migration-check',
    revision: 1,
    snapshotVersion: 1,
    snapshotJson: '{}',
    accountedLines: 3,
    savedAt: 42,
  });
  await runMigrations(db);
  const session = await loadGameSession(db);
  assert.equal(session?.accountedLines, 3);
  assert.equal(session?.sessionId, 'sess-migration-check');
  assert.equal(session?.revision, 1);
  db.close();
});

test('migration from v1 database preserves saved session and stats while adding session_id and revision', async () => {
  const db = new NodeSqliteDatabase();
  // Create a v1 database layout directly.
  await db.execAsync(`
    CREATE TABLE game_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      snapshot_version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      accounted_lines INTEGER NOT NULL DEFAULT 0,
      saved_at INTEGER NOT NULL
    );
    CREATE TABLE player_stats (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      high_score INTEGER NOT NULL DEFAULT 0,
      best_level INTEGER NOT NULL DEFAULT 0,
      lifetime_lines INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO player_stats (id, high_score, best_level, lifetime_lines, games_played, updated_at)
    VALUES (1, 450, 3, 25, 4, 1000);
  `);
  const savedV1 = stateWith(200, 5);
  await db.runAsync(
    `INSERT INTO game_session (id, snapshot_version, snapshot_json, accounted_lines, saved_at)
     VALUES (1, 1, ?, 5, 1000);`,
    [serializeGameSnapshot(savedV1, 1000)]
  );
  await db.execAsync('PRAGMA user_version = 1;');

  await runMigrations(db);
  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  assert.equal(versionRow?.user_version, CURRENT_SCHEMA_VERSION);

  const migratedRow = await loadGameSession(db);
  assert.ok(migratedRow);
  assert.ok(migratedRow.sessionId.length > 0);
  assert.equal(migratedRow.revision, 1);
  assert.equal(migratedRow.accountedLines, 5);

  const store = new GameSessionStore(db, () => 2000);
  const loaded = await store.loadInitial();
  assert.equal(loaded.recovery, 'none');
  assert.deepEqual(loaded.snapshot?.gameState, savedV1);
  assert.equal(loaded.revision, 1);
  assert.equal(loaded.stats.highScore, 450);
  assert.equal(loaded.stats.bestLevel, 3);
  assert.equal(loaded.stats.lifetimeLines, 25);
  assert.equal(loaded.stats.gamesPlayed, 4);

  // Subsequent save advances revision to 2, rejects stale revision 1.
  await store.saveSnapshot(stateWith(260, 7));
  const afterSave = await loadGameSession(db);
  assert.equal(afterSave?.revision, 2);
  await assert.rejects(
    store.saveSnapshot(stateWith(210, 7), { sessionId: migratedRow.sessionId, revision: 1 })
  );
  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 27);
  db.close();
});

test('repository save/load replaces the singleton session and clear preserves stats', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 1000);
  await store.startNewGame(stateWith(50, 0), null);

  await store.scheduleSave(stateWith(80, 3));
  await store.flush();

  const loaded = await store.loadInitial();
  assert.equal(loaded.snapshot?.gameState.score, 80);
  assert.equal(loaded.snapshot?.gameState.totalLines, 3);
  assert.equal(loaded.stats.gamesPlayed, 1);
  assert.equal(loaded.stats.highScore, 80);
  assert.equal(loaded.stats.lifetimeLines, 3);

  await clearGameSession(db);
  assert.equal(await loadGameSession(db), null);
  const statsAfterClear = await loadPlayerStats(db);
  assert.equal(statsAfterClear.gamesPlayed, 1);
  assert.equal(statsAfterClear.highScore, 80);
  assert.equal(statsAfterClear.lifetimeLines, 3);
  db.close();
});

test('settings round trip stores JSON values', async () => {
  const db = await migratedDb();
  assert.equal(await getSetting(db, 'missing'), null);
  await setSetting(db, 'example-flag', { enabled: true, level: 2 }, 123);
  assert.deepEqual(await getSetting(db, 'example-flag'), { enabled: true, level: 2 });
  await setSetting(db, 'example-flag', false, 124);
  assert.equal(await getSetting(db, 'example-flag'), false);
  db.close();
});

test('statistics: games counted once, lines never double-counted, maxes never decrease', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 2000);

  await store.startNewGame(stateWith(0, 0), null);
  let stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 1);

  // Repeated saves of the same progress credit lines only once.
  await store.scheduleSave(stateWith(100, 4));
  await store.flush();
  await store.scheduleSave(stateWith(100, 4));
  await store.flush();
  await store.scheduleSave(stateWith(60, 5));
  await store.flush();

  stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 5);
  assert.equal(stats.highScore, 100);
  assert.equal(stats.bestLevel, 1);

  // Resume-style saves after reload do not recount the session.
  const reloaded = new GameSessionStore(db, () => 2001);
  const loaded = await reloaded.loadInitial();
  assert.equal(loaded.accountedLines, 5);
  await reloaded.scheduleSave(stateWith(70, 7));
  await reloaded.flush();
  stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 7);
  assert.equal(stats.highScore, 100);
  db.close();
});

test('statistics: restart credits the replaced session, game over finalizes atomically', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 3000);

  const firstGame = stateWith(200, 0);
  await store.startNewGame(firstGame, null);
  await store.scheduleSave(stateWith(250, 9));
  await store.flush();

  // Restart replaces the session: prior progress credited, games +1.
  await store.startNewGame(stateWith(0, 0), stateWith(250, 9));
  let stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.lifetimeLines, 9);
  assert.equal(stats.highScore, 250);

  // Game over finalizes remaining progress and removes the session.
  await store.scheduleSave(stateWith(300, 12));
  await store.flush();
  const gameoverState: GameState = { ...stateWith(300, 13), status: 'gameover', activePiece: null };
  await store.finalizeGameOver(gameoverState);

  assert.equal(await loadGameSession(db), null);
  const reloaded = await new GameSessionStore(db, () => 3001).loadInitial();
  assert.equal(reloaded.snapshot, null);
  assert.equal(reloaded.stats.gamesPlayed, 2);
  // 9 lines from the first game plus 13 from the second game.
  assert.equal(reloaded.stats.lifetimeLines, 22);
  assert.equal(reloaded.stats.highScore, 300);
  db.close();
});

test('corrupt and unsupported snapshots are quarantined without losing statistics', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 4000);
  await store.startNewGame(stateWith(90, 2), null);

  await saveGameSession(db, {
    sessionId: 'sess-corrupt',
    revision: 1,
    snapshotVersion: 1,
    snapshotJson: '{broken json',
    accountedLines: 2,
    savedAt: 4000,
  });
  const corrupt = await new GameSessionStore(db, () => 4001).loadInitial();
  assert.equal(corrupt.snapshot, null);
  assert.equal(corrupt.recovery, 'corrupt-snapshot');
  assert.equal(corrupt.stats.highScore, 90);
  assert.equal(await loadGameSession(db), null);

  await saveGameSession(db, {
    sessionId: 'sess-unsupported',
    revision: 1,
    snapshotVersion: 99,
    snapshotJson: JSON.stringify({
      snapshotVersion: 99,
      savedAt: 4002,
      gameState: stateWith(10, 1),
    }),
    accountedLines: 1,
    savedAt: 4002,
  });
  const unsupported = await new GameSessionStore(db, () => 4003).loadInitial();
  assert.equal(unsupported.snapshot, null);
  assert.equal(unsupported.recovery, 'unsupported-snapshot');
  assert.equal(await loadGameSession(db), null);
  db.close();
});

test('transaction rollback: a failing save leaves stats, session, and accounting untouched', async () => {
  const inner = await migratedDb();
  let failSessionWrites = false;
  const flakyDb = interceptingDb(inner, (sql) => failSessionWrites && sql.includes('game_session'));

  const store = new GameSessionStore(flakyDb, () => 5000);
  await store.startNewGame(stateWith(10, 0), null);
  await store.flush();

  failSessionWrites = true;
  // Drive one failing save through the queue and surface its error.
  const errors: unknown[] = [];
  store.onSaveError = (error) => errors.push(error);
  store.scheduleSave(stateWith(500, 8));
  await store.flush();
  assert.equal(errors.length, 1);

  // Nothing was credited or overwritten by the failed transaction.
  const stats = await loadPlayerStats(inner);
  assert.equal(stats.highScore, 10);
  assert.equal(stats.lifetimeLines, 0);
  assert.equal(store.getAccountedLines(), 0);
  const persisted = await loadGameSession(inner);
  assert.ok(persisted);
  assert.equal(JSON.parse(persisted.snapshotJson).gameState.score, 10);

  // Retry with the identical progress credits the delta exactly once.
  failSessionWrites = false;
  store.scheduleSave(stateWith(500, 8));
  await store.flush();
  const recovered = await loadPlayerStats(inner);
  assert.equal(recovered.highScore, 500);
  assert.equal(recovered.lifetimeLines, 8);
  assert.equal(store.getAccountedLines(), 8);
  inner.close();
});

test('transaction rollback: explicit transaction discards partial writes', async () => {
  const db = await migratedDb();
  await assert.rejects(
    db.withTransactionAsync(async () => {
      await saveGameSession(db, {
        sessionId: 'sess-rollback',
        revision: 1,
        snapshotVersion: 1,
        snapshotJson: serializeGameSnapshot(stateWith(1, 0), 6000),
        accountedLines: 0,
        savedAt: 6000,
      });
      throw new Error('abort');
    })
  );
  assert.equal(await loadGameSession(db), null);
  db.close();
});

test('autosave queue serializes work, coalesces stale saves, and survives failures', async () => {
  const queue = new AutosaveQueue();
  const executed: string[] = [];
  const gate = deferred();

  queue.scheduleSave(async () => {
    executed.push('first:start');
    await gate.promise;
    executed.push('first:end');
  });

  // Let the first save actually start, then schedule two more while it is
  // in flight. The middle (stale) save must be skipped; the newest must run
  // after the first completes.
  await tick();
  queue.scheduleSave(async () => {
    executed.push('second');
  });
  queue.scheduleSave(async () => {
    executed.push('third');
  });
  gate.resolve();
  await queue.flush();
  assert.deepEqual(executed, ['first:start', 'first:end', 'third']);

  const errors: unknown[] = [];
  queue.onError = (error) => errors.push(error);
  queue.scheduleSave(async () => {
    throw new Error('save failed');
  });
  await queue.flush();
  assert.equal(errors.length, 1);
  queue.scheduleSave(async () => {
    executed.push('after-failure');
  });
  await queue.flush();
  assert.ok(executed.includes('after-failure'));

  const exclusiveOrder: number[] = [];
  await Promise.all([
    queue.runExclusive(async () => {
      await tick();
      exclusiveOrder.push(1);
    }),
    queue.runExclusive(async () => {
      exclusiveOrder.push(2);
    }),
  ]);
  assert.deepEqual(exclusiveOrder, [1, 2]);
});

test('restored snapshot continues deterministically after reload through the store', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 7000);

  let state = createGame(1234);
  state = hardDrop(state).state;
  state = hardDrop(state).state;
  await store.startNewGame(state, null);
  await store.scheduleSave(state);
  await store.flush();

  const reloaded = await new GameSessionStore(db, () => 7001).loadInitial();
  assert.equal(reloaded.recovery, 'none');
  assert.ok(reloaded.snapshot);
  assert.deepEqual(reloaded.snapshot.gameState, state);

  // Identical continuation on both copies must stay identical, including
  // the next spawned piece types from the restored bag/RNG.
  let original: GameState = state;
  let restored: GameState = reloaded.snapshot.gameState;
  const originalTypes: string[] = [];
  const restoredTypes: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    original = hardDrop(original).state;
    restored = hardDrop(restored).state;
    originalTypes.push(original.activePiece?.type ?? 'none');
    restoredTypes.push(restored.activePiece?.type ?? 'none');
  }
  assert.deepEqual(restoredTypes, originalTypes);
  assert.deepEqual(restored, original);
  db.close();
});

test('persisted accounting metadata is validated against the snapshot', async () => {
  const cases: {
    name: string;
    sessionId?: string;
    revision?: number;
    snapshotVersion: number;
    accountedLines: number;
  }[] = [
    { name: 'row version mismatch', snapshotVersion: 99, accountedLines: 1 },
    { name: 'negative accounted lines', snapshotVersion: 1, accountedLines: -1 },
    { name: 'fractional accounted lines', snapshotVersion: 1, accountedLines: 1.5 },
    { name: 'unsafe accounted lines', snapshotVersion: 1, accountedLines: 2 ** 53 },
    { name: 'accounted lines exceed total lines', snapshotVersion: 1, accountedLines: 3 },
    { name: 'empty session_id', sessionId: '', snapshotVersion: 1, accountedLines: 1 },
    { name: 'zero revision', revision: 0, snapshotVersion: 1, accountedLines: 1 },
    { name: 'unsafe revision', revision: 2 ** 53, snapshotVersion: 1, accountedLines: 1 },
  ];

  for (const testCase of cases) {
    const db = await migratedDb();
    const store = new GameSessionStore(db, () => 8000);
    await store.startNewGame(stateWith(120, 0), null);
    await store.scheduleSave(stateWith(120, 2));
    await store.flush();

    await saveGameSession(db, {
      sessionId: testCase.sessionId ?? store.getActiveSessionId() ?? 'sess-meta',
      revision: testCase.revision ?? 2,
      snapshotVersion: testCase.snapshotVersion,
      snapshotJson: serializeGameSnapshot(stateWith(120, 2), 8000),
      accountedLines: testCase.accountedLines,
      savedAt: 8000,
    });

    const loaded = await new GameSessionStore(db, () => 8001).loadInitial();
    assert.equal(loaded.snapshot, null, testCase.name);
    assert.equal(loaded.recovery, 'corrupt-snapshot', testCase.name);
    // Statistics are preserved; only the inconsistent session is quarantined.
    assert.equal(loaded.stats.highScore, 120, testCase.name);
    assert.equal(loaded.stats.lifetimeLines, 2, testCase.name);
    assert.equal(await loadGameSession(db), null, testCase.name);
    db.close();
  }
});

test('injected start failure rolls back and retry counts the game exactly once', async () => {
  const inner = await migratedDb();
  let failStatsWrites = false;
  const flakyDb = interceptingDb(inner, (sql) => failStatsWrites && sql.includes('player_stats'));
  const store = new GameSessionStore(flakyDb, () => 9000);

  await store.startNewGame(stateWith(10, 0), null);
  await store.scheduleSave(stateWith(40, 2));
  await store.flush();

  failStatsWrites = true;
  await assert.rejects(store.startNewGame(stateWith(0, 0), stateWith(40, 2)));
  // The failed start changed nothing: previous session and stats intact.
  let stats = await loadPlayerStats(inner);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 2);
  const persisted = await loadGameSession(inner);
  assert.ok(persisted);
  assert.equal(JSON.parse(persisted.snapshotJson).gameState.score, 40);

  failStatsWrites = false;
  await store.startNewGame(stateWith(0, 0), stateWith(40, 2));
  stats = await loadPlayerStats(inner);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.lifetimeLines, 2);
  inner.close();
});

test('injected finalize failure keeps the session and retry credits exactly once', async () => {
  const inner = await migratedDb();
  let failSessionWrites = false;
  const flakyDb = interceptingDb(inner, (sql) => failSessionWrites && sql.includes('game_session'));
  const store = new GameSessionStore(flakyDb, () => 10000);

  await store.startNewGame(stateWith(0, 0), null);
  await store.scheduleSave(stateWith(70, 3));
  await store.flush();

  const gameoverState: GameState = { ...stateWith(70, 4), status: 'gameover', activePiece: null };
  failSessionWrites = true;
  await assert.rejects(store.finalizeGameOver(gameoverState));
  // Rollback: session still present, final credits not yet applied.
  assert.ok(await loadGameSession(inner));
  let stats = await loadPlayerStats(inner);
  assert.equal(stats.lifetimeLines, 3);
  assert.equal(store.getAccountedLines(), 3);

  failSessionWrites = false;
  await store.finalizeGameOver(gameoverState);
  assert.equal(await loadGameSession(inner), null);
  stats = await loadPlayerStats(inner);
  assert.equal(stats.lifetimeLines, 4);
  assert.equal(stats.highScore, 70);
  inner.close();
});

test('background-ordered save: scheduled paused snapshot lands before flush completes', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 11000);
  await store.startNewGame(stateWith(30, 1), null);

  const pausedState: GameState = { ...stateWith(45, 2), status: 'paused' };
  store.scheduleSave(pausedState);
  await store.flush();

  const loaded = await new GameSessionStore(db, () => 11001).loadInitial();
  assert.equal(loaded.recovery, 'none');
  assert.deepEqual(loaded.snapshot?.gameState, pausedState);
  db.close();
});

test('background-ordered save failure: flush resolves, accounting untouched, retry persists', async () => {
  const inner = await migratedDb();
  let failSessionWrites = false;
  const flakyDb = interceptingDb(inner, (sql) => failSessionWrites && sql.includes('game_session'));
  const store = new GameSessionStore(flakyDb, () => 12000);
  await store.startNewGame(stateWith(30, 1), null);

  const errors: unknown[] = [];
  store.onSaveError = (error) => errors.push(error);
  const pausedState: GameState = { ...stateWith(45, 2), status: 'paused' };
  failSessionWrites = true;
  store.scheduleSave(pausedState);
  await store.flush();
  assert.equal(errors.length, 1);
  // Accounting starts at 0 for the new game and only advances on commit.
  assert.equal(store.getAccountedLines(), 0);
  const persistedBefore = await loadGameSession(inner);
  assert.ok(persistedBefore);
  assert.equal(JSON.parse(persistedBefore.snapshotJson).gameState.score, 30);

  failSessionWrites = false;
  store.scheduleSave(pausedState);
  await store.flush();
  const loaded = await new GameSessionStore(inner, () => 12001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, pausedState);
  inner.close();
});

test('concurrent saves through the queue never double-count lines', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 13000);
  await store.startNewGame(stateWith(0, 0), null);

  store.scheduleSave(stateWith(10, 3));
  store.scheduleSave(stateWith(20, 5));
  store.scheduleSave(stateWith(20, 5));
  await store.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 5);
  assert.equal(store.getAccountedLines(), 5);
  db.close();
});

test('lazy store loader retries after failure and dedupes concurrent attempts', async () => {
  const db = await migratedDb();
  let openAttempts = 0;
  const gate = deferred();
  const loader = new LazyStoreLoader(async () => {
    openAttempts += 1;
    if (openAttempts === 1) {
      await gate.promise;
      throw new Error('injected open failure');
    }
    return new GameSessionStore(db, () => 14000);
  });

  const first = loader.ensure();
  const second = loader.ensure();
  assert.strictEqual(first, second);
  gate.resolve();
  assert.equal(await first, null);
  assert.equal(loader.current, null);

  const retried = await loader.ensure();
  assert.ok(retried);
  assert.equal(openAttempts, 2);
  assert.strictEqual(await loader.ensure(), retried);
  assert.equal(openAttempts, 2);
  db.close();
});

test('exclusive transaction isolation: main-connection writes cannot join or survive rollback', async () => {
  const db = await migratedDb();
  const gate = deferred();

  const txPromise = db.withExclusiveTransactionAsync(async (txn) => {
    await saveGameSession(txn, {
      sessionId: 'sess-iso',
      revision: 1,
      snapshotVersion: 1,
      snapshotJson: serializeGameSnapshot(stateWith(1, 0), 15000),
      accountedLines: 0,
      savedAt: 15000,
    });
    await gate.promise;
    throw new Error('abort exclusive tx');
  });

  await tick();
  // A settings write on the main connection while the exclusive tx holds
  // the write lock must not sneak into the transaction.
  await assert.rejects(setSetting(db, 'isolation-check', true, 15000));
  gate.resolve();
  await assert.rejects(txPromise);

  // Rollback discarded the session write; the blocked settings write never landed.
  assert.equal(await loadGameSession(db), null);
  assert.equal(await getSetting(db, 'isolation-check'), null);

  // After the tx ends, the same write succeeds on its own.
  await setSetting(db, 'isolation-check', true, 15001);
  assert.equal(await getSetting(db, 'isolation-check'), true);
  db.close();
});

test('deferred start write: gameplay accepted during the flight is persisted latest', async () => {
  const inner = await migratedDb();
  const gate = deferred();
  const { db: gatedDb, entered } = gatingSessionWritesDb(inner, gate);
  const store = new GameSessionStore(gatedDb, () => 16000);

  const startPromise = store.startNewGame(stateWith(0, 0), null);
  await entered; // start transaction is in flight, held at the session insert

  const latestAccepted = stateWith(30, 2);
  store.scheduleSave(latestAccepted);
  gate.resolve();
  await startPromise;
  await store.flush();

  const loaded = await new GameSessionStore(inner, () => 16001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, latestAccepted);
  assert.equal(loaded.stats.gamesPlayed, 1);
  assert.equal(loaded.stats.lifetimeLines, 2);
  assert.equal(loaded.stats.highScore, 30);
  inner.close();
});

test('restart during an in-flight start: queued starts settle on the newest session exactly once each', async () => {
  const inner = await migratedDb();
  const gate = deferred();
  const { db: gatedDb, entered } = gatingSessionWritesDb(inner, gate);
  const store = new GameSessionStore(gatedDb, () => 17000);

  const firstStart = store.startNewGame(stateWith(0, 0), null);
  await entered;

  const restartedGame = stateWith(5, 1);
  const secondStart = store.startNewGame(restartedGame, stateWith(15, 1));
  gate.resolve();
  await Promise.all([firstStart, secondStart]);
  await store.flush();

  const loaded = await new GameSessionStore(inner, () => 17001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, restartedGame);
  assert.equal(loaded.stats.gamesPlayed, 2);
  assert.equal(loaded.stats.lifetimeLines, 1);
  assert.equal(loaded.stats.highScore, 15);
  inner.close();
});

test('initialization failure then recovery: start accounting resolves before finalize', async () => {
  const inner = await migratedDb();
  let openAttempts = 0;
  const loader = new LazyStoreLoader(async () => {
    openAttempts += 1;
    if (openAttempts === 1) {
      throw new Error('injected open failure');
    }
    return new GameSessionStore(inner, () => 18000);
  });

  assert.equal(await loader.ensure(), null);
  const store = await loader.ensure();
  assert.ok(store);
  const loaded = await store.loadInitial();
  assert.equal(loaded.snapshot, null);

  const gameoverState: GameState = { ...stateWith(88, 3), status: 'gameover', activePiece: null };
  await store.startNewGame(gameoverState, null);
  await store.finalizeGameOver(gameoverState);

  const stats = await loadPlayerStats(inner);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 3);
  assert.equal(stats.highScore, 88);
  assert.equal(await loadGameSession(inner), null);
  inner.close();
});

test('overlapping exclusive transactions: the second fails busy instead of nesting or interleaving', async () => {
  const db = await migratedDb();
  const gate = deferred();
  const record = {
    sessionId: 'sess-overlap',
    revision: 1,
    snapshotVersion: 1,
    snapshotJson: serializeGameSnapshot(stateWith(1, 0), 19000),
    accountedLines: 0,
    savedAt: 19000,
  };

  const first = db.withExclusiveTransactionAsync(async (txn) => {
    await saveGameSession(txn, record);
    await gate.promise;
  });
  await tick();
  await assert.rejects(
    db.withExclusiveTransactionAsync(async (txn) => {
      await saveGameSession(txn, {
        ...record,
        snapshotJson: serializeGameSnapshot(stateWith(2, 0), 19001),
      });
    })
  );
  gate.resolve();
  await first;

  const persisted = await loadGameSession(db);
  assert.ok(persisted);
  assert.equal(JSON.parse(persisted.snapshotJson).gameState.score, 1);
  db.close();
});

test('two session stores sharing one database stay exact when reloads synchronize accounting', async () => {
  const db = await migratedDb();
  const storeA = new GameSessionStore(db, () => 20000);
  await storeA.startNewGame(stateWith(0, 0), null);

  const storeB = new GameSessionStore(db, () => 20001);
  const loadedByB = await storeB.loadInitial();
  assert.equal(loadedByB.accountedLines, 0);
  storeB.scheduleSave(stateWith(50, 3));
  await storeB.flush();

  const storeA2 = new GameSessionStore(db, () => 20002);
  const loadedByA2 = await storeA2.loadInitial();
  assert.equal(loadedByA2.accountedLines, 3);
  storeA2.scheduleSave(stateWith(60, 5));
  await storeA2.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 5);
  assert.equal(stats.highScore, 60);
  db.close();
});

test('init failure recovery: superseded gameover is credited once when accounting resolves', async () => {
  const inner = await migratedDb();
  let openAttempts = 0;
  const loader = new LazyStoreLoader(async () => {
    openAttempts += 1;
    if (openAttempts === 1) {
      throw new Error('injected open failure');
    }
    return new GameSessionStore(inner, () => 21000);
  });
  assert.equal(await loader.ensure(), null);

  // The user plays and tops out while storage is unavailable, then restarts;
  // hook-side, both starts are owed and the game-over engine is captured as
  // the superseded previous game.
  const gameoverEngine: GameState = { ...stateWith(88, 3), status: 'gameover', activePiece: null };
  const restartedEngine = stateWith(0, 0);

  const store = await loader.ensure();
  assert.ok(store);
  await store.loadInitial();
  await store.startNewGame(restartedEngine, gameoverEngine, 2);

  const stats = await loadPlayerStats(inner);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.lifetimeLines, 3);
  assert.equal(stats.highScore, 88);
  const loaded = await new GameSessionStore(inner, () => 21001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, restartedEngine);
  inner.close();
});

test('restart during a delayed initial start: earlier completion cannot clobber the newer session', async () => {
  const inner = await migratedDb();
  const gate = deferred();
  const { db: gatedDb, entered } = gatingSessionWritesDb(inner, gate);
  const store = new GameSessionStore(gatedDb, () => 22000);

  const firstStart = store.startNewGame(stateWith(0, 0), null, 1);
  await entered;

  // Gameplay happens during the flight, then a restart supersedes it; the
  // restart captures the in-flight game's latest engine as "previous".
  const supersededEngine = stateWith(50, 2);
  const restartedEngine = stateWith(5, 0);
  const secondStart = store.startNewGame(restartedEngine, supersededEngine, 1);
  gate.resolve();
  await Promise.all([firstStart, secondStart]);
  await store.flush();

  const loaded = await new GameSessionStore(inner, () => 22001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, restartedEngine);
  assert.equal(loaded.stats.gamesPlayed, 2);
  assert.equal(loaded.stats.lifetimeLines, 2);
  assert.equal(loaded.stats.highScore, 50);
  inner.close();
});

test('multiple restarts while writes are pending count every game exactly once', async () => {
  const inner = await migratedDb();
  const gate = deferred();
  const { db: gatedDb, entered } = gatingSessionWritesDb(inner, gate);
  const store = new GameSessionStore(gatedDb, () => 23000);

  const game1 = stateWith(10, 1);
  const game2 = stateWith(20, 2);
  const game3 = stateWith(0, 0);
  const start1 = store.startNewGame(game1, null, 1);
  await entered;
  const start2 = store.startNewGame(game2, game1, 1);
  const start3 = store.startNewGame(game3, game2, 1);
  gate.resolve();
  await Promise.all([start1, start2, start3]);
  await store.flush();

  const stats = await loadPlayerStats(inner);
  assert.equal(stats.gamesPlayed, 3);
  // Game 1's line credits via game 2's previous-credit (delta vs row 0);
  // game 2's 2 lines credit via game 3's previous-credit against the row
  // accounting the start chain maintains (0 after each start reset is
  // compensated by the previous-engine delta of the next start).
  assert.equal(stats.lifetimeLines, 3);
  assert.equal(stats.highScore, 20);
  const loaded = await new GameSessionStore(inner, () => 23001).loadInitial();
  assert.deepEqual(loaded.snapshot?.gameState, game3);
  inner.close();
});

test('two stores saving the same progress credit lines exactly once', async () => {
  const db = await migratedDb();
  const storeA = new GameSessionStore(db, () => 24000);
  await storeA.startNewGame(stateWith(0, 0), null);

  const storeB = new GameSessionStore(db, () => 24001);
  await storeB.loadInitial();

  const progress = stateWith(40, 2);
  storeA.scheduleSave(progress);
  storeB.scheduleSave(progress);
  await Promise.all([storeA.flush(), storeB.flush()]);

  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 2);
  assert.equal(stats.highScore, 40);
  db.close();
});

test('concurrent stores with different progress credit the maximum delta exactly once after retry', async () => {
  const db = await migratedDb();
  const storeA = new GameSessionStore(db, () => 25000);
  await storeA.startNewGame(stateWith(0, 0), null);
  const storeB = new GameSessionStore(db, () => 25001);
  await storeB.loadInitial();

  // One writer may lose the exclusive-lock or revision race per round
  // (busy error or stale revision, rolled back); reloading to pick up the
  // winning revision and retrying converges to the furthest progress, credited
  // once, while the out-of-date writer is rejected.
  storeA.scheduleSave(stateWith(30, 3));
  storeB.scheduleSave(stateWith(50, 5));
  await Promise.allSettled([storeA.flush(), storeB.flush()]);

  let current = await loadPlayerStats(db);
  if (current.lifetimeLines < 5) {
    await storeB.loadInitial();
    storeB.scheduleSave(stateWith(50, 5));
    await storeB.flush();
    current = await loadPlayerStats(db);
  }
  assert.equal(current.lifetimeLines, 5);

  // A stale save from A (still holding an older revision) must be refused
  // without regressing the row.
  const staleErrors: unknown[] = [];
  storeA.onSaveError = (error) => staleErrors.push(error);
  storeA.scheduleSave(stateWith(30, 3));
  await storeA.flush();
  assert.equal(staleErrors.length, 1);

  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 5);
  assert.equal(stats.highScore, 50);
  db.close();
});

test('concurrent finalize and save credit lines exactly once and never resurrect the session', async () => {
  const db = await migratedDb();
  const storeA = new GameSessionStore(db, () => 26000);
  await storeA.startNewGame(stateWith(0, 0), null);
  const storeB = new GameSessionStore(db, () => 26001);
  await storeB.loadInitial();

  const gameoverState: GameState = { ...stateWith(70, 4), status: 'gameover', activePiece: null };
  const runningState = stateWith(70, 4);
  const errors: unknown[] = [];
  storeB.onSaveError = (error) => errors.push(error);
  const finalizePromise = storeA.finalizeGameOver(gameoverState);
  storeB.scheduleSave(runningState);
  await Promise.allSettled([finalizePromise, storeB.flush()]);

  const statsAfterRace = await loadPlayerStats(db);
  assert.equal(statsAfterRace.lifetimeLines, 4);

  // A late save from the stale store must fail safe instead of resurrecting
  // the finalized session or re-crediting its lines.
  const errorsBeforeLateSave = errors.length;
  storeB.scheduleSave(runningState);
  await storeB.flush();
  assert.ok(errors.length > errorsBeforeLateSave);
  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 4);
  assert.equal(await loadGameSession(db), null);
  db.close();
});

test('repeated finalization credits lines exactly once', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 27000);
  await store.startNewGame(stateWith(0, 0), null);

  const gameoverState: GameState = { ...stateWith(90, 6), status: 'gameover', activePiece: null };
  await store.finalizeGameOver(gameoverState);
  await store.finalizeGameOver(gameoverState);

  const stats = await loadPlayerStats(db);
  assert.equal(stats.lifetimeLines, 6);
  assert.equal(stats.highScore, 90);
  assert.equal(await loadGameSession(db), null);
  db.close();
});

test('same-seed games receive distinct session IDs and old sessions cannot mutate or finalize newer ones', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());
  const storeA = new GameSessionStore(dbA, () => 28000);
  const storeB = new GameSessionStore(dbB, () => 28001);

  // Start Game 1 with seed 99 on connection A.
  const session1 = await storeA.startNewGame(stateWith(0, 0), null);
  await storeA.saveSnapshot(stateWith(60, 3));

  // Connection B loads Game 1, then Game 2 starts with the SAME seed 99.
  const loadedB = await storeB.loadInitial();
  assert.equal(loadedB.sessionId, session1);

  const session2 = await storeA.startNewGame(stateWith(10, 0), stateWith(60, 3));
  assert.notEqual(session2, session1);

  // Stale storeB tries to save, replace, and finalize Game 1 (same rngSeed = 99!).
  await assert.rejects(storeB.saveSnapshot(stateWith(999, 10)));
  await assert.rejects(storeB.startNewGame(stateWith(0, 0), stateWith(999, 10)));
  await storeB.finalizeGameOver({
    ...stateWith(999, 10),
    status: 'gameover',
    activePiece: null,
  });

  // Session 2 must remain intact and uncredited for storeB's stale operations.
  const currentRow = await loadGameSession(dbA);
  assert.ok(currentRow);
  assert.equal(currentRow.sessionId, session2);
  assert.equal(JSON.parse(currentRow.snapshotJson).gameState.score, 10);
  const stats = await loadPlayerStats(dbA);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.highScore, 60);
  assert.equal(stats.lifetimeLines, 3);

  dbB.close();
  dbA.close();
});

test('stale new-game replacement after previous session finalization does not double-credit', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());
  const storeA = new GameSessionStore(dbA, () => 29000);
  const storeB = new GameSessionStore(dbB, () => 29001);

  await storeA.startNewGame(stateWith(0, 0), null);
  await storeA.saveSnapshot(stateWith(80, 4));
  await storeB.loadInitial();

  // storeA finalizes S1 (credits 4 lines, clears game_session).
  await storeA.finalizeGameOver({ ...stateWith(80, 4), status: 'gameover', activePiece: null });
  assert.equal(await loadGameSession(dbA), null);

  // storeB (holding stale metadata for S1) starts S2 passing S1's snapshot as previous.
  // Because storeB knew S1 existed and row is now absent, S1 must NOT be credited again.
  await storeB.startNewGame(stateWith(0, 0), stateWith(80, 4));
  const stats = await loadPlayerStats(dbA);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.lifetimeLines, 4);
  assert.equal(stats.highScore, 80);

  dbB.close();
  dbA.close();
});

test('stale save with equal line count (0 lines) cannot overwrite newer score via monotonic revision', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());
  const storeA = new GameSessionStore(dbA, () => 30000);
  const storeB = new GameSessionStore(dbB, () => 30001);

  const sessionId = await storeA.startNewGame(stateWith(0, 0), null);
  const loadedB = await storeB.loadInitial();
  assert.equal(loadedB.revision, 1);

  // storeA saves score=80 with totalLines=0 -> revision 2.
  await storeA.saveSnapshot(stateWith(80, 0));
  const rowAfterA = await loadGameSession(dbA);
  assert.equal(rowAfterA?.revision, 2);
  assert.equal(JSON.parse(rowAfterA!.snapshotJson).gameState.score, 80);

  // storeB still had revision 1 and attempts to save score=0 with totalLines=0 (revision 2).
  const staleErrors: unknown[] = [];
  storeB.onSaveError = (err) => staleErrors.push(err);
  await assert.rejects(storeB.saveSnapshot(stateWith(0, 0)));
  storeB.scheduleSave(stateWith(0, 0));
  await storeB.flush();
  assert.equal(staleErrors.length, 1);

  const persisted = await loadGameSession(dbA);
  assert.ok(persisted);
  assert.equal(persisted.sessionId, sessionId);
  assert.equal(persisted.revision, 2);
  assert.equal(JSON.parse(persisted.snapshotJson).gameState.score, 80);

  dbB.close();
  dbA.close();
});

test('out-of-order revisions and revision exhaustion are rejected without regressing session', async () => {
  const db = await migratedDb();
  const store = new GameSessionStore(db, () => 31000);
  const sessionId = await store.startNewGame(stateWith(0, 0), null);

  // Revision 3 arrives first, then revision 2 arrives late -> rejected.
  await store.saveSnapshot(stateWith(120, 2), { sessionId, revision: 3 });
  await assert.rejects(store.saveSnapshot(stateWith(40, 1), { sessionId, revision: 2 }));

  let row = await loadGameSession(db);
  assert.equal(row?.revision, 3);
  assert.equal(JSON.parse(row!.snapshotJson).gameState.score, 120);

  // Revision exhaustion at MAX_SAFE_INTEGER: saving past MAX_SAFE_INTEGER fails safely.
  await store.saveSnapshot(stateWith(130, 2), {
    sessionId,
    revision: Number.MAX_SAFE_INTEGER,
  });
  await assert.rejects(store.saveSnapshot(stateWith(140, 3)));
  row = await loadGameSession(db);
  assert.equal(row?.revision, Number.MAX_SAFE_INTEGER);
  assert.equal(JSON.parse(row!.snapshotJson).gameState.score, 130);
  db.close();
});

test('concurrent multi-connection save/finalize/start interleavings maintain exact accounting', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());
  const storeA = new GameSessionStore(dbA, () => 32000);
  const storeB = new GameSessionStore(dbB, () => 32001);

  const session1 = await storeA.startNewGame(stateWith(0, 0), null);
  await storeB.loadInitial();

  // Race: storeA advances S1 to 5 lines while storeB finalizes S1 at 5 lines or starts S2.
  const saveA = storeA.saveSnapshot(stateWith(100, 5));
  const finalizeB = storeB.finalizeGameOver(
    { ...stateWith(100, 5), status: 'gameover', activePiece: null },
    { sessionId: session1 }
  );
  await Promise.allSettled([saveA, finalizeB]);

  // If finalize lost the lock race while saveA held it, finalize retries cleanly.
  await storeB.finalizeGameOver(
    { ...stateWith(100, 5), status: 'gameover', activePiece: null },
    { sessionId: session1 }
  );
  // Subsequent stale save on S1 must fail and never resurrect S1.
  await assert.rejects(storeA.saveSnapshot(stateWith(150, 7)));

  const stats = await loadPlayerStats(dbA);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.lifetimeLines, 5);
  assert.equal(stats.highScore, 100);
  assert.equal(await loadGameSession(dbA), null);

  dbB.close();
  dbA.close();
});

test('stale start with expectedPreviousSessionId: null rejects when another session exists, while exact previous session ID authorizes replacement', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());
  const storeA = new GameSessionStore(dbA, () => 33000);
  const storeB = new GameSessionStore(dbB, () => 33001);

  // Store A loads when no session exists (expectedPreviousSessionId defaults to null).
  const initialA = await storeA.loadInitial();
  assert.equal(initialA.sessionId, null);

  // Store B creates a session and saves nonzero progress.
  const sessionB = await storeB.startNewGame(stateWith(0, 0), null);
  await storeB.saveSnapshot(stateWith(140, 2));

  // Store A's stale starts (explicit null and implicit null) must both be rejected.
  await assert.rejects(
    storeA.startNewGame(stateWith(0, 0), null, 1, { expectedPreviousSessionId: null }),
    /unexpected session already exists/
  );
  await assert.rejects(
    storeA.startNewGame(stateWith(0, 0), null),
    /unexpected session already exists/
  );

  // Verify Store B's session ID, snapshot, score, and stats are untouched.
  const rowAfterReject = await loadGameSession(dbA);
  assert.ok(rowAfterReject);
  assert.equal(rowAfterReject.sessionId, sessionB);
  assert.equal(rowAfterReject.revision, 2);
  assert.equal(JSON.parse(rowAfterReject.snapshotJson).gameState.score, 140);
  let stats = await loadPlayerStats(dbA);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.highScore, 140);
  assert.equal(stats.lifetimeLines, 2);

  // Explicit replacement supplying the exact current session ID succeeds.
  const sessionA = await storeA.startNewGame(stateWith(0, 0), null, 1, {
    expectedPreviousSessionId: sessionB,
    supersededPersisted: { sessionId: sessionB, score: 140, level: 1, totalLines: 2 },
  });
  assert.notEqual(sessionA, sessionB);
  const rowAfterReplace = await loadGameSession(dbA);
  assert.ok(rowAfterReplace);
  assert.equal(rowAfterReplace.sessionId, sessionA);
  stats = await loadPlayerStats(dbA);
  assert.equal(stats.gamesPlayed, 2);

  dbB.close();
  dbA.close();
});

test('conditional invalid-session cleanup preserves replacement session created before quarantine executes', async () => {
  const dbA = await migratedDb();
  const dbB = new NodeSqliteDatabase(dbA.getDirectory());

  await saveGameSession(dbA, {
    sessionId: 'corrupt-sess-1',
    revision: 1,
    snapshotVersion: SNAPSHOT_VERSION,
    snapshotJson: '{not-valid-json',
    accountedLines: 0,
    savedAt: 1000,
  });

  const cleanupEntered = deferred();
  const resumeCleanup = deferred();
  let pausedOnce = false;
  const wrapForCleanupGate = (target: SqlDatabase): SqlDatabase => ({
    execAsync: (sql) => target.execAsync(sql),
    runAsync: (sql, params) => target.runAsync(sql, params),
    getFirstAsync: (sql, params) => target.getFirstAsync(sql, params),
    getAllAsync: (sql, params) => target.getAllAsync(sql, params),
    withTransactionAsync: (task) => target.withTransactionAsync((txn) => task(txn)),
    withExclusiveTransactionAsync: async (task) => {
      if (!pausedOnce) {
        pausedOnce = true;
        cleanupEntered.resolve();
        await resumeCleanup.promise;
      }
      return target.withExclusiveTransactionAsync(task);
    },
  });

  const storeA = new GameSessionStore(wrapForCleanupGate(dbA), () => 34000);
  const storeB = new GameSessionStore(dbB, () => 34001);

  // Store A reads the invalid row and pauses before entering quarantine cleanup.
  const loadPromiseA = storeA.loadInitial();
  await cleanupEntered.promise;

  // Store B recovers and creates a valid replacement session.
  const loadB = await storeB.loadInitial();
  assert.equal(loadB.recovery, 'corrupt-snapshot');
  assert.equal(loadB.quarantinedDeleted, true);
  const sessionB = await storeB.startNewGame(stateWith(75, 1), null);
  await storeB.saveSnapshot(stateWith(125, 2));

  // Resume Store A's stale cleanup; replacement session must survive intact.
  resumeCleanup.resolve();
  const loadA = await loadPromiseA;
  assert.equal(loadA.snapshot, null);
  assert.equal(loadA.quarantinedDeleted, false);

  const rowAfter = await loadGameSession(dbA);
  assert.ok(rowAfter);
  assert.equal(rowAfter.sessionId, sessionB);
  assert.equal(rowAfter.revision, 2);
  assert.equal(JSON.parse(rowAfter.snapshotJson).gameState.score, 125);

  dbB.close();
  dbA.close();
});

test('corrupt session is quarantined and reported as deleted when not replaced', async () => {
  const db = await migratedDb();
  await saveGameSession(db, {
    sessionId: 'corrupt-only-1',
    revision: 3,
    snapshotVersion: SNAPSHOT_VERSION,
    snapshotJson: '{"snapshotVersion":1,"savedAt":1,"gameState":{}}',
    accountedLines: 0,
    savedAt: 1000,
  });

  const store = new GameSessionStore(db, () => 35000);
  const result = await store.loadInitial();
  assert.equal(result.snapshot, null);
  assert.equal(result.recovery, 'corrupt-snapshot');
  assert.equal(result.quarantinedDeleted, true);
  assert.equal(await loadGameSession(db), null);

  db.close();
});

function gatingSessionWritesDb(
  inner: SqlDatabase,
  gate: { promise: Promise<void>; resolve: () => void }
): { db: SqlDatabase; entered: Promise<void> } {
  let signalEntered: () => void = () => undefined;
  const entered = new Promise<void>((resolvePromise) => {
    signalEntered = resolvePromise;
  });
  let gated = false;
  const wrap = (target: SqlDatabase): SqlDatabase => ({
    execAsync: (sql) => target.execAsync(sql),
    runAsync: async (sql, params) => {
      if (!gated && sql.includes('game_session') && sql.includes('INSERT')) {
        gated = true;
        signalEntered();
        await gate.promise;
      }
      return target.runAsync(sql, params);
    },
    getFirstAsync: (sql, params) => target.getFirstAsync(sql, params),
    getAllAsync: (sql, params) => target.getAllAsync(sql, params),
    withTransactionAsync: (task) => target.withTransactionAsync((txn) => task(wrap(txn))),
    withExclusiveTransactionAsync: (task) =>
      target.withExclusiveTransactionAsync((txn) => task(wrap(txn))),
  });
  return { db: wrap(inner), entered };
}

function interceptingDb(inner: SqlDatabase, shouldFail: (sql: string) => boolean): SqlDatabase {
  const wrap = (target: SqlDatabase): SqlDatabase => ({
    execAsync: (sql) => target.execAsync(sql),
    runAsync: async (sql, params) => {
      if (shouldFail(sql)) {
        throw new Error('injected write failure');
      }
      return target.runAsync(sql, params);
    },
    getFirstAsync: (sql, params) => target.getFirstAsync(sql, params),
    getAllAsync: (sql, params) => target.getAllAsync(sql, params),
    withTransactionAsync: (task) => target.withTransactionAsync((txn) => task(wrap(txn))),
    withExclusiveTransactionAsync: (task) =>
      target.withExclusiveTransactionAsync((txn) => task(wrap(txn))),
  });
  return wrap(inner);
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
