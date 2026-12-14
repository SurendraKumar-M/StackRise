import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createInitialControllerState,
  gameControllerReducer,
  getGamePhase,
} from './game-controller';

test('controller starts in ready phase and ignores gameplay inputs until started', () => {
  const initial = createInitialControllerState(42);
  assert.equal(getGamePhase(initial), 'ready');

  assert.equal(gameControllerReducer(initial, { type: 'TICK_GRAVITY' }), initial);
  assert.equal(gameControllerReducer(initial, { type: 'MOVE_LEFT' }), initial);
  assert.equal(gameControllerReducer(initial, { type: 'ROTATE_CW' }), initial);
  assert.equal(gameControllerReducer(initial, { type: 'HARD_DROP' }), initial);

  const started = gameControllerReducer(initial, { type: 'START' });
  assert.equal(getGamePhase(started), 'running');
  assert.equal(started.engine.activePiece?.id, initial.engine.activePiece?.id);
});

test('pause stops gameplay inputs and resume continues the same active piece', () => {
  const started = gameControllerReducer(createInitialControllerState(42), { type: 'START' });
  const moved = gameControllerReducer(started, { type: 'TICK_GRAVITY' });
  const pieceBeforePause = moved.engine.activePiece;
  assert.ok(pieceBeforePause);

  const paused = gameControllerReducer(moved, { type: 'PAUSE' });
  assert.equal(getGamePhase(paused), 'paused');
  assert.equal(gameControllerReducer(paused, { type: 'TICK_GRAVITY' }), paused);
  assert.equal(gameControllerReducer(paused, { type: 'MOVE_RIGHT' }), paused);
  assert.equal(gameControllerReducer(paused, { type: 'SOFT_DROP' }), paused);

  const resumed = gameControllerReducer(paused, { type: 'RESUME' });
  assert.equal(getGamePhase(resumed), 'running');
  assert.deepEqual(resumed.engine.activePiece, pieceBeforePause);
});

test('gameover blocks actions and restart resets score, level, lines, board, and queue', () => {
  let state = gameControllerReducer(createInitialControllerState(99), { type: 'START' });

  for (let i = 0; i < 60 && getGamePhase(state) !== 'gameover'; i += 1) {
    state = gameControllerReducer(state, { type: 'HARD_DROP' });
  }
  assert.equal(getGamePhase(state), 'gameover');
  assert.equal(state.engine.activePiece, null);
  assert.ok(state.engine.score > 0);

  // Actions in gameover are ignored.
  assert.equal(gameControllerReducer(state, { type: 'TICK_GRAVITY' }), state);
  assert.equal(gameControllerReducer(state, { type: 'MOVE_LEFT' }), state);
  assert.equal(gameControllerReducer(state, { type: 'START' }), state);
  assert.equal(gameControllerReducer(state, { type: 'PAUSE' }), state);

  const restarted = gameControllerReducer(state, { type: 'RESTART', seed: 123 });
  assert.equal(getGamePhase(restarted), 'running');
  assert.equal(restarted.engine.score, 0);
  assert.equal(restarted.engine.level, 1);
  assert.equal(restarted.engine.totalLines, 0);
  assert.equal(restarted.engine.nextQueue.length, 3);
  assert.ok(restarted.engine.activePiece);
});

test('HYDRATE restores a saved running game as paused with identical progress', () => {
  let saved = gameControllerReducer(createInitialControllerState(42), { type: 'START' });
  saved = gameControllerReducer(saved, { type: 'TICK_GRAVITY' });
  saved = gameControllerReducer(saved, { type: 'MOVE_RIGHT' });
  assert.equal(getGamePhase(saved), 'running');

  const fresh = createInitialControllerState(7);
  const hydrated = gameControllerReducer(fresh, { type: 'HYDRATE', engine: saved.engine });

  assert.equal(getGamePhase(hydrated), 'paused');
  assert.equal(hydrated.engine.status, 'paused');
  assert.deepEqual(hydrated.engine.board, saved.engine.board);
  assert.deepEqual(hydrated.engine.activePiece, saved.engine.activePiece);
  assert.deepEqual(hydrated.engine.nextQueue, saved.engine.nextQueue);
  assert.deepEqual(hydrated.engine.remainingBag, saved.engine.remainingBag);
  assert.deepEqual(hydrated.engine.rng, saved.engine.rng);
  assert.equal(hydrated.engine.score, saved.engine.score);
  assert.equal(hydrated.engine.totalLines, saved.engine.totalLines);
  assert.equal(hydrated.engine.pieceCounter, saved.engine.pieceCounter);

  // Gravity stays off until an explicit RESUME, which keeps the same piece.
  assert.equal(gameControllerReducer(hydrated, { type: 'TICK_GRAVITY' }), hydrated);
  const resumed = gameControllerReducer(hydrated, { type: 'RESUME' });
  assert.equal(getGamePhase(resumed), 'running');
  assert.deepEqual(resumed.engine.activePiece, saved.engine.activePiece);
});

test('HYDRATE is ignored after play has started and for gameover engines', () => {
  const started = gameControllerReducer(createInitialControllerState(42), { type: 'START' });
  const other = gameControllerReducer(createInitialControllerState(9), { type: 'START' });
  assert.equal(gameControllerReducer(started, { type: 'HYDRATE', engine: other.engine }), started);

  let gameover = gameControllerReducer(createInitialControllerState(99), { type: 'START' });
  for (let i = 0; i < 60 && getGamePhase(gameover) !== 'gameover'; i += 1) {
    gameover = gameControllerReducer(gameover, { type: 'HARD_DROP' });
  }
  const fresh = createInitialControllerState(3);
  assert.equal(gameControllerReducer(fresh, { type: 'HYDRATE', engine: gameover.engine }), fresh);
});
