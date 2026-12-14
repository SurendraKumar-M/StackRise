import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ActivePiece,
  GameState,
  createGame,
  getPieceCells,
  hardDrop,
  moveLeft,
  moveRight,
  rotateClockwise,
  softDrop,
  tickGravity,
} from '@/game/engine';
import { SNAPSHOT_VERSION, parseGameSnapshot, serializeGameSnapshot } from './game-snapshot';

function playedState(): GameState {
  let state = createGame(42);
  state = hardDrop(state).state;
  state = moveLeft(state).state;
  state = rotateClockwise(state).state;
  state = softDrop(state).state;
  state = tickGravity(state).state;
  state = moveRight(state).state;
  state = hardDrop(state).state;
  state = tickGravity(state).state;
  return state;
}

function mutatedSnapshotJson(mutate: (draft: Record<string, unknown>) => void): string {
  const snapshot = JSON.parse(serializeGameSnapshot(playedState(), 1700000000000)) as Record<
    string,
    unknown
  >;
  mutate(snapshot);
  return JSON.stringify(snapshot);
}

test('snapshot round trip preserves the complete engine state', () => {
  const before = playedState();
  const json = serializeGameSnapshot(before, 1700000000000);
  const result = parseGameSnapshot(json);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.snapshot.snapshotVersion, SNAPSHOT_VERSION);
  assert.equal(result.snapshot.savedAt, 1700000000000);

  const after = result.snapshot.gameState;
  assert.deepEqual(after.board, before.board);
  assert.deepEqual(after.activePiece, before.activePiece);
  assert.deepEqual(after.nextQueue, before.nextQueue);
  assert.deepEqual(after.remainingBag, before.remainingBag);
  assert.deepEqual(after.rng, before.rng);
  assert.equal(after.rngSeed, before.rngSeed);
  assert.equal(after.pieceCounter, before.pieceCounter);
  assert.equal(after.score, before.score);
  assert.equal(after.level, before.level);
  assert.equal(after.totalLines, before.totalLines);
  assert.equal(after.status, before.status);
  assert.deepEqual(after, before);
});

test('snapshot rejects invalid JSON and unsupported versions', () => {
  const invalidJson = parseGameSnapshot('{not json');
  assert.equal(invalidJson.ok, false);
  if (!invalidJson.ok) assert.equal(invalidJson.reason, 'invalid-json');

  const unsupported = mutatedSnapshotJson((draft) => {
    draft.snapshotVersion = 2;
  });
  const result = parseGameSnapshot(unsupported);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'unsupported-version');
});

test('snapshot validation rejects corrupt board dimensions and cells', () => {
  const truncatedRow = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { board: unknown[][] };
    gameState.board[21] = gameState.board[21].slice(0, 9);
  });
  assert.equal(parseGameSnapshot(truncatedRow).ok, false);

  const missingRow = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { board: unknown[] };
    gameState.board = gameState.board.slice(0, 21);
  });
  assert.equal(parseGameSnapshot(missingRow).ok, false);

  const mismatchedCell = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { board: unknown[][] };
    gameState.board[21][0] = { x: 5, y: 21 };
  });
  assert.equal(parseGameSnapshot(mismatchedCell).ok, false);
});

