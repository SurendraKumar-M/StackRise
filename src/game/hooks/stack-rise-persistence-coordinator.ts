import { GameState } from '@/game/engine';
import {
  applyAppStateChange,
  getEngineToPersistOnBackground,
} from '@/game/hooks/app-state-lifecycle';
import {
  GameControllerAction,
  GameControllerState,
  createInitialControllerState,
  gameControllerReducer,
} from '@/game/hooks/game-controller';
import { LazyStoreLoader } from '@/game/persistence/lazy-store';
import { createSessionId } from '@/game/persistence/session-id';
import {
  EMPTY_PENDING_AGGREGATE,
  GameSessionStore,
  PendingAggregate,
  SupersededPersistedSession,
} from '@/game/persistence/session-store';
import { resolveStartCompletion } from '@/game/persistence/start-reconciliation';

export const SAVE_FAILED_WARNING = 'Could not save progress. Your current game is still playable.';
export const RESTORE_FAILED_WARNING =
  'Your saved game could not be restored. Starting fresh — your stats were kept.';
export const UNSUPPORTED_SNAPSHOT_WARNING =
  'Your saved game uses a newer format and could not be restored. Starting fresh — your stats were kept.';
export const STORAGE_UNAVAILABLE_WARNING =
  'Local storage is unavailable. Progress will not be saved this session.';

export interface CoordinatorCallbacks {
  readonly loader: LazyStoreLoader;
  readonly getController: () => GameControllerState;
  readonly dispatch: (action: GameControllerAction) => void;
  readonly onBestScoreUpdate: (updater: (previous: number) => number) => void;
  readonly onWarningChange: (warning: string | null) => void;
  readonly onRequestSync: () => void;
  readonly onScheduleRetry: () => void;
  readonly onHydrationFinished: () => void;
}

function foldGameIntoAggregate(
  aggregate: PendingAggregate,
  engine: GameState,
  gamesCountDelta: number
): PendingAggregate {
  return {
    gamesCount: aggregate.gamesCount + gamesCountDelta,
    highScore: Math.max(aggregate.highScore, engine.score),
    bestLevel: Math.max(aggregate.bestLevel, engine.level),
    totalLines: aggregate.totalLines + engine.totalLines,
  };
}

function mergeAggregates(a: PendingAggregate, b: PendingAggregate): PendingAggregate {
  return {
    gamesCount: a.gamesCount + b.gamesCount,
    highScore: Math.max(a.highScore, b.highScore),
    bestLevel: Math.max(a.bestLevel, b.bestLevel),
    totalLines: a.totalLines + b.totalLines,
  };
}

/**
 * Deterministic persistence/lifecycle coordinator delegated to by
 * `useStackRiseGame`. Owns session identity, O(1) bounded superseded-game
 * accounting, in-flight start reconciliation, retry tracking, and synchronous
 * background pause + flush ordering.
 */
export class StackRisePersistenceCoordinator {
  private disposed = false;
  private store: GameSessionStore | null = null;
  private initialized = false;
  private hydrated = false;

  private activeSessionId: string | null = null;
  private currentGameCounted = false;
  private currentGamePersistedId: string | null = null;
  private finalizedSessionId: string | null = null;

  private pendingNewGame = false;
  private startInFlight = false;
  private inFlightStartPromise: Promise<boolean> | null = null;
  private finalizeInFlight = false;
  private startGeneration = 0;

  private syncedSessionId: string | null = null;
  private syncedEngine: GameState | null = null;
  private inFlightStartSessionId: string | null = null;
  private inFlightSupersededSnapshot: SupersededPersistedSession | null = null;
  private supersededPersisted: SupersededPersistedSession | null = null;
  private unpersistedAggregate: PendingAggregate = EMPTY_PENDING_AGGREGATE;
  private whileInFlightAggregate: PendingAggregate = EMPTY_PENDING_AGGREGATE;

  constructor(private readonly callbacks: CoordinatorCallbacks) {}

  isHydrated(): boolean {
    return this.hydrated;
  }

  getActiveSessionId(): string | null {
    return this.activeSessionId;
  }

