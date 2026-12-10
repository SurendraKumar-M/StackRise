import { Board } from './types';
import { BOARD_WIDTH, TOTAL_ROWS } from './constants';
import { createEmptyRow, getCell } from './board';

export function findCompletedLines(board: Board): number[] {
  const lines: number[] = [];
  for (let y = 0; y < TOTAL_ROWS; y += 1) {
    let complete = true;
    for (let x = 0; x < BOARD_WIDTH; x += 1) {
      if (getCell(board, x, y) === null) {
        complete = false;
        break;
      }
    }
    if (complete) {
      lines.push(y);
    }
  }
  return lines;
}

export function clearCompletedLines(board: Board, lineIndices: number[]): Board {
  const cleared = new Set<number>(lineIndices);
  const kept = board.filter((_, y) => !cleared.has(y)).map((row) => row.slice());
  while (kept.length < TOTAL_ROWS) {
    kept.unshift(createEmptyRow());
  }
  return kept;
}
