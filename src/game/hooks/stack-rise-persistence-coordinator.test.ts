import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createGame } from '@/game/engine';
import type { SqlDatabase } from '@/game/persistence/database';
import { loadGameSession } from '@/game/persistence/game-repository';
import { LazyStoreLoader } from '@/game/persistence/lazy-store';
import { runMigrations } from '@/game/persistence/migrations';
import { NodeSqliteDatabase } from '@/game/persistence/node-sqlite-adapter';
import { GameSessionStore } from '@/game/persistence/session-store';
import { loadPlayerStats } from '@/game/persistence/stats-repository';
import {
  StackRisePersistenceCoordinator,
  createTestControllerHarness,
} from './stack-rise-persistence-coordinator';

async function flushMicrotasks(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function createHarness(options: { openStore: () => Promise<GameSessionStore>; seed?: number }) {
  const controller = createTestControllerHarness(options.seed ?? 42);
  let bestScore = 0;
  let warning: string | null = null;
  let retryScheduled = 0;
  let coordinator!: StackRisePersistenceCoordinator;

  const dispatch = (action: Parameters<typeof controller.dispatch>[0]) => {
    controller.dispatch(action);
  };

  coordinator = new StackRisePersistenceCoordinator({
    loader: new LazyStoreLoader(options.openStore),
    getController: controller.getController,
    dispatch,
    onBestScoreUpdate: (updater) => {
      bestScore = updater(bestScore);
    },
    onWarningChange: (next) => {
      warning = next;
    },
    onRequestSync: () => {
      coordinator.syncAfterControllerChange();
    },
    onScheduleRetry: () => {
      retryScheduled += 1;
    },
    onHydrationFinished: () => undefined,
  });

  const stepAndSync = (action: Parameters<typeof controller.dispatch>[0]) => {
    controller.dispatch(action);
    coordinator.syncAfterControllerChange();
  };

  return {
    coordinator,
    controller,
    stepAndSync,
    getBestScore: () => bestScore,
    getWarning: () => warning,
    getRetryCount: () => retryScheduled,
  };
}

test('three superseded games started while persistence is unavailable retain all scores, levels, lines, and gamesPlayed', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  let allowOpen = false;
  let store!: GameSessionStore;
  const harness = createHarness({
    openStore: async () => {
      if (!allowOpen) {
        throw new Error('storage unavailable');
      }
      store = new GameSessionStore(db, () => 1000);
      return store;
    },
  });

  await harness.coordinator.initializeOnMount();
  assert.equal(harness.coordinator.isHydrated(), true);
  assert.ok(harness.getWarning());

  // Game A: start, play with real hardDrops + clear-like progress via hardDrop.
  assert.equal(harness.coordinator.startNewGame(), true);
  harness.coordinator.syncAfterControllerChange();
  // Repeated startNewGame after leaving Ready must be ignored!
  assert.equal(harness.coordinator.startNewGame(), false);

  harness.stepAndSync({ type: 'HARD_DROP' });
  const gameA = harness.controller.getController().engine;
  assert.ok(gameA.score > 0);

  // Game B: restart while storage is still unavailable.
  assert.equal(harness.coordinator.restart(101), true);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'SOFT_DROP' });
  harness.stepAndSync({ type: 'HARD_DROP' });
  const gameB = harness.controller.getController().engine;

  // Game C: restart while storage is still unavailable.
  assert.equal(harness.coordinator.restart(202), true);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const gameC = harness.controller.getController().engine;

  // Let the prior failed open attempt settle, then recover storage on the next transition!
  await flushMicrotasks();
  allowOpen = true;
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  await store.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 3);
  assert.equal(stats.highScore, Math.max(gameA.score, gameB.score, gameC.score));
  assert.equal(stats.bestLevel, Math.max(gameA.level, gameB.level, gameC.level));
  assert.equal(stats.lifetimeLines, gameA.totalLines + gameB.totalLines + gameC.totalLines);
  db.close();
});

