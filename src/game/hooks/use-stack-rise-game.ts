import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { DEFAULT_SEED, getGravityInterval } from '@/game/engine';
import { applyAppStateChange } from '@/game/hooks/app-state-lifecycle';
import {
  GameControllerAction,
  GameControllerState,
  GameUiPhase,
  createInitialControllerState,
  gameControllerReducer,
  getGamePhase,
} from '@/game/hooks/game-controller';
import { StackRisePersistenceCoordinator } from '@/game/hooks/stack-rise-persistence-coordinator';
import { GameSessionStore, LazyStoreLoader, getStackRiseDatabase } from '@/game/persistence';

export type { GameUiPhase };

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
  // before React commits, so AppState background handling and persistence
  // reconciliation always read the latest accepted state.
  const dispatch = useCallback((action: GameControllerAction) => {
    controllerRef.current = gameControllerReducer(controllerRef.current, action);
    dispatchReact(action);
  }, []);

  const [isHydrating, setIsHydrating] = useState(true);
  const [bestScore, setBestScore] = useState(0);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      return;
    }
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      setSyncNonce((previous) => previous + 1);
    }, STORE_RETRY_DELAY_MS);
  }, []);

  const coordinatorRef = useRef<StackRisePersistenceCoordinator | null>(null);
  const getCoordinator = useCallback((): StackRisePersistenceCoordinator => {
    if (coordinatorRef.current === null) {
      const loader = new LazyStoreLoader(async () => {
        const db = await getStackRiseDatabase();
        return new GameSessionStore(db);
      });
      coordinatorRef.current = new StackRisePersistenceCoordinator({
        loader,
        getController: () => controllerRef.current,
        dispatch,
        onBestScoreUpdate: (updater) => setBestScore(updater),
        onWarningChange: (warning) => setPersistenceWarning(warning),
        onRequestSync: () => setSyncNonce((previous) => previous + 1),
        onScheduleRetry: scheduleRetry,
        onHydrationFinished: () => setIsHydrating(false),
      });
    }
    return coordinatorRef.current;
  }, [dispatch, scheduleRetry]);

  useEffect(() => {
    const coordinator = getCoordinator();
    void coordinator.initializeOnMount();
    return () => {
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      coordinator.dispose();
    };
  }, [getCoordinator]);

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

  useEffect(() => {
    getCoordinator().syncAfterControllerChange();
  }, [controller, phase, syncNonce, getCoordinator]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      void getCoordinator().handleAppStateChange(nextAppState);
    });
    const currentAppState: string | null | undefined = AppState.currentState;
    if (currentAppState !== null && currentAppState !== undefined) {
      applyAppStateChange(currentAppState, dispatch);
    }
    return () => {
      subscription.remove();
    };
  }, [dispatch, getCoordinator]);

  const startNewGame = useCallback(() => {
    getCoordinator().startNewGame();
  }, [getCoordinator]);

  const pause = useCallback(() => {
    dispatch({ type: 'PAUSE' });
  }, [dispatch]);

  const resume = useCallback(() => {
    dispatch({ type: 'RESUME' });
  }, [dispatch]);

  const restart = useCallback(() => {
    getCoordinator().restart(createRuntimeSeed());
  }, [getCoordinator]);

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