test('snapshot validation rejects invalid piece, queue, RNG, and counters', () => {
  const invalidPieceType = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { activePiece: { type: string } | null };
    assert.ok(gameState.activePiece);
    gameState.activePiece.type = 'X';
  });
  assert.equal(parseGameSnapshot(invalidPieceType).ok, false);

  const shortQueue = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { nextQueue: unknown[] };
    gameState.nextQueue = gameState.nextQueue.slice(0, 2);
  });
  assert.equal(parseGameSnapshot(shortQueue).ok, false);

  const rotatedQueuePiece = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { nextQueue: { rotation: number }[] };
    gameState.nextQueue[0].rotation = 2;
  });
  assert.equal(parseGameSnapshot(rotatedQueuePiece).ok, false);

  for (const badRngState of [0, -1, 1.5, 'abc']) {
    const invalidRng = mutatedSnapshotJson((draft) => {
      const gameState = draft.gameState as { rng: { state: unknown } };
      gameState.rng.state = badRngState;
    });
    assert.equal(parseGameSnapshot(invalidRng).ok, false, `rng.state=${String(badRngState)}`);
  }

  const duplicateBag = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { remainingBag: string[] };
    if (gameState.remainingBag.length > 0) {
      gameState.remainingBag[0] = gameState.remainingBag[gameState.remainingBag.length - 1];
      // Force a duplicate even for a 1-element remainder.
      gameState.remainingBag = [gameState.remainingBag[0], gameState.remainingBag[0]];
    }
  });
  assert.equal(parseGameSnapshot(duplicateBag).ok, false);

  const levelMismatch = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { level: number };
    gameState.level += 1;
  });
  assert.equal(parseGameSnapshot(levelMismatch).ok, false);

  const negativeScore = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { score: number };
    gameState.score = -5;
  });
  assert.equal(parseGameSnapshot(negativeScore).ok, false);
});

test('snapshot validation rejects inconsistent status and colliding active piece', () => {
  const runningWithoutPiece = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { activePiece: unknown; status: string };
    gameState.activePiece = null;
    gameState.status = 'running';
  });
  assert.equal(parseGameSnapshot(runningWithoutPiece).ok, false);

  const gameoverWithPiece = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { status: string };
    gameState.status = 'gameover';
  });
  assert.equal(parseGameSnapshot(gameoverWithPiece).ok, false);

  const collidingPiece = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { activePiece: ActivePiece | null; board: unknown[][] };
    assert.ok(gameState.activePiece);
    // Occupy every cell the active piece currently occupies.
    for (const cell of getPieceCells(gameState.activePiece)) {
      gameState.board[cell.y][cell.x] = { x: cell.x, y: cell.y };
    }
  });
  assert.equal(parseGameSnapshot(collidingPiece).ok, false);
});

test('snapshot validation rejects unsafe integers in counters and timestamps', () => {
  const unsafePieceCounter = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { pieceCounter: unknown };
    gameState.pieceCounter = 1e100;
  });
  assert.equal(parseGameSnapshot(unsafePieceCounter).ok, false);

  const unsafeScore = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { score: unknown };
    gameState.score = 2 ** 53;
  });
  assert.equal(parseGameSnapshot(unsafeScore).ok, false);

  const unsafeId = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { activePiece: { id: unknown } | null };
    assert.ok(gameState.activePiece);
    gameState.activePiece.id = 1e100;
  });
  assert.equal(parseGameSnapshot(unsafeId).ok, false);

  const fractionalSavedAt = mutatedSnapshotJson((draft) => {
    draft.savedAt = 1700000000000.5;
  });
  assert.equal(parseGameSnapshot(fractionalSavedAt).ok, false);

  const unsafeLines = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { totalLines: unknown };
    gameState.totalLines = Number.MAX_SAFE_INTEGER + 1;
  });
  assert.equal(parseGameSnapshot(unsafeLines).ok, false);
});

test('snapshot validation enforces arithmetic headroom at safe-integer boundaries', () => {
  const MAX = Number.MAX_SAFE_INTEGER;

  const counterAtLimit = mutatedSnapshotJson((draft) => {
    (draft.gameState as { pieceCounter: number }).pieceCounter = MAX - 8;
  });
  assert.equal(parseGameSnapshot(counterAtLimit).ok, true);

  for (const counter of [MAX - 7, MAX]) {
    const counterOverLimit = mutatedSnapshotJson((draft) => {
      (draft.gameState as { pieceCounter: number }).pieceCounter = counter;
    });
    assert.equal(parseGameSnapshot(counterOverLimit).ok, false, `pieceCounter=${counter}`);
  }

  // Level 1 (no lines): max one-lock gain is 800 (Tetris) + 44 drop points.
  const scoreAtLimit = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { score: number; totalLines: number; level: number };
    gameState.totalLines = 0;
    gameState.level = 1;
    gameState.score = MAX - 844;
  });
  assert.equal(parseGameSnapshot(scoreAtLimit).ok, true);

  const scoreOverLimit = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { score: number; totalLines: number; level: number };
    gameState.totalLines = 0;
    gameState.level = 1;
    gameState.score = MAX - 843;
  });
  assert.equal(parseGameSnapshot(scoreOverLimit).ok, false);

  const linesNearLimit = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { totalLines: number; level: number };
    gameState.totalLines = MAX - 4;
    gameState.level = 1 + Math.floor((MAX - 4) / 10);
  });
  assert.equal(parseGameSnapshot(linesNearLimit).ok, false);
});

