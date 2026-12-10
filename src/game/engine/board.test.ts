import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_WIDTH, HIDDEN_ROWS, TOTAL_ROWS, VISIBLE_ROWS } from './constants';
import {
  createEmptyBoard,
  createEmptyRow,
  getCell,
  getVisibleBoard,
  isInsideBoard,
  setCell,
} from './board';

test('the board model exposes 10 columns, 20 visible rows and 22 logical rows', () => {
  assert.equal(BOARD_WIDTH, 10);
  assert.equal(VISIBLE_ROWS, 20);
  assert.equal(HIDDEN_ROWS, 2);
  assert.equal(TOTAL_ROWS, VISIBLE_ROWS + HIDDEN_ROWS);
});

test('createEmptyBoard creates a 22 x 10 board of null cells', () => {
  const board = createEmptyBoard();
  assert.equal(board.length, TOTAL_ROWS);
  for (const row of board) {
    assert.equal(row.length, BOARD_WIDTH);
    assert.ok(row.every((cell) => cell === null));
  }
});

test('createEmptyRow creates a row of null cells', () => {
  const row = createEmptyRow();
  assert.equal(row.length, BOARD_WIDTH);
  assert.ok(row.every((cell) => cell === null));
});

test('isInsideBoard enforces the board boundaries', () => {
  assert.equal(isInsideBoard(0, 0), true);
  assert.equal(isInsideBoard(BOARD_WIDTH - 1, TOTAL_ROWS - 1), true);
  assert.equal(isInsideBoard(BOARD_WIDTH, 0), false);
  assert.equal(isInsideBoard(-1, 0), false);
  assert.equal(isInsideBoard(0, TOTAL_ROWS), false);
  assert.equal(isInsideBoard(0, -1), false);
  assert.equal(isInsideBoard(1.5, 0), false);
  assert.equal(isInsideBoard(0, Number.NaN), false);
});

test('getVisibleBoard projects the 20 visible rows without hidden rows and does not mutate the logical board', () => {
  let board = createEmptyBoard();
  const hiddenCell = { x: 4, y: 1 };
  const topVisibleCell = { x: 3, y: HIDDEN_ROWS };
  const bottomVisibleCell = { x: 9, y: TOTAL_ROWS - 1 };
  board = setCell(board, hiddenCell.x, hiddenCell.y, hiddenCell);
  board = setCell(board, topVisibleCell.x, topVisibleCell.y, topVisibleCell);
  board = setCell(board, bottomVisibleCell.x, bottomVisibleCell.y, bottomVisibleCell);

  const visible = getVisibleBoard(board);
  assert.equal(visible.length, VISIBLE_ROWS);
  assert.equal(visible[0].length, BOARD_WIDTH);
  assert.deepEqual(visible[0][3], topVisibleCell);
  assert.deepEqual(visible[VISIBLE_ROWS - 1][9], bottomVisibleCell);
  assert.equal(visible[1][4], null);

  // Mutating the projected board does not affect the logical board.
  visible[0][0] = { x: 0, y: 0 };
  assert.equal(getCell(board, 0, HIDDEN_ROWS), null);
});

test('getCell returns null for unset cells and null outside the board', () => {
  const board = createEmptyBoard();
  assert.equal(getCell(board, 0, 0), null);
  assert.equal(getCell(board, -1, 0), null);
  assert.equal(getCell(board, 0, TOTAL_ROWS), null);
});

test('setCell stores a cell and does not mutate the original board', () => {
  const board = createEmptyBoard();
  const cell = { x: 3, y: 4 };
  const next = setCell(board, 3, 4, cell);
  assert.equal(getCell(next, 3, 4), cell);
  assert.equal(getCell(board, 3, 4), null);
});

test('setCell is a no-op outside the board', () => {
  const board = createEmptyBoard();
  const cell = { x: -1, y: 0 };
  assert.equal(setCell(board, -1, 0, cell), board);
});
