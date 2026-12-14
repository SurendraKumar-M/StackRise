import { ActivePiece, EngineActionResult, GameState } from './types';
import { getPieceCells } from './tetrominoes';
import { canPlacePiece } from './collision';
import { tryRotatePiece } from './rotation';
import { HARD_DROP_POINTS_PER_CELL, SOFT_DROP_POINTS_PER_CELL } from './constants';
import { calculateDropScore } from './scoring';
import { lockActivePiece } from './game-engine';

function inactiveResult(state: GameState): EngineActionResult {
  if (state.status === 'gameover') {
    return { ok: false, reason: 'gameover', state };
  }
  return { ok: false, reason: 'blocked', state };
}

function blockedResult(state: GameState): EngineActionResult {
  return { ok: false, reason: 'blocked', state };
}

export function moveLeft(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return inactiveResult(state);
  }
  const candidate: ActivePiece = { ...piece, origin: { x: piece.origin.x - 1, y: piece.origin.y } };
  if (!canPlacePiece(state.board, getPieceCells(candidate))) {
    return blockedResult(state);
  }
  return { ok: true, state: { ...state, activePiece: candidate } };
}

export function moveRight(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return inactiveResult(state);
  }
  const candidate: ActivePiece = { ...piece, origin: { x: piece.origin.x + 1, y: piece.origin.y } };
  if (!canPlacePiece(state.board, getPieceCells(candidate))) {
    return blockedResult(state);
  }
  return { ok: true, state: { ...state, activePiece: candidate } };
}

export function rotateClockwise(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return inactiveResult(state);
  }
  const rotated = tryRotatePiece(piece, state.board);
  if (!rotated) {
    return { ok: false, reason: 'invalid_rotation', state };
  }
  return { ok: true, state: { ...state, activePiece: rotated } };
}

export function softDrop(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return inactiveResult(state);
  }
  const candidate: ActivePiece = { ...piece, origin: { x: piece.origin.x, y: piece.origin.y + 1 } };
  if (!canPlacePiece(state.board, getPieceCells(candidate))) {
    return blockedResult(state);
  }
  const nextScore = state.score + calculateDropScore(1, SOFT_DROP_POINTS_PER_CELL);
  // Numeric safety: refuse a drop point that would leave the safe-integer
  // range; the piece simply does not move. Unreachable in legitimate play.
  if (!Number.isSafeInteger(nextScore)) {
    return blockedResult(state);
  }
  const newState: GameState = {
    ...state,
    activePiece: candidate,
    score: nextScore,
  };
  return { ok: true, state: newState };
}

export function hardDrop(state: GameState): EngineActionResult {
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return inactiveResult(state);
  }
  let distance = 0;
  for (;;) {
    const candidate = {
      ...piece,
      origin: { x: piece.origin.x, y: piece.origin.y + distance + 1 },
    };
    if (!canPlacePiece(state.board, getPieceCells(candidate))) {
      break;
    }
    distance += 1;
  }
  const nextScore = state.score + calculateDropScore(distance, HARD_DROP_POINTS_PER_CELL);
  // Numeric safety: refuse a hard drop whose points would leave the
  // safe-integer range; gravity locking remains available and the lock
  // guard in lockActivePiece handles line-clear scoring. Unreachable in
  // legitimate play.
  if (!Number.isSafeInteger(nextScore)) {
    return blockedResult(state);
  }
  const newState: GameState = {
    ...state,
    activePiece: { ...piece, origin: { x: piece.origin.x, y: piece.origin.y + distance } },
    score: nextScore,
  };
  return { ok: true, state: lockActivePiece(newState) };
}
