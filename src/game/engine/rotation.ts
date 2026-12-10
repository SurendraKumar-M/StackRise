import { ActivePiece, Board, TetrominoType, nextRotationState } from './types';
import { canPlacePiece } from './collision';
import { getPieceCells } from './tetrominoes';

export interface KickOffset {
  x: number;
  y: number;
}

/**
 * SRS clockwise wall-kick offsets for J, L, S, T, and Z in screen coordinates
 * (+x right, +y down).
 */
const STANDARD_KICKS: KickOffset[][] = [
  // 0 -> 1
  [
    { x: 0, y: 0 },
    { x: -1, y: 0 },
    { x: -1, y: -1 },
    { x: 0, y: 2 },
    { x: -1, y: 2 },
  ],
  // 1 -> 2
  [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: -2 },
    { x: 1, y: -2 },
  ],
  // 2 -> 3
  [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: -1 },
    { x: 0, y: 2 },
    { x: 1, y: 2 },
  ],
  // 3 -> 0
  [
    { x: 0, y: 0 },
    { x: -1, y: 0 },
    { x: -1, y: 1 },
    { x: 0, y: -2 },
    { x: -1, y: -2 },
  ],
];

/**
 * SRS clockwise wall-kick offsets for the I-piece in screen coordinates
 * (+x right, +y down).
 */
const I_KICKS: KickOffset[][] = [
  // 0 -> 1
  [
    { x: 0, y: 0 },
    { x: -2, y: 0 },
    { x: 1, y: 0 },
    { x: -2, y: 1 },
    { x: 1, y: -2 },
  ],
  // 1 -> 2
  [
    { x: 0, y: 0 },
    { x: -1, y: 0 },
    { x: 2, y: 0 },
    { x: -1, y: -2 },
    { x: 2, y: 1 },
  ],
  // 2 -> 3
  [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: -1, y: 0 },
    { x: 2, y: -1 },
    { x: -1, y: 2 },
  ],
  // 3 -> 0
  [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: -2, y: 0 },
    { x: 1, y: 2 },
    { x: -2, y: -1 },
  ],
];

const KICKS: Record<TetrominoType, KickOffset[][]> = {
  I: I_KICKS,
  O: [[{ x: 0, y: 0 }], [{ x: 0, y: 0 }], [{ x: 0, y: 0 }], [{ x: 0, y: 0 }]],
  T: STANDARD_KICKS,
  S: STANDARD_KICKS,
  Z: STANDARD_KICKS,
  J: STANDARD_KICKS,
  L: STANDARD_KICKS,
};

export function getKickOffsets(type: TetrominoType, fromRotation: number): KickOffset[] {
  return KICKS[type][((fromRotation % 4) + 4) % 4];
}

/**
 * Attempts a clockwise rotation of `piece` against `board`.
 * Kick offsets are tried in table order; the first collision-free candidate
 * wins. Returns null when no permitted kick position is collision-free,
 * leaving the piece unchanged.
 */
export function tryRotatePiece(piece: ActivePiece, board: Board): ActivePiece | null {
  const targetRotation = nextRotationState(piece.rotation);
  for (const kick of getKickOffsets(piece.type, piece.rotation)) {
    const origin = { x: piece.origin.x + kick.x, y: piece.origin.y + kick.y };
    const candidate: ActivePiece = { ...piece, rotation: targetRotation, origin };
    if (canPlacePiece(board, getPieceCells(candidate))) {
      return candidate;
    }
  }
  return null;
}
