import {
  ActivePiece,
  BOARD_WIDTH,
  Board,
  HIDDEN_ROWS,
  TOTAL_ROWS,
  TetrominoType,
  VISIBLE_ROWS,
  getPieceCells,
  getRotationStateCells,
  getVisibleBoard,
} from '@/game/engine';

export type VisibleCellKind = null | 'locked' | TetrominoType;

export interface LayoutMetrics {
  readonly cellSize: number;
  readonly boardWidthPx: number;
  readonly boardHeightPx: number;
  readonly previewCellSize: number;
}

/**
 * Projects the 22-row logical engine board + active piece onto the 20 visible
 * rows (omitting the 2 hidden spawn rows at indices 0..1).
 */
export function buildVisibleGrid(
  board: Board,
  activePiece: ActivePiece | null
): VisibleCellKind[][] {
  const visibleBoard = getVisibleBoard(board);
  const grid: VisibleCellKind[][] = visibleBoard.map((row) =>
    row.map((cell) => (cell === null ? null : 'locked'))
  );

  if (activePiece) {
    for (const cell of getPieceCells(activePiece)) {
      const visibleY = cell.y - HIDDEN_ROWS;
      if (visibleY >= 0 && visibleY < VISIBLE_ROWS && cell.x >= 0 && cell.x < BOARD_WIDTH) {
        grid[visibleY][cell.x] = activePiece.type;
      }
    }
  }

  return grid;
}

/**
 * Builds a compact boolean matrix for rendering a queued tetromino in the
 * next-piece preview panel.
 */
export function buildPreviewMatrix(type: TetrominoType): boolean[][] {
  const cells = getRotationStateCells(type, 0);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const cell of cells) {
    if (cell.x < minX) minX = cell.x;
    if (cell.x > maxX) maxX = cell.x;
    if (cell.y < minY) minY = cell.y;
    if (cell.y > maxY) maxY = cell.y;
  }

  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const matrix: boolean[][] = Array.from({ length: height }, () =>
    Array<boolean>(width).fill(false)
  );

  for (const cell of cells) {
    matrix[cell.y - minY][cell.x - minX] = true;
  }

  return matrix;
}

/**
 * Computes responsive board and preview dimensions so the 10x20 playfield fits
 * within the viewport without overflowing smaller Android devices.
 */
export function computeLayoutMetrics(params: {
  windowWidth: number;
  windowHeight: number;
  insetTop: number;
  insetBottom: number;
}): LayoutMetrics {
  const { windowWidth, windowHeight, insetTop, insetBottom } = params;
  const horizontalPadding = 24;
  const sideColumnGap = 12;
  const previewColumnWidth = windowWidth < 360 ? 74 : 88;
  const boardBorderChrome = 6;
  const reservedVerticalChrome = insetTop + insetBottom + 280;

  const maxBoardWidth =
    windowWidth - horizontalPadding - sideColumnGap - previewColumnWidth - boardBorderChrome;
  const maxBoardHeight = Math.max(240, windowHeight - reservedVerticalChrome - boardBorderChrome);

  const cellFromWidth = Math.floor(maxBoardWidth / BOARD_WIDTH);
  const cellFromHeight = Math.floor(maxBoardHeight / VISIBLE_ROWS);
  const cellSize = Math.max(12, Math.min(32, cellFromWidth, cellFromHeight));

  const previewCellSize = Math.max(10, Math.min(16, Math.floor(cellSize * 0.6)));

  return {
    cellSize,
    boardWidthPx: cellSize * BOARD_WIDTH,
    boardHeightPx: cellSize * VISIBLE_ROWS,
    previewCellSize,
  };
}

export function isCellInHiddenSpawnRows(y: number): boolean {
  return y >= 0 && y < HIDDEN_ROWS && y < TOTAL_ROWS;
}
