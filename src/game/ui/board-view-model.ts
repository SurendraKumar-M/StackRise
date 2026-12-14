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

export type LayoutMode = 'regular' | 'compact';

export interface LayoutMetrics {
  readonly cellSize: number;
  readonly boardWidthPx: number;
  readonly boardHeightPx: number;
  readonly previewCellSize: number;
  readonly layoutMode: LayoutMode;
  readonly previewColumnWidthPx: number;
  /** Window height minus safe-area insets: the height the screen layout may use. */
  readonly availableHeightPx: number;
  /** Horizontal space left for the board after padding, gap, preview column, and border. */
  readonly availableBoardWidthPx: number;
  /** Vertical space left for the board after the fixed chrome reserved in the current mode. */
  readonly availableBoardHeightPx: number;
  /** Fixed vertical chrome (header + stats + controls + slack) reserved in the current mode. */
  readonly reservedVerticalChromePx: number;
}

export const BOARD_BORDER_CHROME_PX = 6;
export const BOARD_MAX_CELL_PX = 32;

/** Short viewports (available height below this) use the compact chrome. */
export const COMPACT_LAYOUT_MAX_AVAILABLE_HEIGHT_PX = 600;

/*
 * Fixed vertical chrome reserved by the screen layout, by mode. The regular
 * mode matches the default header (60) + stats bar (54) + controls (130)
 * heights plus slack. Compact mode matches the reduced header (52), stats
 * bar (44), and controls (112) heights used by those components when
 * `compact` is set, plus the compact playfield padding (8) and slack (8).
 * Keeping these numbers here is what lets computeLayoutMetrics guarantee
 * the board never exceeds the space actually left for it: there is no
 * minimum board height or cell size that can override available space.
 */
const REGULAR_RESERVED_VERTICAL_CHROME_PX = 256;
const COMPACT_RESERVED_VERTICAL_CHROME_PX = 224;

export function getLayoutMode(availableHeightPx: number): LayoutMode {
  return availableHeightPx < COMPACT_LAYOUT_MAX_AVAILABLE_HEIGHT_PX ? 'compact' : 'regular';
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
 *
 * The board is sized purely from the space left after safe-area insets and
 * the fixed chrome (header, stats, controls) reserved for the layout mode:
 * no minimum board height or cell size is enforced, so a short viewport
 * (for example 320x480) shrinks the cells instead of pushing the controls
 * off-screen. Touch targets live in the chrome (controls keep their height
 * in compact mode), not in the board cells, so shrinking cells on short
 * screens does not shrink the buttons the player actually taps. Viewports
 * with less than {@link COMPACT_LAYOUT_MAX_AVAILABLE_HEIGHT_PX} px of
 * available height use compact mode, which is signalled via
 * `layoutMode` so the screen can render the matching compact chrome.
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

  const availableHeightPx = Math.max(0, windowHeight - insetTop - insetBottom);
  const layoutMode = getLayoutMode(availableHeightPx);
  const reservedVerticalChromePx =
    layoutMode === 'compact'
      ? COMPACT_RESERVED_VERTICAL_CHROME_PX
      : REGULAR_RESERVED_VERTICAL_CHROME_PX;

  const availableBoardWidthPx = Math.max(
    0,
    windowWidth - horizontalPadding - sideColumnGap - previewColumnWidth - BOARD_BORDER_CHROME_PX
  );
  const availableBoardHeightPx = Math.max(
    0,
    availableHeightPx - reservedVerticalChromePx - BOARD_BORDER_CHROME_PX
  );

  const cellFromWidth = Math.floor(availableBoardWidthPx / BOARD_WIDTH);
  const cellFromHeight = Math.floor(availableBoardHeightPx / VISIBLE_ROWS);
  // Only a degenerate-viewport guard (1px) and the design cap apply; never
  // round up past the available space.
  const cellSize = Math.max(1, Math.min(BOARD_MAX_CELL_PX, cellFromWidth, cellFromHeight));

  // Preview cells scale with board cells but must also fit the preview
  // column (16px of panel padding and 1px gaps between the 4 columns).
  const previewFitCellSize = Math.floor((previewColumnWidth - 16 - 3) / 4);
  const previewCellSize = Math.max(
    1,
    Math.min(14, Math.max(8, Math.floor(cellSize * 0.6)), previewFitCellSize)
  );

  return {
    cellSize,
    boardWidthPx: cellSize * BOARD_WIDTH,
    boardHeightPx: cellSize * VISIBLE_ROWS,
    previewCellSize,
    layoutMode,
    previewColumnWidthPx: previewColumnWidth,
    availableHeightPx,
    availableBoardWidthPx,
    availableBoardHeightPx,
    reservedVerticalChromePx,
  };
}

export function isCellInHiddenSpawnRows(y: number): boolean {
  return y >= 0 && y < HIDDEN_ROWS && y < TOTAL_ROWS;
}
