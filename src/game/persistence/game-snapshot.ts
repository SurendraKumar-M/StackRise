import {
  BOARD_WIDTH,
  ActivePiece,
  GameState,
  GameStatus,
  NEXT_PIECE_PREVIEW_COUNT,
  TOTAL_ROWS,
  TetrominoType,
  canPlacePiece,
  getPieceCells,
  getSpawnOrigin,
  updateLevel,
} from '@/game/engine';

export const SNAPSHOT_VERSION = 1;

export interface PersistedGameSnapshotV1 {
  readonly snapshotVersion: typeof SNAPSHOT_VERSION;
  readonly savedAt: number;
  readonly gameState: GameState;
}

export type SnapshotParseResult =
  | { readonly ok: true; readonly snapshot: PersistedGameSnapshotV1 }
  | {
      readonly ok: false;
      readonly reason: 'invalid-json' | 'unsupported-version' | 'invalid-snapshot';
      readonly message: string;
    };

const GAME_STATUSES: readonly GameStatus[] = ['running', 'paused', 'gameover'];
const TETROMINO_TYPES: readonly TetrominoType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const MAX_UINT32 = 0xffffffff;
/** Max pieces one lock can spawn (active replacement + 3 preview refills), plus margin. */
const PIECE_COUNTER_HEADROOM = 8;
/** Max lines one lock can clear (a Tetris). */
const MAX_LINES_PER_LOCK = 4;
/** Max drop points one lock can add (hard drop <=21 cells x 2 points, plus margin). */
const MAX_DROP_POINTS_PER_LOCK = 44;

export function serializeGameSnapshot(gameState: GameState, savedAt: number): string {
  const snapshot: PersistedGameSnapshotV1 = {
    snapshotVersion: SNAPSHOT_VERSION,
    savedAt,
    gameState,
  };
  return JSON.stringify(snapshot);
}

export function parseGameSnapshot(json: string): SnapshotParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'invalid-json', message: 'Snapshot is not valid JSON.' };
  }

  if (!isRecord(parsed)) {
    return invalidSnapshot('Snapshot root is not an object.');
  }
  if (parsed.snapshotVersion !== SNAPSHOT_VERSION) {
    return {
      ok: false,
      reason: 'unsupported-version',
      message: `Unsupported snapshot version: ${String(parsed.snapshotVersion)}.`,
    };
  }
  if (!isNonNegativeInteger(parsed.savedAt)) {
    return invalidSnapshot('Snapshot savedAt is invalid.');
  }

  const gameState = validateGameState(parsed.gameState);
  if (gameState === null) {
    return invalidSnapshot('Snapshot game state failed validation.');
  }
  return {
    ok: true,
    snapshot: { snapshotVersion: SNAPSHOT_VERSION, savedAt: parsed.savedAt, gameState },
  };
}

function invalidSnapshot(message: string): SnapshotParseResult {
  return { ok: false, reason: 'invalid-snapshot', message };
}

/**
 * Rebuilds a GameState field by field from untrusted parsed JSON, enforcing
 * the invariants the engine maintains. Returns null when any check fails.
 * The result contains only fresh objects; the input is never mutated.
 */
export function validateGameState(value: unknown): GameState | null {
  if (!isRecord(value)) {
    return null;
  }

  const board = validateBoard(value.board);
  if (board === null) {
    return null;
  }

  if (!isNonNegativeInteger(value.score) || !isNonNegativeInteger(value.totalLines)) {
    return null;
  }
  if (!isPositiveInteger(value.level) || value.level !== updateLevel(value.totalLines)) {
    return null;
  }
  if (!isNonNegativeInteger(value.pieceCounter)) {
    return null;
  }
  const pieceCounter: number = value.pieceCounter;
  // Arithmetic headroom: a restored state must survive at least one legal
  // transition without any counter becoming an unsafe integer. One lock can
  // spawn up to 4 pieces (active + preview refill) and clear up to 4 lines;
  // one lock can add at most 800 * level (Tetris) plus 64 drop points to the
  // score. `level` is already pinned to `updateLevel(totalLines)` above, so
  // the score bound also caps totalLines/level growth. All bounds are far
  // beyond any reachable legitimate game.
  if (pieceCounter > Number.MAX_SAFE_INTEGER - PIECE_COUNTER_HEADROOM) {
    return null;
  }
  if (value.totalLines > Number.MAX_SAFE_INTEGER - MAX_LINES_PER_LOCK) {
    return null;
  }
  if (value.score > Number.MAX_SAFE_INTEGER - 800 * value.level - MAX_DROP_POINTS_PER_LOCK) {
    return null;
  }
  if (!isUint32(value.rngSeed)) {
    return null;
  }
  if (!isRecord(value.rng) || !isUint32InRange(value.rng.state, 1)) {
    return null;
  }
  if (!isGameStatus(value.status)) {
    return null;
  }

  const remainingBag = validateRemainingBag(value.remainingBag);
  if (remainingBag === null) {
    return null;
  }

  const activePiece =
    value.activePiece === null ? null : validateActivePiece(value.activePiece, board);
  if (value.activePiece !== null && activePiece === null) {
    return null;
  }
  // The engine always has an active piece while running/paused, and never
  // has one after game over.
  if (value.status === 'gameover' && activePiece !== null) {
    return null;
  }
  if (value.status !== 'gameover' && activePiece === null) {
    return null;
  }

  const nextQueue = validateNextQueue(value.nextQueue);
  if (nextQueue === null) {
    return null;
  }

  const pieceIds = [
    ...(activePiece ? [activePiece.id] : []),
    ...nextQueue.map((piece) => piece.id),
  ];
  if (new Set(pieceIds).size !== pieceIds.length) {
    return null;
  }
  if (pieceIds.some((id) => id > pieceCounter)) {
    return null;
  }

  return {
    board,
    activePiece,
    nextQueue,
    remainingBag,
    rngSeed: value.rngSeed,
    rng: { state: value.rng.state },
    score: value.score,
    level: value.level,
    totalLines: value.totalLines,
    status: value.status,
    pieceCounter: value.pieceCounter,
  };
}

