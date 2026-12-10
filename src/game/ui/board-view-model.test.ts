import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOARD_WIDTH, TETROMINO_TYPE_LIST, VISIBLE_ROWS, createGame, setCell } from '@/game/engine';
import { buildPreviewMatrix, buildVisibleGrid, computeLayoutMetrics } from './board-view-model';

test('buildVisibleGrid projects 20x10 visible rows, omits hidden spawn rows, and shows active piece type', () => {
  const base = createGame(1);
  // Put a locked cell in hidden row 1 (must not appear) and visible row 21 (row 19 of visible grid).
  let board = setCell(base.board, 0, 1, { x: 0, y: 1 });
  board = setCell(board, 9, 21, { x: 9, y: 21 });

  const piece = { id: 99, type: 'T' as const, rotation: 0 as const, origin: { x: 4, y: 5 } };
  const grid = buildVisibleGrid(board, piece);

  assert.equal(grid.length, VISIBLE_ROWS);
  assert.equal(grid[0].length, BOARD_WIDTH);
  assert.equal(grid[0][0], null);
  assert.equal(grid[VISIBLE_ROWS - 1][9], 'locked');

  // T at origin (4, 5) has top cell at (5, 5) -> visible row 3, col 5.
  assert.equal(grid[3][5], 'T');
  assert.equal(grid[4][4], 'T');
  assert.equal(grid[4][5], 'T');
  assert.equal(grid[4][6], 'T');
});

test('buildPreviewMatrix creates a non-empty compact matrix with 4 filled cells for every tetromino', () => {
  for (const type of TETROMINO_TYPE_LIST) {
    const matrix = buildPreviewMatrix(type);
    const filledCount = matrix.flat().filter(Boolean).length;
    assert.equal(filledCount, 4);
  }
});

test('computeLayoutMetrics fits small and standard Android viewports without overflow', () => {
  const viewports = [
    { windowWidth: 320, windowHeight: 568, insetTop: 24, insetBottom: 0 },
    { windowWidth: 360, windowHeight: 640, insetTop: 24, insetBottom: 16 },
    { windowWidth: 412, windowHeight: 915, insetTop: 44, insetBottom: 24 },
  ];

  for (const vp of viewports) {
    const metrics = computeLayoutMetrics(vp);
    assert.ok(metrics.cellSize >= 12);
    assert.ok(metrics.boardWidthPx < vp.windowWidth);
    assert.ok(metrics.boardHeightPx < vp.windowHeight - vp.insetTop - vp.insetBottom);
  }
});