  getPendingSnapshotForDiagnostics(): {
    readonly unpersistedAggregate: PendingAggregate;
    readonly supersededPersisted: SupersededPersistedSession | null;
    readonly currentGameCounted: boolean;
    readonly pendingNewGame: boolean;
  } {
    return {
      unpersistedAggregate: this.unpersistedAggregate,
      supersededPersisted: this.supersededPersisted,
      currentGameCounted: this.currentGameCounted,
      pendingNewGame: this.pendingNewGame,
    };
  }

  async initializeOnMount(): Promise<void> {
    try {
      const store = await this.initializeStore();
      if (!this.disposed && store === null) {
        this.callbacks.onWarningChange(STORAGE_UNAVAILABLE_WARNING);
      }
    } catch {
      if (!this.disposed) {
        this.callbacks.onWarningChange(STORAGE_UNAVAILABLE_WARNING);
      }
    } finally {
      if (!this.disposed) {
        this.hydrated = true;
        this.callbacks.onHydrationFinished();
      }
    }
  }

  async initializeStore(): Promise<GameSessionStore | null> {
    const store = await this.callbacks.loader.ensure();
    if (store === null || this.initialized) {
      return store;
    }
    store.onSaveError = () => {
      this.syncedSessionId = null;
      this.syncedEngine = null;
      if (!this.disposed) {
        this.callbacks.onWarningChange(SAVE_FAILED_WARNING);
      }
    };
    store.onSaveSuccess = () => {
      if (!this.disposed) {
        this.callbacks.onWarningChange(null);
      }
    };
    const result = await store.loadInitial();
    if (this.disposed) {
      return store;
    }
    this.initialized = true;
    this.store = store;
    this.callbacks.onBestScoreUpdate(() => result.stats.highScore);
    if (result.snapshot !== null && result.sessionId !== null) {
      this.activeSessionId = result.sessionId;
      this.currentGameCounted = true;
      this.currentGamePersistedId = result.sessionId;
      this.pendingNewGame = false;
      this.finalizedSessionId = null;
      this.callbacks.dispatch({ type: 'HYDRATE', engine: result.snapshot.gameState });
    } else if (result.recovery === 'corrupt-snapshot') {
      this.callbacks.onWarningChange(RESTORE_FAILED_WARNING);
    } else if (result.recovery === 'unsupported-snapshot') {
      this.callbacks.onWarningChange(UNSUPPORTED_SNAPSHOT_WARNING);
    }
    return store;
  }

  retryInitialize(): void {
    void this.initializeStore()
      .then((store) => {
        if (store !== null && !this.disposed) {
          this.syncAfterControllerChange();
        }
      })
      .catch(() => {
        if (!this.disposed) {
          this.callbacks.onWarningChange(STORAGE_UNAVAILABLE_WARNING);
        }
      });
  }

  startNewGame(): boolean {
    if (!this.hydrated) {
      return false;
    }
    const current = this.callbacks.getController();
    if (!current.isReady || current.engine.status === 'gameover') {
      return false;
    }
    this.activeSessionId = createSessionId();
    this.currentGameCounted = false;
    this.currentGamePersistedId = null;
    this.finalizedSessionId = null;
    this.syncedSessionId = null;
    this.syncedEngine = null;
    this.pendingNewGame = true;
    this.startGeneration += 1;
    this.callbacks.dispatch({ type: 'START' });
    this.syncAfterControllerChange();
    return true;
  }

