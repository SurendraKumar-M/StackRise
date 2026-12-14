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

test('computeLayoutMetrics preserves the 10x20 board and fits every required viewport', () => {
  // Expected cell sizes are derived from the space left after insets and the
  // reserved chrome of the selected layout mode (see board-view-model.ts):
  // - 320x480: 456 available, compact (224 reserved) -> 226/20 = 11px cells
  // - 320x568: 544 available, compact (224 reserved) -> 314/20 = 15px cells
  // - 360x640: 600 available, regular (256 reserved) -> 338/20 = 16px cells
  // - 412x915: 847 available, regular (256 reserved), width-bound -> 28px cells
  const viewports = [
    {
      windowWidth: 320,
      windowHeight: 480,
      insetTop: 24,
      insetBottom: 0,
      layoutMode: 'compact' as const,
      cellSize: 11,
    },
    {
      windowWidth: 320,
      windowHeight: 568,
      insetTop: 24,
      insetBottom: 0,
      layoutMode: 'compact' as const,
      cellSize: 15,
    },
    {
      windowWidth: 360,
      windowHeight: 640,
      insetTop: 24,
      insetBottom: 16,
      layoutMode: 'regular' as const,
      cellSize: 16,
    },
    {
      windowWidth: 412,
      windowHeight: 915,
      insetTop: 44,
      insetBottom: 24,
      layoutMode: 'regular' as const,
      cellSize: 28,
    },
  ];

  for (const vp of viewports) {
    const metrics = computeLayoutMetrics(vp);
    const availableHeight = vp.windowHeight - vp.insetTop - vp.insetBottom;

    assert.equal(metrics.layoutMode, vp.layoutMode, `${vp.windowWidth}x${vp.windowHeight} mode`);
    assert.equal(metrics.cellSize, vp.cellSize, `${vp.windowWidth}x${vp.windowHeight} cell`);
    // The 10-column x 20-visible-row board is preserved at every size.
    assert.equal(metrics.boardWidthPx, metrics.cellSize * BOARD_WIDTH);
    assert.equal(metrics.boardHeightPx, metrics.cellSize * VISIBLE_ROWS);
    // The board plus its border and the reserved fixed chrome fits inside
    // the safe-area height; no minimum height may exceed the available space.
    assert.ok(metrics.boardHeightPx <= metrics.availableBoardHeightPx);
    assert.ok(
      metrics.boardHeightPx + metrics.reservedVerticalChromePx + 6 <= availableHeight,
      `${vp.windowWidth}x${vp.windowHeight} vertical fit`
    );
    // Horizontally, board + playfield padding, gap, preview column, and
    // border fit inside the window width.
    assert.ok(metrics.boardWidthPx <= metrics.availableBoardWidthPx);
    assert.ok(
      metrics.boardWidthPx + 24 + 12 + metrics.previewColumnWidthPx + 6 <= vp.windowWidth,
      `${vp.windowWidth}x${vp.windowHeight} horizontal fit`
    );
    // Preview pieces (widest is 4 cells + 1px gaps) fit their column padding.
    assert.ok(4 * metrics.previewCellSize + 3 <= metrics.previewColumnWidthPx - 16);
  }
});

test('computeLayoutMetrics does not enforce the old 240px board or 12px cell floors on 320x480', () => {
  const metrics = computeLayoutMetrics({
    windowWidth: 320,
    windowHeight: 480,
    insetTop: 24,
    insetBottom: 0,
  });
  // The previous Math.max(240, ...) height floor and Math.max(12, ...) cell
  // floor would overflow this viewport; the board must shrink instead,
  // while staying at a usable cell size.
  assert.ok(metrics.boardHeightPx < 240);
  assert.ok(metrics.cellSize >= 10);
});