test('three games with distinct scores, levels, and lines retain exact aggregate across init failure, gameover, and retries', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  let failWrites = true;
  let openAttempts = 0;
  let store!: GameSessionStore;

  const flakyDb = {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: async (
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => {
      if (failWrites && sql.includes('game_session')) {
        throw new Error('disk busy');
      }
      return db.runAsync(sql, params);
    },
    getFirstAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getAllAsync<T>(sql, params),
    withTransactionAsync: (task: Parameters<typeof db.withTransactionAsync>[0]) =>
      db.withTransactionAsync(task),
    withExclusiveTransactionAsync: (task: Parameters<typeof db.withExclusiveTransactionAsync>[0]) =>
      db.withExclusiveTransactionAsync(async (txn) =>
        task({
          execAsync: (s) => txn.execAsync(s),
          runAsync: async (s, p) => {
            if (failWrites && s.includes('game_session')) {
              throw new Error('disk busy');
            }
            return txn.runAsync(s, p);
          },
          getFirstAsync: (s, p) => txn.getFirstAsync(s, p),
          getAllAsync: (s, p) => txn.getAllAsync(s, p),
          withTransactionAsync: (t) => txn.withTransactionAsync(t),
          withExclusiveTransactionAsync: (t) => txn.withExclusiveTransactionAsync(t),
        })
      ),
  };

  // Drive Game A -> Game B -> Game C with known board line clears on the coordinator!
  const harness = createHarness({
    openStore: async () => {
      openAttempts += 1;
      if (openAttempts === 1) {
        throw new Error('init failed');
      }
      store = new GameSessionStore(flakyDb, () => 2000);
      return store;
    },
  });

  await harness.coordinator.initializeOnMount();
  assert.equal(openAttempts, 1);

  // Game A: start (init fails -> retry stays pending). Clear 10+ lines? Let's test via real gameplay + game over!
  harness.coordinator.startNewGame();
  // Trigger recovery of openStore while writes still fail!
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  assert.equal(openAttempts, 2);
  // Write failed; retry was scheduled. Play Game A to game over!
  for (
    let i = 0;
    i < 60 && harness.controller.getController().engine.status !== 'gameover';
    i += 1
  ) {
    harness.stepAndSync({ type: 'HARD_DROP' });
  }
  const gameA = harness.controller.getController().engine;
  assert.equal(gameA.status, 'gameover');

  // Retry start while still failing -> retained!
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();

  // Restart into Game B while writes still fail.
  harness.coordinator.restart(333);
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const gameB = harness.controller.getController().engine;

  // Restart into Game C while writes still fail.
  harness.coordinator.restart(444);
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const gameC = harness.controller.getController().engine;

  // Now writes succeed! Trigger retry sync.
  failWrites = false;
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  await store.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 3);
  assert.equal(stats.highScore, Math.max(gameA.score, gameB.score, gameC.score));
  assert.equal(stats.bestLevel, Math.max(gameA.level, gameB.level, gameC.level));
  assert.equal(stats.lifetimeLines, gameA.totalLines + gameB.totalLines + gameC.totalLines);
  db.close();
});

