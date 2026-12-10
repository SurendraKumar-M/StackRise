import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_WIDTH, TOTAL_ROWS } from './constants';
import { createEmptyBoard, getCell, setCell } from './board';
import { clearCompletedLines, findCompletedLines } from './line-clear';

function fillRow(board: ReturnType<typeof createEmptyBoard>, y: number) {
  let b = board;
  for (let x = 0; x < BOARD_WIDTH; x += 1) {
    b = setCell(b, x, y, { x, y });
  }
  return b;
}

test('findCompletedLines returns no lines for an empty board', () => {
  assert.deepEqual(findCompletedLines(createEmptyBoard()), []);
});

test('findCompletedLines finds a fully filled row', () => {
  const board = fillRow(createEmptyBoard(), 5);
  assert.deepEqual(findCompletedLines(board), [5]);
});

test('clearCompletedLines removes a completed row and shifts rows above downward', () => {
  const board = createEmptyBoard();
  let b = fillRow(board, 5);
  b = setCell(b, 0, 4, { x: 0, y: 4 });
  b = setCell(b, 2, 6, { x: 2, y: 6 });
  const cleared = clearCompletedLines(b, [5]);
  assert.equal(cleared.length, TOTAL_ROWS);
  assert.equal(cleared[0].length, BOARD_WIDTH);
  // Row 4 shifted downward to row 5; row 6 stayed at row 6; row 4 is now empty.
  assert.notEqual(getCell(cleared, 0, 5), null);
  assert.equal(getCell(cleared, 0, 4), null);
  assert.notEqual(getCell(cleared, 2, 6), null);
  assert.ok(cleared[0].every((cell) => cell === null));
  // Original board is not mutated.
  assert.notEqual(getCell(b, 0, 4), null);
});

test('clearCompletedLines handles 2, 3, and 4 simultaneous line clears including non-adjacent and hidden rows', () => {
  // Hidden row 1 + row 20 + row 21 cleared? Test 4-line clear (rows 18..21) with hidden row 1 block.
  let b4 = createEmptyBoard();
  b4 = setCell(b4, 3, 1, { x: 3, y: 1 });
  b4 = setCell(b4, 4, 17, { x: 4, y: 17 });
  for (let y = 18; y <= 21; y += 1) {
    b4 = fillRow(b4, y);
  }
  const completed4 = findCompletedLines(b4);
  assert.deepEqual(completed4, [18, 19, 20, 21]);
  const cleared4 = clearCompletedLines(b4, completed4);
  assert.equal(cleared4.length, TOTAL_ROWS);
  // Hidden row 1 shifted down 4 rows to row 5; row 17 shifted down 4 rows to row 21.
  assert.notEqual(getCell(cleared4, 3, 5), null);
  assert.equal(getCell(cleared4, 3, 1), null);
  assert.notEqual(getCell(cleared4, 4, 21), null);
  assert.equal(getCell(cleared4, 4, 17), null);

  // Non-adjacent double clear (rows 18 and 20) with blocks at 17, 19, 21.
  let bNonAdj = createEmptyBoard();
  bNonAdj = setCell(bNonAdj, 1, 17, { x: 1, y: 17 });
  bNonAdj = fillRow(bNonAdj, 18);
  bNonAdj = setCell(bNonAdj, 2, 19, { x: 2, y: 19 });
  bNonAdj = fillRow(bNonAdj, 20);
  bNonAdj = setCell(bNonAdj, 3, 21, { x: 3, y: 21 });
  const clearedNonAdj = clearCompletedLines(bNonAdj, findCompletedLines(bNonAdj));
  assert.notEqual(getCell(clearedNonAdj, 3, 21), null);
  assert.notEqual(getCell(clearedNonAdj, 2, 20), null);
  assert.notEqual(getCell(clearedNonAdj, 1, 19), null);
  assert.equal(getCell(clearedNonAdj, 1, 17), null);

  // Triple clear (rows 19, 20, 21).
  let b3 = createEmptyBoard();
  b3 = setCell(b3, 0, 18, { x: 0, y: 18 });
  b3 = fillRow(b3, 19);
  b3 = fillRow(b3, 20);
  b3 = fillRow(b3, 21);
  const cleared3 = clearCompletedLines(b3, findCompletedLines(b3));
  assert.notEqual(getCell(cleared3, 0, 21), null);
  assert.equal(getCell(cleared3, 0, 18), null);
});
