export type TetrominoType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

export type RotationState = 0 | 1 | 2 | 3;

export type GameStatus = 'running' | 'paused' | 'gameover';

export type EngineActionReason = 'blocked' | 'invalid_rotation' | 'gameover';

export interface Point {
  x: number;
  y: number;
}

export type Cell = Point;

export type BoardCell = Cell | null;

export type Board = BoardCell[][];

export interface ActivePiece {
  id: number;
  type: TetrominoType;
  rotation: RotationState;
  origin: Point;
}

export interface PieceBag {
  seed: number;
  types: TetrominoType[];
}

export interface RngState {
  state: number;
}

export interface GameState {
  board: Board;
  activePiece: ActivePiece | null;
  nextQueue: ActivePiece[];
  remainingBag: TetrominoType[];
  rngSeed: number;
  rng: RngState;
  score: number;
  level: number;
  totalLines: number;
  status: GameStatus;
  pieceCounter: number;
}

export interface EngineActionResult {
  ok: boolean;
  reason?: EngineActionReason;
  state: GameState;
}

const ROTATION_STATES: readonly RotationState[] = [0, 1, 2, 3];

export function nextRotationState(current: number): RotationState {
  const normalized = (((Math.trunc(current) + 1) % 4) + 4) % 4;
  return ROTATION_STATES[normalized];
}
