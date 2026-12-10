import { useCallback, useEffect, useReducer } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { DEFAULT_SEED, getGravityInterval } from '@/game/engine';
import {
  GameUiPhase,
  createInitialControllerState,
  gameControllerReducer,
  getGamePhase,
} from '@/game/hooks/game-controller';

export type { GameUiPhase };

function createRuntimeSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0 || DEFAULT_SEED;
}

export function useStackRiseGame() {
  const [controller, dispatch] = useReducer(gameControllerReducer, undefined, () =>
    createInitialControllerState(createRuntimeSeed())
  );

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
  }, [phase, gravityIntervalMs]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState !== 'active' && phase === 'running') {
        dispatch({ type: 'PAUSE' });
      }
    });
    return () => {
      subscription.remove();
    };
  }, [phase]);

  const startNewGame = useCallback(() => {
    dispatch({ type: 'START' });
  }, []);

  const pause = useCallback(() => {
    dispatch({ type: 'PAUSE' });
  }, []);

  const resume = useCallback(() => {
    dispatch({ type: 'RESUME' });
  }, []);

  const restart = useCallback(() => {
    dispatch({ type: 'RESTART', seed: createRuntimeSeed() });
  }, []);

  const handleMoveLeft = useCallback(() => {
    dispatch({ type: 'MOVE_LEFT' });
  }, []);

  const handleMoveRight = useCallback(() => {
    dispatch({ type: 'MOVE_RIGHT' });
  }, []);

  const handleRotateClockwise = useCallback(() => {
    dispatch({ type: 'ROTATE_CW' });
  }, []);

  const handleSoftDrop = useCallback(() => {
    dispatch({ type: 'SOFT_DROP' });
  }, []);

  const handleHardDrop = useCallback(() => {
    dispatch({ type: 'HARD_DROP' });
  }, []);

  return {
    phase,
    gameState: controller.engine,
    gravityIntervalMs,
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
