import { ActivePiece, EngineActionResult, GameState } from './types';
import { getPieceCells } from './tetrominoes';
import { canPlacePiece } from './collision';
import { lockActivePiece } from './game-engine';

export function tickGravity(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    if (state.status === 'gameover') {
      return { ok: false, reason: 'gameover', state };
    }
    return { ok: false, reason: 'blocked', state };
  }
  const candidate: ActivePiece = { ...piece, origin: { x: piece.origin.x, y: piece.origin.y + 1 } };
  if (canPlacePiece(state.board, getPieceCells(candidate))) {
    return { ok: true, state: { ...state, activePiece: candidate } };
  }
  // The piece cannot move down further, so lock it and resolve the lock.
  return { ok: true, state: lockActivePiece(state) };
}
