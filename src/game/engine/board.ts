import { Board, BoardCell } from './types';
import { BOARD_WIDTH, HIDDEN_ROWS, TOTAL_ROWS } from './constants';

export function createEmptyRow(): BoardCell[] {
  return Array<BoardCell>(BOARD_WIDTH).fill(null);
}

export function createEmptyBoard(): Board {
  return Array.from({ length: TOTAL_ROWS }, () => createEmptyRow());
}

export function getVisibleBoard(board: Board): Board {
  return board.slice(HIDDEN_ROWS).map((row) => row.slice());
}

export function isInsideBoard(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < BOARD_WIDTH &&
    y >= 0 &&
    y < TOTAL_ROWS
  );
}

export function getCell(board: Board, x: number, y: number): BoardCell {
  if (!isInsideBoard(x, y)) {
    return null;
  }
  return board[y][x];
}

export function setCell(board: Board, x: number, y: number, value: BoardCell): Board {
  if (!isInsideBoard(x, y)) {
    return board;
  }
  return board.map((row, rowIndex) =>
    rowIndex === y ? row.map((cell, colIndex) => (colIndex === x ? value : cell)) : row
  );
}
