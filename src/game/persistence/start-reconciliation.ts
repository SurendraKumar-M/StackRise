import type { GameState } from '@/game/engine';

export type StartCompletion =
  | { readonly kind: 'idle' }
  | { readonly kind: 'save-latest'; readonly engine: GameState }
  | { readonly kind: 'retry-start' }
  | { readonly kind: 'finalize'; readonly engine: GameState };

/**
 * Decides what the hook must do after a `startNewGame` write succeeds, given
 * the engine state captured when the attempt began and the latest accepted
 * controller state now:
 *
 * - A newer start/restart request arrived meanwhile (`generation` moved on):
 *   keep the new-game pending and retry the start with the latest state.
 * - The latest state reached game over while the start was in flight:
 *   the start must resolve first (accounting), then finalize that game.
 * - Gameplay moved on while the start was writing: persist the latest
 *   accepted state so no accepted transition is lost.
 * - Nothing changed: the start write already persisted the latest state.
 */
export function resolveStartCompletion(args: {
  readonly attemptedEngine: GameState;
  readonly latestEngine: GameState;
  readonly generationAtAttempt: number;
  readonly currentGeneration: number;
}): StartCompletion {
  if (args.generationAtAttempt !== args.currentGeneration) {
    return { kind: 'retry-start' };
  }
  if (args.latestEngine.status === 'gameover') {
    return { kind: 'finalize', engine: args.latestEngine };
  }
  if (args.latestEngine !== args.attemptedEngine) {
    return { kind: 'save-latest', engine: args.latestEngine };
  }
  return { kind: 'idle' };
}
