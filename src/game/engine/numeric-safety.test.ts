import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createEmptyBoard, setCell } from './board';
import { createGame, lockActivePiece, spawnNextPiece } from './game-engine';
import { hardDrop, softDrop } from './movement';
import { tickGravity } from './gravity';
import { updateLevel } from './scoring';
import { ActivePiece, GameState } from './types';

const MAX = Number.MAX_SAFE_INTEGER;

function boardWithRowsFilled(rows: number[], cols: number[]): GameState['board'] {
  let board = createEmptyBoard();
  for (const y of rows) {
    for (const x of cols) {
      board = setCell(board, x, y, { x, y });
    }
  }
  return board;
}

function verticalI(originY = 0): ActivePiece {
  // I rotation 1 is a vertical bar at x-offset 2; origin x=7 lands it in col 9.
  return { id: 999001, type: 'I', rotation: 1, origin: { x: 7, y: originY } };
}

function assertAllSafe(state: GameState): void {
  assert.equal(Number.isSafeInteger(state.score), true);
  assert.equal(Number.isSafeInteger(state.totalLines), true);
  assert.equal(Number.isSafeInteger(state.level), true);
  assert.equal(Number.isSafeInteger(state.pieceCounter), true);
}

test('Tetris at MAX_SAFE-864 gains drop + line points and levels up without overflowing', () => {
  const base = createGame(7);
  const state: GameState = {
    ...base,
    board: boardWithRowsFilled([18, 19, 20, 21], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    activePiece: verticalI(0),
    score: MAX - 864,
    totalLines: 9,
    level: 1,
    status: 'running',
  };

  const result = hardDrop(state);
  assert.equal(result.ok, true);
  // Drop distance 18 -> +36 points; Tetris at level 1 -> +800. Lines 9 -> 13.
  assert.equal(result.state.score, MAX - 28);
  assert.equal(result.state.totalLines, 13);
  assert.equal(result.state.level, 2);
  assert.equal(result.state.status, 'running');
  assert.ok(result.state.activePiece);
  assertAllSafe(result.state);
});

test('hard drop that would overflow score is refused without changing state', () => {
  const base = createGame(7);
  const state: GameState = {
    ...base,
    board: boardWithRowsFilled([18, 19, 20, 21], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    activePiece: verticalI(0),
    score: MAX - 28,
    totalLines: 13,
    level: 2,
    status: 'running',
  };

  // Drop alone needs +36 points: MAX-28+36 exceeds the safe limit.
  const result = hardDrop(state);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assertAllSafe(result.state);
});

test('lock-time Tetris overflow at level 2 fails safe to game over with counters intact', () => {
  const base = createGame(7);
  const state: GameState = {
    ...base,
    board: boardWithRowsFilled([18, 19, 20, 21], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    // Already resting in the well: the next gravity tick must lock it.
    activePiece: verticalI(18),
    score: MAX - 28,
    totalLines: 13,
    level: 2,
    status: 'running',
  };

  const result = tickGravity(state);
  assert.equal(result.ok, true);
  assert.equal(result.state.status, 'gameover');
  assert.equal(result.state.activePiece, null);
  assert.equal(result.state.score, MAX - 28);
  assert.equal(result.state.totalLines, 13);
  assertAllSafe(result.state);
});

test('maximum legal drop points: exactly reaching MAX_SAFE_INTEGER succeeds, beyond is refused', () => {
  const base = createGame(7);
  const horizontalI: ActivePiece = {
    id: 999002,
    type: 'I',
    rotation: 0,
    origin: { x: 3, y: 0 },
  };
  // I horizontal cells sit at y=1; falling to the floor is distance 20 (+40).
  const atLimit: GameState = {
    ...base,
    board: createEmptyBoard(),
    activePiece: horizontalI,
    score: MAX - 40,
    status: 'running',
  };
  const okResult = hardDrop(atLimit);
  assert.equal(okResult.ok, true);
  assert.equal(okResult.state.score, MAX);
  assertAllSafe(okResult.state);

  const overLimit: GameState = { ...atLimit, score: MAX - 39 };
  const refused = hardDrop(overLimit);
  assert.equal(refused.ok, false);
  assert.equal(refused.state, overLimit);
});

test('soft drop at the safe limit is refused without changing state', () => {
  const base = createGame(7);
  const atMax: GameState = { ...base, score: MAX, status: 'running' };
  assert.ok(atMax.activePiece);
  const refused = softDrop(atMax);
  assert.equal(refused.ok, false);
  assert.equal(refused.state, atMax);

  const belowMax: GameState = { ...base, score: MAX - 1, status: 'running' };
  const accepted = softDrop(belowMax);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.state.score, MAX);
});

test('piece counter at the safe limit fails safe to game over on spawn', () => {
  const base = createGame(7);
  const exhausted: GameState = { ...base, pieceCounter: MAX, status: 'running' };
  const spawned = spawnNextPiece(exhausted);
  assert.equal(spawned.status, 'gameover');
  assert.equal(spawned.activePiece, null);
  assert.equal(spawned.pieceCounter, MAX);
  assertAllSafe(spawned);
});

test('lock line overflow near MAX_SAFE_INTEGER total lines fails safe without corrupting counters', () => {
  const base = createGame(7);
  const totalLines = MAX - 2;
  const state: GameState = {
    ...base,
    board: boardWithRowsFilled([21], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    activePiece: verticalI(18),
    score: 0,
    totalLines,
    level: updateLevel(totalLines),
    status: 'running',
  };

  const locked = lockActivePiece(state);
  assert.equal(locked.status, 'gameover');
  assert.equal(locked.activePiece, null);
  assert.equal(locked.totalLines, totalLines);
  assert.equal(locked.score, 0);
  assertAllSafe(locked);
});
