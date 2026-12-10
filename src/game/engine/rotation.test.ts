import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActivePiece, Board, RotationState, TetrominoType } from './types';
import { createEmptyBoard, setCell } from './board';
import { TETROMINO_TYPE_LIST, getPieceCells, getRotationStateCells } from './tetrominoes';
import { getKickOffsets, tryRotatePiece } from './rotation';

function makePiece(
  type: TetrominoType,
  rotation: RotationState,
  origin: { x: number; y: number }
): ActivePiece {
  return { id: 1, type, rotation, origin: { ...origin } };
}

function expectRotated(piece: ActivePiece, board: Board): ActivePiece {
  const rotated = tryRotatePiece(piece, board);
  if (!rotated) {
    throw new Error('expected rotation to succeed');
  }
  return rotated;
}

test('kick tables: I and standard pieces have five SRS offsets per state, O has one', () => {
  for (let state = 0; state < 4; state += 1) {
    assert.equal(getKickOffsets('I', state).length, 5);
    assert.equal(getKickOffsets('T', state).length, 5);
    assert.equal(getKickOffsets('S', state).length, 5);
    assert.equal(getKickOffsets('Z', state).length, 5);
    assert.equal(getKickOffsets('J', state).length, 5);
    assert.equal(getKickOffsets('L', state).length, 5);
    assert.equal(getKickOffsets('O', state).length, 1);
  }
});

test('rotation succeeds on an open board and four rotations restore original geometry for every shape', () => {
  const board = createEmptyBoard();
  for (const type of TETROMINO_TYPE_LIST) {
    const start = makePiece(type, 0, { x: 4, y: 10 });
    const startCells = getPieceCells(start);
    let current = start;
    for (let step = 1; step <= 4; step += 1) {
      current = expectRotated(current, board);
      assert.equal(current.rotation, step % 4);
      assert.deepEqual(current.origin, { x: 4, y: 10 });
    }
    assert.deepEqual(getPieceCells(current), startCells);
  }
});

test('failed rotation leaves the original piece unchanged when boxed in', () => {
  let board = createEmptyBoard();
  // Surround a T-piece so none of the 5 SRS kick positions are free.
  for (let y = 3; y <= 9; y += 1) {
    for (let x = 3; x <= 7; x += 1) {
      board = setCell(board, x, y, { x, y });
    }
  }
  const piece = makePiece('T', 0, { x: 4, y: 5 });
  for (const cell of getPieceCells(piece)) {
    board = setCell(board, cell.x, cell.y, null);
  }
  const rotated = tryRotatePiece(piece, board);
  assert.equal(rotated, null);
  assert.equal(piece.rotation, 0);
  assert.deepEqual(piece.origin, { x: 4, y: 5 });
});

test('standard SRS wall kicks work off left wall, right wall, and floor for J, L, S, T, Z', () => {
  const board = createEmptyBoard();
  for (const type of ['T', 'S', 'Z', 'J', 'L'] as const) {
    // State 1 (right-pointing) pressed against left wall at origin.x = -1 -> state 2 kicks +1 right
    const leftWallPiece = makePiece(type, 1, { x: -1, y: 10 });
    const kickedFromLeft = expectRotated(leftWallPiece, board);
    assert.equal(kickedFromLeft.rotation, 2);
    assert.equal(kickedFromLeft.origin.x, 0);

    // State 3 (left-pointing) pressed against right wall at origin.x = 8 -> state 0 kicks -1 left
    const rightWallPiece = makePiece(type, 3, { x: 8, y: 10 });
    const kickedFromRight = expectRotated(rightWallPiece, board);
    assert.equal(kickedFromRight.rotation, 0);
    assert.equal(kickedFromRight.origin.x, 7);

    // State 0 resting on the floor (y = 20 -> bottom cells at y = 21) -> state 1 kicks up (-1, -1)
    const floorPiece = makePiece(type, 0, { x: 4, y: 20 });
    const kickedFromFloor = expectRotated(floorPiece, board);
    assert.equal(kickedFromFloor.rotation, 1);
    assert.deepEqual(kickedFromFloor.origin, { x: 3, y: 19 });
  }
});

test('I-piece rotation near left wall, right wall, and floor uses the SRS I kick table', () => {
  const board = createEmptyBoard();

  // State 1 at left wall (origin.x = -2 -> col 0) rotates to state 2 and kicks +2 right
  const leftPiece = makePiece('I', 1, { x: -2, y: 5 });
  const leftRotated = expectRotated(leftPiece, board);
  assert.equal(leftRotated.rotation, 2);
  assert.equal(leftRotated.origin.x, 0);
  assert.deepEqual(
    getPieceCells(leftRotated),
    getRotationStateCells('I', 2).map((c) => ({ x: c.x, y: 5 + c.y }))
  );

  // State 3 at right wall (origin.x = 8 -> col 9) rotates to state 0 and kicks -2 left
  const rightPiece = makePiece('I', 3, { x: 8, y: 5 });
  const rightRotated = expectRotated(rightPiece, board);
  assert.equal(rightRotated.rotation, 0);
  assert.equal(rightRotated.origin.x, 6);

  // State 0 on the floor (origin.y = 20 -> row 21) rotates to state 1 and kicks (1, -2)
  const floorPiece = makePiece('I', 0, { x: 3, y: 20 });
  const floorRotated = expectRotated(floorPiece, board);
  assert.equal(floorRotated.rotation, 1);
  assert.deepEqual(floorRotated.origin, { x: 4, y: 18 });
});

test('T-piece uses deep SRS obstacle kick (0, -2) when lower positions are blocked', () => {
  // State 1 at (4, 10) -> State 2 tries (0,0), (+1,0), (+1,+1), then (0,-2).
  let kickBoard = createEmptyBoard();
  kickBoard = setCell(kickBoard, 4, 11, { x: 4, y: 11 }); // blocks (0,0)
  kickBoard = setCell(kickBoard, 7, 11, { x: 7, y: 11 }); // blocks (+1,0)
  kickBoard = setCell(kickBoard, 6, 13, { x: 6, y: 13 }); // blocks (+1,+1)
  const piece = makePiece('T', 1, { x: 4, y: 10 });
  const rotated = expectRotated(piece, kickBoard);
  assert.equal(rotated.rotation, 2);
  assert.deepEqual(rotated.origin, { x: 4, y: 8 });
});

test('O-piece rotation does not change the occupied geometry', () => {
  const board = createEmptyBoard();
  const piece = makePiece('O', 0, { x: 5, y: 5 });
  const rotated = expectRotated(piece, board);
  assert.equal(rotated.rotation, 1);
  assert.deepEqual(rotated.origin, { x: 5, y: 5 });
  assert.deepEqual(getPieceCells(rotated), getPieceCells(piece));
});