test('restored boundary states stay safe after legal transitions', () => {
  const restored = parseGameSnapshot(
    mutatedSnapshotJson((draft) => {
      (draft.gameState as { pieceCounter: number }).pieceCounter = Number.MAX_SAFE_INTEGER - 8;
    })
  );
  assert.equal(restored.ok, true);
  if (!restored.ok) return;

  let state = restored.snapshot.gameState;
  for (let i = 0; i < 2; i += 1) {
    state = hardDrop(state).state;
    // One legal transition from a valid restored state can never make a
    // counter unsafe.
    assert.equal(Number.isSafeInteger(state.pieceCounter), true);
    assert.equal(Number.isSafeInteger(state.score), true);
  }
  // Note: the boundary state itself now exceeds the validation headroom
  // reserve, so a snapshot taken from it would be quarantined at next load
  // (statistics preserved). Values within 8 of MAX_SAFE_INTEGER are
  // unreachable in legitimate play (one spawn per lock transition keeps
  // increments at +1 per lock from any validated state).
});

test('deterministic continuation: restored state produces identical futures', () => {
  const original = playedState();
  const json = serializeGameSnapshot(original, 1700000000000);
  const parsed = parseGameSnapshot(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const restored = parsed.snapshot.gameState;

  const applySequence = (start: GameState): { state: GameState; spawnedTypes: string[] } => {
    let state = start;
    const spawnedTypes: string[] = [];
    const script: ((s: GameState) => GameState)[] = [
      (s) => rotateClockwise(s).state,
      (s) => moveRight(s).state,
      (s) => tickGravity(s).state,
      (s) => softDrop(s).state,
      (s) => hardDrop(s).state,
      (s) => moveLeft(s).state,
      (s) => moveLeft(s).state,
      (s) => hardDrop(s).state,
      (s) => rotateClockwise(s).state,
      (s) => rotateClockwise(s).state,
      (s) => hardDrop(s).state,
      (s) => tickGravity(s).state,
      (s) => hardDrop(s).state,
      (s) => hardDrop(s).state,
    ];
    for (const step of script) {
      const pieceIdBefore = state.activePiece?.id;
      state = step(state);
      if (state.activePiece && state.activePiece.id !== pieceIdBefore) {
        spawnedTypes.push(state.activePiece.type);
      }
    }
    // Force several more spawns to prove bag/RNG continuation matches.
    for (let i = 0; i < 5; i += 1) {
      const pieceIdBefore = state.activePiece?.id;
      state = hardDrop(state).state;
      if (state.activePiece && state.activePiece.id !== pieceIdBefore) {
        spawnedTypes.push(state.activePiece.type);
      }
    }
    return { state, spawnedTypes };
  };

  const fromOriginal = applySequence(original);
  const fromRestored = applySequence(restored);

  assert.deepEqual(fromRestored.spawnedTypes, fromOriginal.spawnedTypes);
  assert.ok(fromOriginal.spawnedTypes.length >= 5);
  assert.deepEqual(fromRestored.state, fromOriginal.state);
  assert.equal(
    serializeGameSnapshot(fromRestored.state, 123),
    serializeGameSnapshot(fromOriginal.state, 123)
  );
});
