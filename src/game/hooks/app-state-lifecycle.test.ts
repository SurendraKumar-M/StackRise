import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PauseAction,
  applyAppStateChange,
  getAppStateLifecycleAction,
  getEngineToPersistOnBackground,
} from './app-state-lifecycle';
import {
  GameControllerState,
  createInitialControllerState,
  gameControllerReducer,
  getGamePhase,
} from './game-controller';

function applyTransition(state: GameControllerState, nextStatus: string): GameControllerState {
  let dispatched: PauseAction | null = null;
  applyAppStateChange(nextStatus, (action) => {
    dispatched = action;
  });
  return dispatched === null ? state : gameControllerReducer(state, dispatched);
}

function runningStateWithMovedPiece(): GameControllerState {
  const started = gameControllerReducer(createInitialControllerState(42), { type: 'START' });
  return gameControllerReducer(started, { type: 'TICK_GRAVITY' });
}

test('getAppStateLifecycleAction pauses on background/inactive and never resumes on active', () => {
  assert.deepEqual(getAppStateLifecycleAction('background'), { type: 'PAUSE' });
  assert.deepEqual(getAppStateLifecycleAction('inactive'), { type: 'PAUSE' });
  assert.deepEqual(getAppStateLifecycleAction('unknown'), { type: 'PAUSE' });
  assert.equal(getAppStateLifecycleAction('active'), null);
});

test('applyAppStateChange dispatches only for non-active transitions', () => {
  const actions: PauseAction[] = [];
  const dispatch = (action: PauseAction) => {
    actions.push(action);
  };

  assert.equal(applyAppStateChange('active', dispatch), false);
  assert.deepEqual(actions, []);

  assert.equal(applyAppStateChange('background', dispatch), true);
  assert.deepEqual(actions, [{ type: 'PAUSE' }]);
});

test('backgrounding a running game pauses it without spawning or moving the active piece', () => {
  const running = runningStateWithMovedPiece();
  const pieceBefore = running.engine.activePiece;
  const scoreBefore = running.engine.score;
  assert.ok(pieceBefore);
  assert.equal(getGamePhase(running), 'running');

  const paused = applyTransition(running, 'background');
  assert.equal(getGamePhase(paused), 'paused');
  assert.deepEqual(paused.engine.activePiece, pieceBefore);
  assert.equal(paused.engine.score, scoreBefore);
});

test('returning to the foreground does not resume gameplay', () => {
  const running = runningStateWithMovedPiece();
  const pieceBefore = running.engine.activePiece;

  let state = applyTransition(running, 'background');
  state = applyTransition(state, 'active');
  assert.equal(getGamePhase(state), 'paused');

  state = applyTransition(state, 'inactive');
  state = applyTransition(state, 'active');
  assert.equal(getGamePhase(state), 'paused');
  assert.deepEqual(state.engine.activePiece, pieceBefore);

  // Only an explicit RESUME action restarts gravity, on the same piece.
  const resumed = gameControllerReducer(state, { type: 'RESUME' });
  assert.equal(getGamePhase(resumed), 'running');
  assert.deepEqual(resumed.engine.activePiece, pieceBefore);
});

test('rapid foreground/background transitions stay paused with the same piece', () => {
  const running = runningStateWithMovedPiece();
  const pieceBefore = running.engine.activePiece;
  const scoreBefore = running.engine.score;

  let state = running;
  for (let i = 0; i < 10; i += 1) {
    state = applyTransition(state, 'background');
    state = applyTransition(state, 'inactive');
    state = applyTransition(state, 'active');
    state = applyTransition(state, 'background');
  }

  assert.equal(getGamePhase(state), 'paused');
  assert.deepEqual(state.engine.activePiece, pieceBefore);
  assert.equal(state.engine.score, scoreBefore);

  // Gravity ticks remain no-ops while paused, so no stray/duplicated
  // interval tick after resuming can advance the piece twice for one tick;
  // a single explicit tick advances it by exactly one step.
  assert.equal(gameControllerReducer(state, { type: 'TICK_GRAVITY' }), state);
  const resumed = gameControllerReducer(state, { type: 'RESUME' });
  const ticked = gameControllerReducer(resumed, { type: 'TICK_GRAVITY' });
  assert.equal(ticked.engine.activePiece?.id, pieceBefore?.id);
});

