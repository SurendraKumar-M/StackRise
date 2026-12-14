import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { DEFAULT_SEED, GameState, getGravityInterval } from '@/game/engine';
import {
  applyAppStateChange,
  getEngineToPersistOnBackground,
} from '@/game/hooks/app-state-lifecycle';
import {
  GameControllerAction,
  GameControllerState,
  GameUiPhase,
  createInitialControllerState,
  gameControllerReducer,
  getGamePhase,
} from '@/game/hooks/game-controller';
import {
  GameSessionStore,
  LazyStoreLoader,
  getStackRiseDatabase,
  resolveStartCompletion,
} from '@/game/persistence';

export type { GameUiPhase };

const SAVE_FAILED_WARNING = 'Could not save progress. Your current game is still playable.';
const RESTORE_FAILED_WARNING =
  'Your saved game could not be restored. Starting fresh — your stats were kept.';
const UNSUPPORTED_SNAPSHOT_WARNING =
  'Your saved game uses a newer format and could not be restored. Starting fresh — your stats were kept.';
const STORAGE_UNAVAILABLE_WARNING =
  'Local storage is unavailable. Progress will not be saved this session.';
const STORE_RETRY_DELAY_MS = 800;

function createRuntimeSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0 || DEFAULT_SEED;
}

export function useStackRiseGame() {
  const [controller, dispatchReact] = useReducer(gameControllerReducer, undefined, () =>
    createInitialControllerState(createRuntimeSeed())
  );
  const controllerRef = useRef<GameControllerState>(controller);
  // Tracked dispatch: applies the pure reducer to the ref synchronously
  // before React commits, so background handling always reads the latest
  // accepted state without depending on a passive effect (or mutating
  // during render). React re-runs the same pure reducer for the state
  // update, producing the identical next state.
  const dispatch = useCallback((action: GameControllerAction) => {
    controllerRef.current = gameControllerReducer(controllerRef.current, action);
    dispatchReact(action);
  }, []);
  const [isHydrating, setIsHydrating] = useState(true);
  const [bestScore, setBestScore] = useState(0);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const mountedRef = useRef(true);
  const storeRef = useRef<GameSessionStore | null>(null);
  const initializedRef = useRef(false);
  const hydratedRef = useRef(false);
  const pendingNewGameRef = useRef(false);
  const previousEngineForNewGameRef = useRef<GameState | null>(null);
  const sessionActiveRef = useRef(false);
  const finalizedRef = useRef(false);
  const startInFlightRef = useRef(false);
  const finalizeInFlightRef = useRef(false);
  const startGenerationRef = useRef(0);
  // Genuinely started games whose games_played accounting has not yet been
  // persisted (starts issued while storage was unavailable or superseded
  // before their write landed). Each start/restart wrapper increments it;
  // a successful startNewGame attempt subtracts exactly what it counted.
  const uncountedStartsRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const showSaveWarning = useCallback(() => {
    if (mountedRef.current) {
      setPersistenceWarning(SAVE_FAILED_WARNING);
    }
  }, []);

  const scheduleRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      return;
    }
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (mountedRef.current) {
        setRetryNonce((previous) => previous + 1);
      }
    }, STORE_RETRY_DELAY_MS);
  }, []);

  // Opens the database through a lazy loader: concurrent callers share one
  // attempt, and a failure clears the in-flight promise so the next
  // transition retries initialization instead of leaving storage dead.
  const loaderRef = useRef<LazyStoreLoader | null>(null);
  if (loaderRef.current === null) {
    loaderRef.current = new LazyStoreLoader(async () => {
      const db = await getStackRiseDatabase();
      const store = new GameSessionStore(db);
      store.onSaveError = () => {
        if (mountedRef.current) {
          setPersistenceWarning(SAVE_FAILED_WARNING);
        }
      };
      store.onSaveSuccess = () => {
        if (mountedRef.current) {
          setPersistenceWarning(null);
        }
      };
      return store;
    });
  }

  /**
   * Ensures the store exists and its initial load has completed exactly
   * once (stats + snapshot + HYDRATE dispatch). Returns null when storage
   * cannot be opened yet; callers retry on later transitions. Throws only
   * when the initial load itself fails after a successful open.
   */
  const initializeStore = useCallback(async (): Promise<GameSessionStore | null> => {
    const loader = loaderRef.current;
    if (loader === null) {
      return null;
    }
    const store = await loader.ensure();
    if (store === null || initializedRef.current) {
      return store;
    }
    const result = await store.loadInitial();
    if (!mountedRef.current) {
      return store;
    }
    initializedRef.current = true;
    storeRef.current = store;
    setBestScore(result.stats.highScore);
    if (result.snapshot !== null) {
      sessionActiveRef.current = true;
      dispatch({ type: 'HYDRATE', engine: result.snapshot.gameState });
    } else if (result.recovery === 'corrupt-snapshot') {
      setPersistenceWarning(RESTORE_FAILED_WARNING);
    } else if (result.recovery === 'unsupported-snapshot') {
      setPersistenceWarning(UNSUPPORTED_SNAPSHOT_WARNING);
    }
    return store;
  }, [dispatch]);

  const retryInitialize = useCallback(() => {
    void initializeStore()
      .then((store) => {
        if (store !== null && mountedRef.current) {
          setRetryNonce((previous) => previous + 1);
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setPersistenceWarning(STORAGE_UNAVAILABLE_WARNING);
        }
      });
  }, [initializeStore]);

  // Hydration runs once on mount. Until it completes, autosave is gated off
  // so the initial default state can never overwrite a saved game, and
  // start/restart actions are ignored. A storage failure leaves the fresh
  // Ready state playable with a non-blocking warning; later transitions
  // retry initialization through the autosave effect.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const store = await initializeStore();
        if (!cancelled && store === null) {
          setPersistenceWarning(STORAGE_UNAVAILABLE_WARNING);
        }
      } catch {
        if (!cancelled) {
          setPersistenceWarning(STORAGE_UNAVAILABLE_WARNING);
        }
      } finally {
        if (!cancelled) {
          hydratedRef.current = true;
          setIsHydrating(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      hydratedRef.current = false;
      initializedRef.current = false;
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      void storeRef.current?.flush().catch(() => undefined);
    };
  }, [initializeStore, dispatch]);

  const phase = getGamePhase(controller);
  const gravityIntervalMs = getGravityInterval(controller.engine.level);

  useEffect(() => {
    if (phase !== 'running') {
      return;
    }
    const timerId = setInterval(() => {
      dispatch({ type: 'TICK_GRAVITY' });
    }, gravityIntervalMs);

    return () => {
      clearInterval(timerId);
    };
  }, [phase, gravityIntervalMs, dispatch]);

  // Autosave after every accepted engine transition. Pending/finalize
  // state advances only after the store confirms success; failures keep
  // the operation pending and schedule a bounded retry, so games_played
  // and final credits are never lost or double-counted (each store
  // operation is a single transaction).
  useEffect(() => {
    if (!hydratedRef.current || phase === 'ready') {
      return;
    }
    const engine = controller.engine;
    setBestScore((previous) => (engine.score > previous ? engine.score : previous));

    const store = storeRef.current;
    if (store === null || !initializedRef.current) {
      retryInitialize();
      return;
    }

    // Pending new-game accounting resolves before game-over finalization:
    // a game that started (and even ended) while initialization/start was
    // pending must be counted and credited by startNewGame first, and only
    // then finalized. Transitions accepted while a start is in flight are
    // reconciled on completion (see resolveStartCompletion).
    if (pendingNewGameRef.current) {
      if (!startInFlightRef.current) {
        startInFlightRef.current = true;
        const generationAtAttempt = startGenerationRef.current;
        const owedAtAttempt = uncountedStartsRef.current;
        const previous = previousEngineForNewGameRef.current;
        void store
          .startNewGame(engine, previous, owedAtAttempt)
          .then(() => {
            startInFlightRef.current = false;
            uncountedStartsRef.current -= owedAtAttempt;
            const completion = resolveStartCompletion({
              attemptedEngine: engine,
              latestEngine: controllerRef.current.engine,
              generationAtAttempt,
              currentGeneration: startGenerationRef.current,
            });
            if (completion.kind === 'retry-start') {
              setRetryNonce((previousNonce) => previousNonce + 1);
              return;
            }
            pendingNewGameRef.current = false;
            previousEngineForNewGameRef.current = null;
            sessionActiveRef.current = true;
            finalizedRef.current = false;
            if (completion.kind === 'save-latest') {
              store.scheduleSave(completion.engine);
            } else if (completion.kind === 'finalize') {
              setRetryNonce((previousNonce) => previousNonce + 1);
            }
          })
          .catch(() => {
            startInFlightRef.current = false;
            showSaveWarning();
            scheduleRetry();
          });
      }
      return;
    }

    if (engine.status === 'gameover') {
      if (!finalizedRef.current && !finalizeInFlightRef.current) {
        finalizeInFlightRef.current = true;
        void store
          .finalizeGameOver(engine)
          .then(() => {
            finalizedRef.current = true;
            finalizeInFlightRef.current = false;
            sessionActiveRef.current = false;
          })
          .catch(() => {
            finalizeInFlightRef.current = false;
            showSaveWarning();
            scheduleRetry();
          });
      }
      return;
    }

    if (sessionActiveRef.current) {
      store.scheduleSave(engine);
    }
  }, [controller, phase, retryNonce, retryInitialize, scheduleRetry, showSaveWarning]);

  // Subscribe exactly once for the lifetime of the hook. The handler must
  // not close over `phase`: re-subscribing on every phase change leaves a
  // gap where a background event can be missed, and a captured phase can go
  // stale during rapid foreground/background transitions. Instead, every
  // non-'active' transition dispatches PAUSE and the reducer no-ops it
  // unless the game is actually running (see app-state-lifecycle.ts).
  // Returning to 'active' dispatches nothing, so foregrounding never
  // resumes gameplay or spawns a piece. On backgrounding, the exact paused
  // snapshot is computed synchronously from the pre-transition state,
  // enqueued with the store, and only then flushed — no reliance on
  // passive-effect or timer ordering.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      const store = storeRef.current;
      // Enqueue the exact paused snapshot even while a new-game start is
      // pending: the store queue orders it after any in-flight start, and
      // the start's own reconciliation covers the remaining cases. The
      // flush below therefore waits for the latest accepted state.
      const pausedEngine =
        store !== null && initializedRef.current
          ? getEngineToPersistOnBackground(
              controllerRef.current.engine,
              controllerRef.current.isReady,
              nextAppState
            )
          : null;
      applyAppStateChange(nextAppState, dispatch);
      if (nextAppState !== 'active') {
        if (store !== null && initializedRef.current) {
          if (pausedEngine !== null) {
            store.scheduleSave(pausedEngine);
          }
          void store.flush().catch(() => undefined);
        } else {
          retryInitialize();
        }
      }
    });
    // Cover mounting while the app is already backgrounded/inactive.
    const currentAppState: string | null | undefined = AppState.currentState;
    if (currentAppState !== null && currentAppState !== undefined) {
      applyAppStateChange(currentAppState, dispatch);
    }
    return () => {
      subscription.remove();
    };
  }, [retryInitialize, dispatch]);

  const startNewGame = useCallback(() => {
    if (!hydratedRef.current) {
      return;
    }
    pendingNewGameRef.current = true;
    previousEngineForNewGameRef.current = null;
    startGenerationRef.current += 1;
    uncountedStartsRef.current += 1;
    dispatch({ type: 'START' });
  }, [dispatch]);

  const pause = useCallback(() => {
    dispatch({ type: 'PAUSE' });
  }, [dispatch]);

  const resume = useCallback(() => {
    dispatch({ type: 'RESUME' });
  }, [dispatch]);

  const restart = useCallback(() => {
    if (!hydratedRef.current) {
      return;
    }
    // Capture the superseded game independently of sessionActiveRef: a
    // game played while storage was unavailable (or its start still in
    // flight) has no persisted session yet, but its score/lines must still
    // be credited when the restart's accounting eventually lands. Any
    // already-started game (not the Ready placeholder) is captured; if it
    // was already finalized, the store-side delta against persisted
    // accounting is zero, so this cannot double-count.
    previousEngineForNewGameRef.current = controllerRef.current.isReady
      ? null
      : controllerRef.current.engine;
    pendingNewGameRef.current = true;
    startGenerationRef.current += 1;
    uncountedStartsRef.current += 1;
    dispatch({ type: 'RESTART', seed: createRuntimeSeed() });
  }, [dispatch]);

  const handleMoveLeft = useCallback(() => {
    dispatch({ type: 'MOVE_LEFT' });
  }, [dispatch]);

  const handleMoveRight = useCallback(() => {
    dispatch({ type: 'MOVE_RIGHT' });
  }, [dispatch]);

  const handleRotateClockwise = useCallback(() => {
    dispatch({ type: 'ROTATE_CW' });
  }, [dispatch]);

  const handleSoftDrop = useCallback(() => {
    dispatch({ type: 'SOFT_DROP' });
  }, [dispatch]);

  const handleHardDrop = useCallback(() => {
    dispatch({ type: 'HARD_DROP' });
  }, [dispatch]);

  return {
    phase,
    gameState: controller.engine,
    gravityIntervalMs,
    isHydrating,
    bestScore,
    persistenceWarning,
    startNewGame,
    pause,
    resume,
    restart,
    moveLeft: handleMoveLeft,
    moveRight: handleMoveRight,
    rotateClockwise: handleRotateClockwise,
    softDrop: handleSoftDrop,
    hardDrop: handleHardDrop,
  };
}
