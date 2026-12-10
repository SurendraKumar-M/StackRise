import { O_SPAWN_ORIGIN, SPAWN_ORIGIN } from './constants';
import { ActivePiece, Cell, Point, TetrominoType } from './types';

export interface TetrominoDefinition {
  readonly type: TetrominoType;
  /**
   * Four rotation states. Each state's cells are relative to the bounding-box
   * origin and each state contains exactly four unique cells.
   */
  readonly states: readonly (readonly Readonly<Cell>[])[];
}

const BASE_CELLS: Record<TetrominoType, Cell[]> = {
  I: [
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
  ],
  O: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ],
  T: [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ],
  S: [
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ],
  Z: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ],
  J: [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ],
  L: [
    { x: 2, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ],
};

const GRID_SIZE: Record<TetrominoType, number> = {
  I: 4,
  O: 2,
  T: 3,
  S: 3,
  Z: 3,
  J: 3,
  L: 3,
};

const TETROMINO_TYPES: TetrominoType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

function copyCells(cells: readonly Readonly<Cell>[]): Cell[] {
  return cells.map((cell) => ({ x: cell.x, y: cell.y }));
}

function freezeStates(states: Cell[][]): readonly (readonly Readonly<Cell>[])[] {
  return Object.freeze(
    states.map((state) =>
      Object.freeze(state.map((cell) => Object.freeze({ x: cell.x, y: cell.y })))
    )
  );
}

/**
 * Rotates cell coordinates 90 degrees clockwise in screen coordinates
 * (x right, y down). When `gridSize` is provided (e.g. 3 for 3x3 SRS boxes or
 * 4 for the 4x4 I-piece box), rotation is centered in `[0, gridSize - 1]`.
 */
export function rotateCellsClockwise(cells: readonly Readonly<Cell>[], gridSize?: number): Cell[] {
  if (gridSize !== undefined) {
    return cells.map((cell) => ({ x: gridSize - 1 - cell.y, y: cell.x }));
  }
  return cells.map((cell) => ({ x: -cell.y, y: cell.x }));
}

function buildStates(base: Cell[], gridSize: number, preserveGeometry: boolean): Cell[][] {
  if (preserveGeometry) {
    // The O piece is invariant under 90 degree rotations.
    return [copyCells(base), copyCells(base), copyCells(base), copyCells(base)];
  }
  const states: Cell[][] = [copyCells(base)];
  for (let i = 1; i < 4; i += 1) {
    states.push(rotateCellsClockwise(states[i - 1], gridSize));
  }
  return states;
}

function defineTetromino(
  type: TetrominoType,
  base: Cell[],
  preserveGeometry: boolean
): TetrominoDefinition {
  return Object.freeze({
    type,
    states: freezeStates(buildStates(base, GRID_SIZE[type], preserveGeometry)),
  });
}

export const TETROMINOES: Readonly<Record<TetrominoType, TetrominoDefinition>> = Object.freeze({
  I: defineTetromino('I', BASE_CELLS.I, false),
  O: defineTetromino('O', BASE_CELLS.O, true),
  T: defineTetromino('T', BASE_CELLS.T, false),
  S: defineTetromino('S', BASE_CELLS.S, false),
  Z: defineTetromino('Z', BASE_CELLS.Z, false),
  J: defineTetromino('J', BASE_CELLS.J, false),
  L: defineTetromino('L', BASE_CELLS.L, false),
});

export const TETROMINO_TYPE_LIST: readonly TetrominoType[] = Object.freeze([...TETROMINO_TYPES]);

export function getTetromino(type: TetrominoType): TetrominoDefinition {
  return TETROMINOES[type];
}

export function getGridSize(type: TetrominoType): number {
  return GRID_SIZE[type];
}

export function getSpawnOrigin(type: TetrominoType): Point {
  return type === 'O' ? { ...O_SPAWN_ORIGIN } : { ...SPAWN_ORIGIN };
}

export function getRotationStates(type: TetrominoType): Cell[][] {
  return TETROMINOES[type].states.map((state) => copyCells(state));
}

export function getRotationStateCells(type: TetrominoType, rotation: number): Cell[] {
  const index = ((Math.trunc(rotation) % 4) + 4) % 4;
  return copyCells(TETROMINOES[type].states[index]);
}

export function getPieceCells(piece: ActivePiece): Cell[] {
  const state = TETROMINOES[piece.type].states[piece.rotation];
  return state.map((cell) => ({ x: piece.origin.x + cell.x, y: piece.origin.y + cell.y }));
}
