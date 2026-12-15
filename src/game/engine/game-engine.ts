import { ActivePiece, GameState, TetrominoType } from './types';
import { DEFAULT_SEED, NEXT_PIECE_PREVIEW_COUNT } from './constants';
import { createEmptyBoard, setCell } from './board';
import { getPieceCells, getSpawnOrigin } from './tetrominoes';
import { canPlacePiece } from './collision';
import { findCompletedLines, clearCompletedLines } from './line-clear';
import { calculateLineScore, updateLevel } from './scoring';
import { createBag } from './piece-bag';
import { createRng, rngFromState } from './rng';

function createPiece(
  state: GameState,
  type: TetrominoType
): { piece: ActivePiece; state: GameState } {
  const id = state.pieceCounter + 1;
  const piece: ActivePiece = { id, type, rotation: 0, origin: getSpawnOrigin(type) };
  return { piece, state: { ...state, pieceCounter: id } };
}

function takeTypeFromBag(state: GameState): { type: TetrominoType; state: GameState } {
  if (state.remainingBag.length > 0) {
    return {
      type: state.remainingBag[0],
      state: { ...state, remainingBag: state.remainingBag.slice(1) },
    };
  }
  const rng = rngFromState(state.rng);
  const bag = createBag(rng);
  return {
    type: bag.types[0],
    state: { ...state, rng: rng.getState(), remainingBag: bag.types.slice(1) },
  };
}

function refillPreviewQueue(state: GameState): GameState {
  let s = state;
  while (s.nextQueue.length < NEXT_PIECE_PREVIEW_COUNT) {
    // Numeric safety: never mint a piece id past the safe-integer limit.
    // Unreachable in legitimate play; fails safe to a consistent game-over
    // state instead of producing an imprecise counter.
    if (s.pieceCounter >= Number.MAX_SAFE_INTEGER) {
      return { ...s, status: 'gameover', activePiece: null };
    }
    const taken = takeTypeFromBag(s);
    const created = createPiece(taken.state, taken.type);
    s = { ...created.state, nextQueue: [...created.state.nextQueue, created.piece] };
  }
  return s;
}

export function createGame(seed: number = DEFAULT_SEED): GameState {
  const rng = createRng(seed);
  const bag = createBag(rng);
  let state: GameState = {
    board: createEmptyBoard(),
    activePiece: null,
    nextQueue: [],
    remainingBag: [],
    rngSeed: seed,
    rng: rng.getState(),
    score: 0,
    level: 1,
    totalLines: 0,
    status: 'running',
    pieceCounter: 0,
  };
  state = { ...state, remainingBag: [...bag.types] };
  return spawnNextPiece(state);
}

export function spawnNextPiece(state: GameState): GameState {
  if (state.status === 'gameover') {
    return state.activePiece === null ? state : { ...state, activePiece: null };
  }
  // Numeric safety: the next spawn may mint a piece id; never exceed the
  // safe-integer limit. Unreachable in legitimate play.
  if (state.pieceCounter >= Number.MAX_SAFE_INTEGER) {
    return { ...state, status: 'gameover', activePiece: null };
  }
  let s = state;
  let piece: ActivePiece;
  if (s.nextQueue.length > 0) {
    piece = s.nextQueue[0];
    s = { ...s, nextQueue: s.nextQueue.slice(1) };
  } else {
    const taken = takeTypeFromBag(s);
    s = taken.state;
    const created = createPiece(s, taken.type);
    piece = created.piece;
    s = created.state;
  }
  s = { ...s, activePiece: piece };
  s = refillPreviewQueue(s);
  if (!canPlacePiece(s.board, getPieceCells(piece))) {
    return { ...s, status: 'gameover', activePiece: null };
  }
  return s;
}

export function lockActivePiece(state: GameState): GameState {
  if (state.status === 'gameover') {
    return state.activePiece === null ? state : { ...state, activePiece: null };
  }
  const piece = state.activePiece;
  if (!piece || state.status !== 'running') {
    return state;
  }
  let board = state.board;
  for (const cell of getPieceCells(piece)) {
    board = setCell(board, cell.x, cell.y, cell);
  }
  let s: GameState = { ...state, board, activePiece: null };
  const lineIndices = findCompletedLines(s.board);
  if (lineIndices.length > 0) {
    const linePoints = calculateLineScore(lineIndices.length) * s.level;
    const nextScore = s.score + linePoints;
    const nextTotalLines = s.totalLines + lineIndices.length;
    // Numeric safety: never let a lock's scoring push score/total lines
    // past the safe-integer limit. Fails safe to a consistent game-over
    // state (piece locked, no line points applied) instead of corrupting
    // counters. Unreachable in legitimate play.
    if (
      !Number.isSafeInteger(linePoints) ||
      !Number.isSafeInteger(nextScore) ||
      !Number.isSafeInteger(nextTotalLines) ||
      nextScore > Number.MAX_SAFE_INTEGER
    ) {
      return { ...s, status: 'gameover', activePiece: null };
    }
    s = { ...s, board: clearCompletedLines(s.board, lineIndices) };
    s = { ...s, score: nextScore, totalLines: nextTotalLines };
    s = { ...s, level: updateLevel(s.totalLines) };
  }
  return spawnNextPiece(s);
}

export function startGame(state: GameState): GameState {
  if (state.status !== 'paused') {
    return state;
  }
  return { ...state, status: 'running' };
}

export function pauseGame(state: GameState): GameState {
  if (state.status !== 'running') {
    return state;
  }
  return { ...state, status: 'paused' };
}

export function resumeGame(state: GameState): GameState {
  if (state.status !== 'paused') {
    return state;
  }
  return { ...state, status: 'running' };
}
