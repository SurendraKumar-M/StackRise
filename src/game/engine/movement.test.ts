import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, pauseGame } from './game-engine';
import { setCell } from './board';
import { GameState } from './types';
import { canPlacePiece, isGrounded } from './collision';
import { getPieceCells } from './tetrominoes';
import { moveLeft, moveRight, rotateClockwise, softDrop, hardDrop } from './movement';

function withPieceOrigin(state: GameState, x: number, y: number): GameState {
  const piece = state.activePiece;
  if (!piece) {
    throw new Error('expected an active piece');
  }
  return { ...state, activePiece: { ...piece, origin: { x, y } } };
}

test('moveLeft shifts the piece one column left', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 5, base.activePiece?.origin.y ?? 0);
  const result = moveLeft(state);
  assert.ok(result.ok);
  assert.equal(result.state.activePiece?.origin.x, 4);
});

test('moveLeft is blocked at the left wall', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 0, base.activePiece?.origin.y ?? 0);
  const result = moveLeft(state);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'blocked');
  assert.equal(result.state.activePiece?.origin.x, 0);
});

test('moveRight shifts the piece one column right', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 5, base.activePiece?.origin.y ?? 0);
  const result = moveRight(state);
  assert.ok(result.ok);
  assert.equal(result.state.activePiece?.origin.x, 6);
});

test('moveRight is blocked at the right wall', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 9, base.activePiece?.origin.y ?? 0);
  const result = moveRight(state);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'blocked');
});

test('rotateClockwise rotates the piece clockwise on an open board', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 5, 5);
  const result = rotateClockwise(state);
  assert.ok(result.ok);
  const before = state.activePiece;
  if (!before) throw new Error('expected an active piece');
  assert.equal(result.state.activePiece?.rotation, (before.rotation + 1) % 4);
  assert.deepEqual(result.state.activePiece?.origin, before.origin);
});

test('rotateClockwise is rejected when no kick position is collision-free', () => {
  const base = createGame(1);
  const piece = { id: 999, type: 'T' as const, rotation: 0 as const, origin: { x: 4, y: 5 } };
  let board = base.board;
  for (let y = 3; y <= 9; y += 1) {
    for (let x = 3; x <= 7; x += 1) {
      board = setCell(board, x, y, { x, y });
    }
  }
  for (const cell of getPieceCells(piece)) {
    board = setCell(board, cell.x, cell.y, null);
  }
  const state: GameState = { ...base, board, activePiece: piece };
  const result = rotateClockwise(state);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'invalid_rotation');
  assert.equal(result.state.activePiece?.rotation, 0);
});

test('softDrop moves the piece down one row and awards one point', () => {
  const base = createGame(1);
  const state = withPieceOrigin(base, 5, 0);
  const result = softDrop(state);
  assert.ok(result.ok);
  assert.equal(result.state.activePiece?.origin.y, 1);
  assert.equal(result.state.score, 1);
});

test('softDrop is blocked when the piece is grounded and awards no points', () => {
  const base = createGame(1);
  const state: GameState = {
    ...base,
    activePiece: { id: 999, type: 'O', rotation: 0, origin: { x: 4, y: 20 } },
  };
  const result = softDrop(state);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'blocked');
  assert.equal(result.state.score, 0);
});

test('hardDrop drops the piece to the bottom and locks it', () => {
  const base = createGame(1);
  const piece = base.activePiece;
  if (!piece) throw new Error('expected an active piece');
  // compute the drop distance
  let distance = 0;
  for (;;) {
    const candidate = { ...piece, origin: { x: piece.origin.x, y: piece.origin.y + distance + 1 } };
    if (!canPlacePiece(base.board, getPieceCells(candidate))) break;
    distance += 1;
  }
  const result = hardDrop(base);
  assert.ok(result.ok);
  assert.equal(result.state.score, distance * 2);
  // the dropped piece is locked into the board at its final position
  for (const cell of getPieceCells(piece)) {
    const finalY = cell.y + distance;
    assert.notEqual(result.state.board[finalY][cell.x], null);
  }
  // a new active piece was spawned
  assert.ok(result.state.activePiece);
});

test('hardDrop awards drop bonus plus level-multiplied line clear score', () => {
  const base = createGame(11);
  let board = base.board;
  for (let x = 2; x < 10; x += 1) {
    board = setCell(board, x, 21, { x, y: 21 });
  }
  const state: GameState = {
    ...base,
    board,
    level: 2,
    totalLines: 10,
    activePiece: { id: 999, type: 'O', rotation: 0, origin: { x: 0, y: 0 } },
  };
  const result = hardDrop(state);
  assert.ok(result.ok);
  // O drops 20 rows (40 pts) + single line clear at level 2 (200 pts) = 240 pts
  assert.equal(result.state.score, 240);
  assert.equal(result.state.totalLines, 11);
});

test('actions report blocked when paused and gameover when game is over', () => {
  const base = createGame(1);
  const paused = pauseGame(base);
  assert.equal(moveLeft(paused).reason, 'blocked');
  assert.equal(moveRight(paused).reason, 'blocked');
  assert.equal(rotateClockwise(paused).reason, 'blocked');
  assert.equal(softDrop(paused).reason, 'blocked');
  assert.equal(hardDrop(paused).reason, 'blocked');

  const over: GameState = { ...base, status: 'gameover', activePiece: null };
  assert.equal(moveLeft(over).reason, 'gameover');
  assert.equal(moveRight(over).reason, 'gameover');
  assert.equal(rotateClockwise(over).reason, 'gameover');
  assert.equal(softDrop(over).reason, 'gameover');
  assert.equal(hardDrop(over).reason, 'gameover');
});

test('isGrounded detects pieces that cannot move down', () => {
  const base = createGame(1);
  const state: GameState = {
    ...base,
    activePiece: { id: 999, type: 'O', rotation: 0, origin: { x: 4, y: 20 } },
  };
  const piece = state.activePiece;
  if (!piece) throw new Error('expected an active piece');
  assert.equal(isGrounded(base.board, getPieceCells(piece)), true);
});
