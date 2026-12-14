import {
  DEFAULT_SEED,
  GameState,
  createGame,
  hardDrop,
  moveLeft,
  moveRight,
  pauseGame,
  resumeGame,
  rotateClockwise,
  softDrop,
  startGame,
  tickGravity,
} from '@/game/engine';

export type GameUiPhase = 'ready' | 'running' | 'paused' | 'gameover';

export interface GameControllerState {
  readonly isReady: boolean;
  readonly engine: GameState;
}

export type GameControllerAction =
  | { type: 'START' }
  | { type: 'HYDRATE'; engine: GameState }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'RESTART'; seed?: number }
  | { type: 'MOVE_LEFT' }
  | { type: 'MOVE_RIGHT' }
  | { type: 'ROTATE_CW' }
  | { type: 'SOFT_DROP' }
  | { type: 'HARD_DROP' }
  | { type: 'TICK_GRAVITY' };

export function createInitialControllerState(seed: number = DEFAULT_SEED): GameControllerState {
  return {
    isReady: true,
    engine: createGame(seed),
  };
}

export function getGamePhase(state: GameControllerState): GameUiPhase {
  if (state.engine.status === 'gameover') {
    return 'gameover';
  }
  if (state.isReady) {
    return 'ready';
  }
  if (state.engine.status === 'paused') {
    return 'paused';
  }
  return 'running';
}

function runEngineStep(
  engine: GameState,
  actionType: 'MOVE_LEFT' | 'MOVE_RIGHT' | 'ROTATE_CW' | 'SOFT_DROP' | 'HARD_DROP' | 'TICK_GRAVITY'
) {
  switch (actionType) {
    case 'MOVE_LEFT':
      return moveLeft(engine);
    case 'MOVE_RIGHT':
      return moveRight(engine);
    case 'ROTATE_CW':
      return rotateClockwise(engine);
    case 'SOFT_DROP':
      return softDrop(engine);
    case 'HARD_DROP':
      return hardDrop(engine);
    case 'TICK_GRAVITY':
      return tickGravity(engine);
  }
}

export function gameControllerReducer(
  state: GameControllerState,
  action: GameControllerAction
): GameControllerState {
  switch (action.type) {
    case 'START': {
      if (!state.isReady || state.engine.status === 'gameover') {
        return state;
      }
      return {
        isReady: false,
        engine: state.engine.status === 'paused' ? startGame(state.engine) : state.engine,
      };
    }
    case 'HYDRATE': {
      // Restored sessions apply only before the player has started a game;
      // a late hydration must never replace an in-progress game. The
      // restored engine is normalized to paused so gravity never resumes
      // on its own after a restart of the app.
      if (!state.isReady || action.engine.status === 'gameover') {
        return state;
      }
      const normalized =
        action.engine.status === 'running' ? pauseGame(action.engine) : action.engine;
      return { isReady: false, engine: normalized };
    }
    case 'PAUSE': {
      if (state.isReady || state.engine.status !== 'running') {
        return state;
      }
      const nextEngine = pauseGame(state.engine);
      return nextEngine === state.engine ? state : { isReady: false, engine: nextEngine };
    }
    case 'RESUME': {
      if (state.isReady || state.engine.status !== 'paused') {
        return state;
      }
      const nextEngine = resumeGame(state.engine);
      return nextEngine === state.engine ? state : { isReady: false, engine: nextEngine };
    }
    case 'RESTART': {
      return {
        isReady: false,
        engine: createGame(action.seed),
      };
    }
    case 'MOVE_LEFT':
    case 'MOVE_RIGHT':
    case 'ROTATE_CW':
    case 'SOFT_DROP':
    case 'HARD_DROP':
    case 'TICK_GRAVITY': {
      if (state.isReady || state.engine.status !== 'running') {
        return state;
      }
      const result = runEngineStep(state.engine, action.type);
      if (result.state === state.engine) {
        return state;
      }
      return { isReady: false, engine: result.state };
    }
  }
}