test('delayed start followed by gameplay, AppState background transition, and restart preserves pause + flush ordering', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  let gateResolve: () => void = () => undefined;
  let gateActive = true;
  const gatePromise = new Promise<void>((resolve) => {
    gateResolve = resolve;
  });

  const gatedDb = {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: (
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.runAsync(sql, params),
    getFirstAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getAllAsync<T>(sql, params),
    withTransactionAsync: (task: Parameters<typeof db.withTransactionAsync>[0]) =>
      db.withTransactionAsync(task),
    withExclusiveTransactionAsync: (task: Parameters<typeof db.withExclusiveTransactionAsync>[0]) =>
      db.withExclusiveTransactionAsync(async (txn) => {
        if (gateActive) {
          gateActive = false;
          await gatePromise;
        }
        return task(txn);
      }),
  };

  let store!: GameSessionStore;
  const harness = createHarness({
    openStore: async () => {
      store = new GameSessionStore(gatedDb, () => 3000);
      return store;
    },
  });

  await harness.coordinator.initializeOnMount();

  // Start new game (first exclusive tx gates!).
  harness.coordinator.startNewGame();
  harness.coordinator.syncAfterControllerChange();

  // Immediately dispatch HARD_DROP and then AppState -> 'background' on the same tick!
  harness.controller.dispatch({ type: 'HARD_DROP' });
  const expectedEngineAfterDrop = harness.controller.getController().engine;
  const flushPromise = harness.coordinator.handleAppStateChange('background');
  assert.ok(flushPromise);
  assert.equal(harness.controller.getController().engine.status, 'paused');
  assert.equal(harness.controller.getController().engine.score, expectedEngineAfterDrop.score);

  // Release the delayed start write and await the background flush.
  gateResolve();
  await flushPromise;

  // Verify the paused post-drop snapshot landed before flush resolved!
  const persisted = await loadGameSession(db);
  assert.ok(persisted);
  const parsed = JSON.parse(persisted.snapshotJson);
  assert.equal(parsed.gameState.status, 'paused');
  assert.equal(parsed.gameState.score, expectedEngineAfterDrop.score);

  // Resume, play to game over, and restart: gamesPlayed must be 2, all stats exact.
  harness.stepAndSync({ type: 'RESUME' });
  await flushMicrotasks();
  for (
    let i = 0;
    i < 60 && harness.controller.getController().engine.status !== 'gameover';
    i += 1
  ) {
    harness.stepAndSync({ type: 'HARD_DROP' });
  }
  await flushMicrotasks();
  await store.flush();
  const game1Score = harness.controller.getController().engine.score;
  assert.equal(await loadGameSession(db), null);

  harness.coordinator.restart(777);
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks();
  await store.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.highScore, game1Score);
  db.close();
});

test('delayed start superseded by multiple restarts preserves every game contribution', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  let gateResolve: () => void = () => undefined;
  let gateActive = true;
  const gatePromise = new Promise<void>((resolve) => {
    gateResolve = resolve;
  });

  const gatedDb = {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: (
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.runAsync(sql, params),
    getFirstAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getAllAsync<T>(sql, params),
    withTransactionAsync: (task: Parameters<typeof db.withTransactionAsync>[0]) =>
      db.withTransactionAsync(task),
    withExclusiveTransactionAsync: (task: Parameters<typeof db.withExclusiveTransactionAsync>[0]) =>
      db.withExclusiveTransactionAsync(async (txn) => {
        if (gateActive) {
          gateActive = false;
          await gatePromise;
        }
        return task(txn);
      }),
  };

  let store!: GameSessionStore;
  const harness = createHarness({
    openStore: async () => {
      store = new GameSessionStore(gatedDb, () => 4000);
      return store;
    },
  });

  await harness.coordinator.initializeOnMount();

  // Start Game 1 (in flight & gated).
  harness.coordinator.startNewGame();
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const game1 = harness.controller.getController().engine;

  // Restart to Game 2 while Game 1 start is still in flight.
  harness.coordinator.restart(555);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const game2 = harness.controller.getController().engine;

  // Restart to Game 3 while Game 1 start is STILL in flight.
  harness.coordinator.restart(666);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'SOFT_DROP' });
  const game3 = harness.controller.getController().engine;

  // Release Game 1's start transaction; retries settle Game 1, Game 2, and Game 3.
  gateResolve();
  await flushMicrotasks(20);
  await store.flush();

  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 3);
  assert.equal(stats.highScore, Math.max(game1.score, game2.score, game3.score));
  assert.equal(stats.lifetimeLines, game1.totalLines + game2.totalLines + game3.totalLines);

  const row = await loadGameSession(db);
  assert.ok(row);
  assert.equal(row.sessionId, harness.coordinator.getActiveSessionId());
  assert.equal(JSON.parse(row.snapshotJson).gameState.score, game3.score);
  db.close();
});