  restart(seed: number): boolean {
    if (!this.hydrated) {
      return false;
    }
    const current = this.callbacks.getController();
    if (
      !current.isReady &&
      this.activeSessionId !== null &&
      this.activeSessionId !== this.finalizedSessionId
    ) {
      const prevId = this.activeSessionId;
      const prevEngine = current.engine;
      if (this.currentGamePersistedId === prevId) {
        this.supersededPersisted = {
          sessionId: prevId,
          score: prevEngine.score,
          level: prevEngine.level,
          totalLines: prevEngine.totalLines,
        };
      } else if (this.inFlightStartSessionId === prevId) {
        this.inFlightSupersededSnapshot = {
          sessionId: prevId,
          score: prevEngine.score,
          level: prevEngine.level,
          totalLines: prevEngine.totalLines,
        };
      } else {
        const gamesDelta = this.currentGameCounted ? 0 : 1;
        if (this.startInFlight) {
          this.whileInFlightAggregate = foldGameIntoAggregate(
            this.whileInFlightAggregate,
            prevEngine,
            gamesDelta
          );
        } else {
          this.unpersistedAggregate = foldGameIntoAggregate(
            this.unpersistedAggregate,
            prevEngine,
            gamesDelta
          );
        }
      }
    }

    this.activeSessionId = createSessionId();
    this.currentGameCounted = false;
    this.currentGamePersistedId = null;
    this.finalizedSessionId = null;
    this.syncedSessionId = null;
    this.syncedEngine = null;
    this.pendingNewGame = true;
    this.startGeneration += 1;
    this.callbacks.dispatch({ type: 'RESTART', seed });
    this.syncAfterControllerChange();
    return true;
  }

  syncAfterControllerChange(): void {
    const current = this.callbacks.getController();
    if (!this.hydrated || current.isReady) {
      return;
    }
    const engine = current.engine;
    this.callbacks.onBestScoreUpdate((previous) =>
      engine.score > previous ? engine.score : previous
    );

    const store = this.store;
    if (store === null || !this.initialized) {
      this.retryInitialize();
      return;
    }

    if (this.pendingNewGame) {
      if (this.startInFlight || this.activeSessionId === null) {
        return;
      }
      this.startInFlight = true;
      const generationAtAttempt = this.startGeneration;
      const attemptedSessionId = this.activeSessionId;
      const attemptedEngine = engine;
      const gamesToCount = this.currentGameCounted ? 0 : 1;
      const attemptedSuperseded = this.supersededPersisted;
      const attemptedAggregate = this.unpersistedAggregate;

      this.inFlightStartSessionId = attemptedSessionId;
      this.inFlightSupersededSnapshot = null;

      const attemptPromise: Promise<boolean> = store
        .startNewGame(attemptedEngine, null, gamesToCount, {
          sessionId: attemptedSessionId,
          expectedPreviousSessionId: attemptedSuperseded ? attemptedSuperseded.sessionId : null,
          supersededPersisted: attemptedSuperseded,
          unpersistedAggregate: attemptedAggregate,
        })
        .then(
          () => {
            this.startInFlight = false;
            this.inFlightStartSessionId = null;
            if (this.inFlightStartPromise === attemptPromise) {
              this.inFlightStartPromise = null;
            }

            if (this.supersededPersisted === attemptedSuperseded) {
              this.supersededPersisted = null;
            }
            this.unpersistedAggregate = this.whileInFlightAggregate;
            this.whileInFlightAggregate = EMPTY_PENDING_AGGREGATE;

            if (this.inFlightSupersededSnapshot !== null) {
              // The session written by this transaction was superseded mid-flight;
              // it now exists in SQLite with 0 accounted lines and its game counted.
              this.supersededPersisted = this.inFlightSupersededSnapshot;
              this.inFlightSupersededSnapshot = null;
            } else if (this.activeSessionId === attemptedSessionId) {
              this.currentGameCounted = true;
              this.currentGamePersistedId = attemptedSessionId;
            }

            const latestEngine = this.callbacks.getController().engine;
            const completion = resolveStartCompletion({
              attemptedEngine,
              latestEngine,
              generationAtAttempt,
              currentGeneration: this.startGeneration,
            });
            if (completion.kind === 'retry-start') {
              if (!this.disposed) {
                this.syncAfterControllerChange();
              }
              return true;
            }
            this.pendingNewGame = false;
            if (completion.kind === 'save-latest') {
              this.scheduleSessionSave(store, completion.engine, attemptedSessionId);
            } else if (completion.kind === 'finalize') {
              if (!this.disposed) {
                this.syncAfterControllerChange();
              }
            } else if (this.activeSessionId === attemptedSessionId) {
              this.syncedSessionId = attemptedSessionId;
              this.syncedEngine = attemptedEngine;
            }
            return true;
          },
          () => {
            this.startInFlight = false;
            this.inFlightStartSessionId = null;
            if (this.inFlightStartPromise === attemptPromise) {
              this.inFlightStartPromise = null;
            }
            this.unpersistedAggregate = mergeAggregates(
              this.unpersistedAggregate,
              this.whileInFlightAggregate
            );
            this.whileInFlightAggregate = EMPTY_PENDING_AGGREGATE;
            if (this.inFlightSupersededSnapshot !== null) {
              this.unpersistedAggregate = foldGameIntoAggregate(
                this.unpersistedAggregate,
                {
                  ...attemptedEngine,
                  score: this.inFlightSupersededSnapshot.score,
                  level: this.inFlightSupersededSnapshot.level,
                  totalLines: this.inFlightSupersededSnapshot.totalLines,
                },
                1
              );
              this.inFlightSupersededSnapshot = null;
            }
            this.callbacks.onWarningChange(SAVE_FAILED_WARNING);
            this.callbacks.onScheduleRetry();
            return false;
          }
        );
      this.inFlightStartPromise = attemptPromise;
      return;
    }

    if (engine.status === 'gameover') {
      const sessionId = this.activeSessionId;
      if (sessionId !== null && this.finalizedSessionId !== sessionId && !this.finalizeInFlight) {
        this.finalizeInFlight = true;
        void store
          .finalizeGameOver(engine, { sessionId })
          .then(() => {
            this.finalizeInFlight = false;
            this.finalizedSessionId = sessionId;
            if (this.currentGamePersistedId === sessionId) {
              this.currentGamePersistedId = null;
            }
          })
          .catch(() => {
            this.finalizeInFlight = false;
            this.callbacks.onWarningChange(SAVE_FAILED_WARNING);
            this.callbacks.onScheduleRetry();
          });
      }
      return;
    }

    if (this.activeSessionId !== null && this.currentGamePersistedId === this.activeSessionId) {
      this.scheduleSessionSave(store, engine, this.activeSessionId);
    }
  }