test('backgrounding while ready, paused, or gameover leaves the phase and piece unchanged', () => {
  const ready = createInitialControllerState(7);
  const readyAfterBackground = applyTransition(ready, 'background');
  assert.equal(getGamePhase(readyAfterBackground), 'ready');
  assert.equal(readyAfterBackground, ready);
  assert.equal(getGamePhase(applyTransition(readyAfterBackground, 'active')), 'ready');

  const running = runningStateWithMovedPiece();
  const paused = applyTransition(running, 'background');
  assert.equal(applyTransition(paused, 'background'), paused);
  assert.equal(applyTransition(paused, 'active'), paused);

  let gameover = gameControllerReducer(createInitialControllerState(99), { type: 'START' });
  for (let i = 0; i < 60 && getGamePhase(gameover) !== 'gameover'; i += 1) {
    gameover = gameControllerReducer(gameover, { type: 'HARD_DROP' });
  }
  assert.equal(getGamePhase(gameover), 'gameover');
  assert.equal(applyTransition(gameover, 'background'), gameover);
  assert.equal(applyTransition(gameover, 'active'), gameover);
});

test('tracked dispatch freshness: background persist sees transitions dispatched in the same tick', () => {
  // Mirrors the hook's tracked dispatch: the reducer is applied to the ref
  // synchronously at dispatch time, so a background event immediately after
  // gameplay input persists the latest accepted state with no effect lag.
  let ref = createInitialControllerState(42);
  const trackedDispatch = (action: Parameters<typeof gameControllerReducer>[1]) => {
    ref = gameControllerReducer(ref, action);
  };
  trackedDispatch({ type: 'START' });
  trackedDispatch({ type: 'MOVE_RIGHT' });
  trackedDispatch({ type: 'TICK_GRAVITY' });

  const toPersist = getEngineToPersistOnBackground(ref.engine, ref.isReady, 'background');
  assert.ok(toPersist);
  assert.equal(toPersist.status, 'paused');

  let expected = createInitialControllerState(42);
  expected = gameControllerReducer(expected, { type: 'START' });
  expected = gameControllerReducer(expected, { type: 'MOVE_RIGHT' });
  expected = gameControllerReducer(expected, { type: 'TICK_GRAVITY' });
  expected = gameControllerReducer(expected, { type: 'PAUSE' });
  assert.deepEqual(toPersist, expected.engine);
});

test('getEngineToPersistOnBackground returns the exact paused engine only for running games', () => {
  const running = runningStateWithMovedPiece();
  const pausedForSave = getEngineToPersistOnBackground(
    running.engine,
    running.isReady,
    'background'
  );

  assert.ok(pausedForSave);
  assert.equal(pausedForSave.status, 'paused');
  assert.deepEqual(pausedForSave.board, running.engine.board);
  assert.deepEqual(pausedForSave.activePiece, running.engine.activePiece);
  assert.equal(pausedForSave.score, running.engine.score);
  // The pre-transition engine is not mutated.
  assert.equal(running.engine.status, 'running');
  // And it matches what the reducer's PAUSE transition produces.
  assert.deepEqual(pausedForSave, gameControllerReducer(running, { type: 'PAUSE' }).engine);

  assert.deepEqual(
    getEngineToPersistOnBackground(running.engine, running.isReady, 'inactive'),
    pausedForSave
  );
  assert.equal(getEngineToPersistOnBackground(running.engine, running.isReady, 'active'), null);

  const ready = createInitialControllerState(5);
  assert.equal(getEngineToPersistOnBackground(ready.engine, ready.isReady, 'background'), null);

  const paused = gameControllerReducer(running, { type: 'PAUSE' });
  assert.equal(getEngineToPersistOnBackground(paused.engine, paused.isReady, 'background'), null);

  let gameover = gameControllerReducer(createInitialControllerState(99), { type: 'START' });
  for (let i = 0; i < 60 && getGamePhase(gameover) !== 'gameover'; i += 1) {
    gameover = gameControllerReducer(gameover, { type: 'HARD_DROP' });
  }
  assert.equal(
    getEngineToPersistOnBackground(gameover.engine, gameover.isReady, 'background'),
    null
  );
});