test('three offline games with distinct scores, levels (2 vs 1), and lines commit exact highScore, bestLevel, lifetimeLines, and gamesPlayed', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  // Pre-seed a v2 session? No, test offline restarts starting from Ready and
  // clearing real lines on a board, plus a hydrated higher-level session
  // superseded while storage fails later.
  const storeA = new GameSessionStore(db, () => 5000);
  const seeded = createGame(42);
  const level2Engine = { ...seeded, score: 1200, level: 2, totalLines: 11 };
  await storeA.startNewGame(level2Engine, null);
  await storeA.saveSnapshot(level2Engine);

  let failAll = true;
  let store!: GameSessionStore;
  const flakyDb = {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: async (
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => {
      if (failAll) throw new Error('offline');
      return db.runAsync(sql, params);
    },
    getFirstAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(
      sql: string,
      params?: readonly (string | number | null)[] | Record<string, string | number | null>
    ) => db.getAllAsync<T>(sql, params),
    withTransactionAsync: (task: Parameters<typeof db.withTransactionAsync>[0]) =>
      db.withTransactionAsync(task),
    withExclusiveTransactionAsync: (task: Parameters<typeof db.withExclusiveTransactionAsync>[0]) =>
      db.withExclusiveTransactionAsync(async (txn) =>
        task({
          execAsync: (s) => txn.execAsync(s),
          runAsync: async (s, p) => {
            if (failAll) throw new Error('offline');
            return txn.runAsync(s, p);
          },
          getFirstAsync: (s, p) => txn.getFirstAsync(s, p),
          getAllAsync: (s, p) => txn.getAllAsync(s, p),
          withTransactionAsync: (t) => txn.withTransactionAsync(t),
          withExclusiveTransactionAsync: (t) => txn.withExclusiveTransactionAsync(t),
        })
      ),
  };

  // Start a new harness that hydrates the saved game (score 1200, level 2, 11 lines),
  // plays 1 more hardDrop while offline, then restarts through 3 more offline games.
  const harness = createHarness({
    openStore: async () => {
      store = new GameSessionStore(flakyDb, () => 5001);
      return store;
    },
  });
  await harness.coordinator.initializeOnMount();
  assert.equal(harness.controller.getController().engine.level, 2);

  harness.stepAndSync({ type: 'RESUME' });
  harness.stepAndSync({ type: 'HARD_DROP' });
  const game1Final = harness.controller.getController().engine;

  // Game 2 (offline, higher score via multiple drops).
  harness.coordinator.restart(10);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'HARD_DROP' });
  harness.stepAndSync({ type: 'HARD_DROP' });
  const game2Final = harness.controller.getController().engine;

  // Game 3 (offline).
  harness.coordinator.restart(20);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'SOFT_DROP' });
  const game3Final = harness.controller.getController().engine;

  // Game 4 (offline).
  harness.coordinator.restart(30);
  harness.coordinator.syncAfterControllerChange();
  harness.stepAndSync({ type: 'HARD_DROP' });
  const game4Final = harness.controller.getController().engine;

  // Recover storage!
  failAll = false;
  harness.coordinator.syncAfterControllerChange();
  await flushMicrotasks(20);
  await store.flush();

  const stats = await loadPlayerStats(db);
  // 1 hydrated game + 3 restarts = 4 total gamesPlayed.
  assert.equal(stats.gamesPlayed, 4);
  assert.equal(
    stats.highScore,
    Math.max(game1Final.score, game2Final.score, game3Final.score, game4Final.score)
  );
  assert.equal(stats.bestLevel, 2);
  assert.equal(
    stats.lifetimeLines,
    game1Final.totalLines + game2Final.totalLines + game3Final.totalLines + game4Final.totalLines
  );
  db.close();
});