  handleAppStateChange(nextAppState: string): Promise<void> | undefined {
    const current = this.callbacks.getController();
    const store = this.store;
    const pausedEngine =
      store !== null && this.initialized
        ? getEngineToPersistOnBackground(current.engine, current.isReady, nextAppState)
        : null;
    applyAppStateChange(nextAppState, this.callbacks.dispatch);
    if (nextAppState !== 'active') {
      if (store !== null && this.initialized) {
        if (
          pausedEngine !== null &&
          this.activeSessionId !== null &&
          (this.currentGamePersistedId === this.activeSessionId ||
            this.inFlightStartSessionId === this.activeSessionId)
        ) {
          this.scheduleSessionSave(store, pausedEngine, this.activeSessionId);
        }
        return this.flushForBackground(store);
      }
      this.retryInitialize();
    }
    return undefined;
  }

  private scheduleSessionSave(store: GameSessionStore, engine: GameState, sessionId: string): void {
    if (this.syncedSessionId === sessionId && this.syncedEngine === engine) {
      return;
    }
    this.syncedSessionId = sessionId;
    this.syncedEngine = engine;
    store.scheduleSave(engine, { sessionId });
  }

  private async flushForBackground(store: GameSessionStore): Promise<void> {
    while (true) {
      const inFlight = this.inFlightStartPromise;
      if (inFlight !== null) {
        const succeeded = await inFlight;
        if (!succeeded) {
          break;
        }
        continue;
      }
      await store.flush().catch(() => undefined);
      if (this.inFlightStartPromise === null) {
        break;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.hydrated = false;
    this.initialized = false;
    void this.store?.flush().catch(() => undefined);
  }
}

export function createTestControllerHarness(seed?: number) {
  let state = createInitialControllerState(seed);
  const dispatch = (action: GameControllerAction) => {
    state = gameControllerReducer(state, action);
  };
  return {
    getController: () => state,
    dispatch,
  };
}
