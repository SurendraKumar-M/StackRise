import { Board, Cell } from './types';
import { isInsideBoard } from './board';

export function isColliding(board: Board, cells: Cell[]): boolean {
  for (const cell of cells) {
    if (!isInsideBoard(cell.x, cell.y)) {
      return true;
    }
    if (board[cell.y][cell.x] !== null) {
      return true;
    }
  }
  return false;
}

export function canPlacePiece(board: Board, cells: Cell[]): boolean {
  return !isColliding(board, cells);
}

export function isGrounded(board: Board, cells: Cell[]): boolean {
  const below = cells.map((cell) => ({ x: cell.x, y: cell.y + 1 }));
  return !canPlacePiece(board, below);
}