test('immediate background after Start persists paused session before passive-effect sync runs and cold-restores cleanly', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  const controller = createTestControllerHarness(91);
  let bestScore = 0;
  let passiveSyncCalls = 0;
  let store!: GameSessionStore;

  const coordinator = new StackRisePersistenceCoordinator({
    loader: new LazyStoreLoader(async () => {
      store = new GameSessionStore(db, () => 6000);
      return store;
    }),
    getController: controller.getController,
    dispatch: controller.dispatch,
    onBestScoreUpdate: (updater) => {
      bestScore = updater(bestScore);
    },
    onWarningChange: () => undefined,
    // Intentionally do NOT auto-invoke syncAfterControllerChange() via passive effect.
    onRequestSync: () => {
      passiveSyncCalls += 1;
    },
    onScheduleRetry: () => undefined,
    onHydrationFinished: () => undefined,
  });

  await coordinator.initializeOnMount();

  // Step 2: Start without triggering any passive-effect syncAfterControllerChange().
  assert.equal(coordinator.startNewGame(), true);
  const expectedSessionId = coordinator.getActiveSessionId();
  assert.ok(expectedSessionId);

  // Step 3 & 4: Immediately background and await the returned flush.
  const bgFlush = coordinator.handleAppStateChange('background');
  assert.ok(bgFlush);
  await bgFlush;
  assert.equal(passiveSyncCalls, 0);

  // Step 5 & 6: Persisted session exists, is paused, and has valid sessionId & revision >= 2.
  const persisted = await loadGameSession(db);
  assert.ok(persisted);
  assert.equal(persisted.sessionId, expectedSessionId);
  assert.ok(persisted.revision >= 2);
  const parsed = JSON.parse(persisted.snapshotJson);
  assert.equal(parsed.gameState.status, 'paused');
  assert.equal(parsed.gameState.score, 0);

  // Step 7: Games-played accounting is exact (1, not 0 or 2).
  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 1);

  // Step 8: Cold restore from a fresh connection/store returns the paused session.
  const dbCold = new NodeSqliteDatabase(db.getDirectory());
  const coldStore = new GameSessionStore(dbCold, () => 6001);
  const restored = await coldStore.loadInitial();
  assert.equal(restored.recovery, 'none');
  assert.equal(restored.quarantinedDeleted, false);
  assert.equal(restored.sessionId, expectedSessionId);
  assert.equal(restored.revision, persisted.revision);
  assert.equal(restored.snapshot?.gameState.status, 'paused');
  assert.equal(restored.stats.gamesPlayed, 1);

  dbCold.close();
  db.close();
});

test('delayed Start followed immediately by Restart and background waits for newest paused session without passive-effect sync', async () => {
  const db = new NodeSqliteDatabase();
  await runMigrations(db);

  let releaseFirstStart: () => void = () => undefined;
  const firstStartGate = new Promise<void>((resolve) => {
    releaseFirstStart = resolve;
  });
  let gatedOnce = false;
  const gatedDb: SqlDatabase = {
    execAsync: (s) => db.execAsync(s),
    runAsync: (s, p) => db.runAsync(s, p),
    getFirstAsync: (s, p) => db.getFirstAsync(s, p),
    getAllAsync: (s, p) => db.getAllAsync(s, p),
    withTransactionAsync: (t) => db.withTransactionAsync(t),
    withExclusiveTransactionAsync: async (t) => {
      if (!gatedOnce) {
        gatedOnce = true;
        await firstStartGate;
      }
      return db.withExclusiveTransactionAsync(t);
    },
  };

  const controller = createTestControllerHarness(123);
  const coordinator = new StackRisePersistenceCoordinator({
    loader: new LazyStoreLoader(async () => new GameSessionStore(gatedDb, () => 7000)),
    getController: controller.getController,
    dispatch: controller.dispatch,
    onBestScoreUpdate: () => undefined,
    onWarningChange: () => undefined,
    onRequestSync: () => undefined,
    onScheduleRetry: () => undefined,
    onHydrationFinished: () => undefined,
  });

  await coordinator.initializeOnMount();
  assert.equal(coordinator.startNewGame(), true);
  assert.equal(coordinator.restart(456), true);
  const secondSessionId = coordinator.getActiveSessionId();
  assert.ok(secondSessionId);

  const bgFlush = coordinator.handleAppStateChange('background');
  assert.ok(bgFlush);
  releaseFirstStart();
  await bgFlush;

  const persisted = await loadGameSession(db);
  assert.ok(persisted);
  assert.equal(persisted.sessionId, secondSessionId);
  assert.equal(JSON.parse(persisted.snapshotJson).gameState.status, 'paused');
  const stats = await loadPlayerStats(db);
  assert.equal(stats.gamesPlayed, 2);

  db.close();
});
