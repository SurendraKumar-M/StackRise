import { GameState, pauseGame } from '@/game/engine';

import type { GameControllerAction } from './game-controller';

export type PauseAction = Extract<GameControllerAction, { type: 'PAUSE' }>;

/**
 * Maps an AppState transition to a controller action.
 *
 * Any status other than `'active'` (for example `'background'` or
 * `'inactive'`) pauses gameplay. Returning to `'active'` intentionally
 * produces no action: foregrounding must never resume a game on its own;
 * only an explicit user Resume may do that.
 *
 * The returned PAUSE action is dispatched unconditionally (rather than
 * checking the current phase here) because the controller reducer already
 * treats PAUSE as a no-op unless the game is running. That keeps this
 * mapping free of stale phase closures and makes repeated background events
 * during rapid foreground/background transitions idempotent.
 */
export function getAppStateLifecycleAction(nextStatus: string): PauseAction | null {
  return nextStatus === 'active' ? null : { type: 'PAUSE' };
}

/**
 * Dispatches the lifecycle action for an AppState transition, if any.
 * Returns whether an action was dispatched.
 */
export function applyAppStateChange(
  nextStatus: string,
  dispatch: (action: PauseAction) => void
): boolean {
  const action = getAppStateLifecycleAction(nextStatus);
  if (action === null) {
    return false;
  }
  dispatch(action);
  return true;
}

/**
 * The exact engine state to persist for a background transition, computed
 * synchronously from the pre-transition controller state. Mirrors the
 * reducer's PAUSE guard (not ready, currently running): the returned state
 * is the paused engine the reducer will produce, so the hook can enqueue
 * this snapshot deterministically before flushing — without relying on
 * passive-effect or timer ordering. Returns null when there is nothing new
 * to persist (foregrounding, already paused/ready/gameover).
 */
export function getEngineToPersistOnBackground(
  engine: GameState,
  isReady: boolean,
  nextStatus: string
): GameState | null {
  if (nextStatus === 'active' || isReady || engine.status !== 'running') {
    return null;
  }
  return pauseGame(engine);
}