function validateBoard(value: unknown): GameState['board'] | null {
  if (!Array.isArray(value) || value.length !== TOTAL_ROWS) {
    return null;
  }
  const board: GameState['board'] = [];
  for (let y = 0; y < TOTAL_ROWS; y += 1) {
    const row: unknown = value[y];
    if (!Array.isArray(row) || row.length !== BOARD_WIDTH) {
      return null;
    }
    const validatedRow: GameState['board'][number] = [];
    for (let x = 0; x < BOARD_WIDTH; x += 1) {
      const cell: unknown = row[x];
      if (cell === null) {
        validatedRow.push(null);
        continue;
      }
      // Locked cells are always stored at their own coordinates.
      if (!isRecord(cell) || cell.x !== x || cell.y !== y) {
        return null;
      }
      validatedRow.push({ x, y });
    }
    board.push(validatedRow);
  }
  return board;
}

function validateActivePiece(value: unknown, board: GameState['board']): ActivePiece | null {
  const piece = validatePieceFields(value);
  if (piece === null) {
    return null;
  }
  // The active piece must currently fit on the board without colliding.
  if (!canPlacePiece(board, getPieceCells(piece))) {
    return null;
  }
  return piece;
}

function validateNextQueue(value: unknown): ActivePiece[] | null {
  if (!Array.isArray(value) || value.length !== NEXT_PIECE_PREVIEW_COUNT) {
    return null;
  }
  const queue: ActivePiece[] = [];
  for (const entry of value) {
    const piece = validatePieceFields(entry);
    if (piece === null) {
      return null;
    }
    // Queued pieces are freshly created: rotation 0 at their spawn origin.
    if (piece.rotation !== 0) {
      return null;
    }
    const spawnOrigin = getSpawnOrigin(piece.type);
    if (piece.origin.x !== spawnOrigin.x || piece.origin.y !== spawnOrigin.y) {
      return null;
    }
    queue.push(piece);
  }
  return queue;
}

function validatePieceFields(value: unknown): ActivePiece | null {
  if (!isRecord(value)) {
    return null;
  }
  if (!isPositiveInteger(value.id) || !isTetrominoType(value.type)) {
    return null;
  }
  if (
    value.rotation !== 0 &&
    value.rotation !== 1 &&
    value.rotation !== 2 &&
    value.rotation !== 3
  ) {
    return null;
  }
  if (!isRecord(value.origin) || !isSafeInteger(value.origin.x) || !isSafeInteger(value.origin.y)) {
    return null;
  }
  return {
    id: value.id,
    type: value.type,
    rotation: value.rotation,
    origin: { x: value.origin.x, y: value.origin.y },
  };
}

function validateRemainingBag(value: unknown): TetrominoType[] | null {
  if (!Array.isArray(value) || value.length > TETROMINO_TYPES.length) {
    return null;
  }
  const seen = new Set<TetrominoType>();
  for (const entry of value) {
    if (!isTetrominoType(entry) || seen.has(entry)) {
      return null;
    }
    seen.add(entry);
  }
  return [...value];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Counters, scores, ids, coordinates, and timestamps all participate in
 * arithmetic, so they must be safe integers — a parsed value like 1e100 or
 * 2^53 is an integer-valued float but cannot be represented exactly and
 * would silently corrupt accounting if accepted.
 */
function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 1;
}

function isUint32(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0 && value <= MAX_UINT32;
}

function isUint32InRange(value: unknown, min: number): value is number {
  return isSafeInteger(value) && value >= min && value <= MAX_UINT32;
}

function isGameStatus(value: unknown): value is GameStatus {
  return typeof value === 'string' && GAME_STATUSES.includes(value as GameStatus);
}

function isTetrominoType(value: unknown): value is TetrominoType {
  return typeof value === 'string' && TETROMINO_TYPES.includes(value as TetrominoType);
}
