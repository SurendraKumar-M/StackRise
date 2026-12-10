import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_WIDTH, TOTAL_ROWS } from './constants';
import { createEmptyBoard, setCell } from './board';
import { canPlacePiece, isColliding, isGrounded } from './collision';

test('isColliding detects left wall, right wall, floor, and negative coordinates', () => {
  const board = createEmptyBoard();
  assert.equal(isColliding(board, [{ x: -1, y: 5 }]), true);
  assert.equal(isColliding(board, [{ x: BOARD_WIDTH, y: 5 }]), true);
  assert.equal(isColliding(board, [{ x: 4, y: TOTAL_ROWS }]), true);
  assert.equal(isColliding(board, [{ x: 4, y: -1 }]), true);
  assert.equal(isColliding(board, [{ x: -1, y: -1 }]), true);
});

test('isColliding detects occupied cells in both visible and hidden spawn rows', () => {
  let board = createEmptyBoard();
  board = setCell(board, 3, 1, { x: 3, y: 1 });
  board = setCell(board, 5, 15, { x: 5, y: 15 });

  assert.equal(isColliding(board, [{ x: 3, y: 1 }]), true);
  assert.equal(isColliding(board, [{ x: 5, y: 15 }]), true);
  assert.equal(
    canPlacePiece(board, [
      { x: 3, y: 0 },
      { x: 4, y: 1 },
    ]),
    true
  );
});

test('isGrounded detects floor and existing blocks below a piece', () => {
  let board = createEmptyBoard();
  assert.equal(isGrounded(board, [{ x: 4, y: TOTAL_ROWS - 1 }]), true);
  assert.equal(isGrounded(board, [{ x: 4, y: TOTAL_ROWS - 2 }]), false);

  board = setCell(board, 4, 12, { x: 4, y: 12 });
  assert.equal(isGrounded(board, [{ x: 4, y: 11 }]), true);
  assert.equal(isGrounded(board, [{ x: 5, y: 11 }]), false);
});
