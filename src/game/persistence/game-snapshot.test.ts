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

test('snapshot validation accepts values up to MAX_SAFE_INTEGER and rejects unsafe integers', () => {
  const MAX = Number.MAX_SAFE_INTEGER;

  for (const counter of [MAX - 8, MAX - 7, MAX]) {
    const counterValid = mutatedSnapshotJson((draft) => {
      (draft.gameState as { pieceCounter: number }).pieceCounter = counter;
    });
    assert.equal(parseGameSnapshot(counterValid).ok, true, `pieceCounter=${counter}`);
  }

  const counterUnsafe = mutatedSnapshotJson((draft) => {
    (draft.gameState as { pieceCounter: number }).pieceCounter = MAX + 1;
  });
  assert.equal(parseGameSnapshot(counterUnsafe).ok, false);

  for (const score of [MAX - 844, MAX - 28, MAX]) {
    const scoreValid = mutatedSnapshotJson((draft) => {
      const gameState = draft.gameState as { score: number; totalLines: number; level: number };
      gameState.totalLines = 13;
      gameState.level = 2;
      gameState.score = score;
    });
    assert.equal(parseGameSnapshot(scoreValid).ok, true, `score=${score}`);
  }

  const scoreUnsafe = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { score: number; totalLines: number; level: number };
    gameState.totalLines = 13;
    gameState.level = 2;
    gameState.score = MAX + 1;
  });
  assert.equal(parseGameSnapshot(scoreUnsafe).ok, false);

  const linesAtLimit = mutatedSnapshotJson((draft) => {
    const gameState = draft.gameState as { totalLines: number; level: number };
    gameState.totalLines = MAX;
    gameState.level = 1 + Math.floor(MAX / 10);
  });
  assert.equal(parseGameSnapshot(linesAtLimit).ok, true);
});

test('legal level-up from MAX_SAFE_INTEGER - 864 (level 1, 9 lines) produces snapshot-valid state and guards subsequent drops', () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  const base = createGame(7);
  let board = base.board;
  for (const y of [18, 19, 20, 21]) {
    for (let x = 0; x < 9; x += 1) {
      board[y][x] = { x, y };
    }
  }
  const verticalI: ActivePiece = { id: 999001, type: 'I', rotation: 1, origin: { x: 7, y: 0 } };
  const preTetris: GameState = {
    ...base,
    board,
    activePiece: verticalI,
    score: MAX - 864,
    totalLines: 9,
    level: 1,
    status: 'running',
  };

  // Tetris clear + 18-cell drop (+36 + 800 = +836) levels up to level 2 at MAX - 28.
  const afterTetris = hardDrop(preTetris);
  assert.equal(afterTetris.ok, true);
  assert.equal(afterTetris.state.score, MAX - 28);
  assert.equal(afterTetris.state.level, 2);
  assert.equal(afterTetris.state.totalLines, 13);
  assert.equal(afterTetris.state.status, 'running');

  const json = serializeGameSnapshot(afterTetris.state, 1700000000000);
  const parsed = parseGameSnapshot(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.snapshot.gameState.score, MAX - 28);
  assert.equal(parsed.snapshot.gameState.level, 2);
  assert.equal(parsed.snapshot.gameState.totalLines, 13);

  // Subsequent drop behavior on the restored state:
  // 1) An 18-cell hardDrop (+36) would exceed MAX_SAFE_INTEGER, so it is refused.
  const restoredWithTallWell: GameState = {
    ...parsed.snapshot.gameState,
    activePiece: { id: 999002, type: 'I', rotation: 1, origin: { x: 7, y: 0 } },
  };
  const refusedHardDrop = hardDrop(restoredWithTallWell);
  assert.equal(refusedHardDrop.ok, false);
  assert.equal(refusedHardDrop.state, restoredWithTallWell);

  // 2) A 1-cell softDrop (+1 -> MAX - 27) succeeds and also serializes/parses cleanly.
  const softDropped = softDrop(parsed.snapshot.gameState);
  assert.equal(softDropped.ok, true);
  assert.equal(softDropped.state.score, MAX - 27);
  const parsedAfterSoft = parseGameSnapshot(
    serializeGameSnapshot(softDropped.state, 1700000000001)
  );
  assert.equal(parsedAfterSoft.ok, true);
});

test('table-driven level-boundary transitions near MAX_SAFE_INTEGER serialize and parse cleanly', () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  const cases = [
    { startLines: 9, startLevel: 1, nextLevel: 2 },
    { startLines: 19, startLevel: 2, nextLevel: 3 },
    { startLines: 99, startLevel: 10, nextLevel: 11 },
  ];

  for (const c of cases) {
    const base = createGame(11);
    const board = base.board.map((row) => row.slice());
    for (const y of [18, 19, 20, 21]) {
      for (let x = 0; x < 9; x += 1) {
        board[y][x] = { x, y };
      }
    }
    const linePoints = 800 * c.startLevel;
    const dropPoints = 36;
    const preState: GameState = {
      ...base,
      board,
      activePiece: { id: 999100, type: 'I', rotation: 1, origin: { x: 7, y: 0 } },
      pieceCounter: 999100,
      score: MAX - linePoints - dropPoints - 10,
      totalLines: c.startLines,
      level: c.startLevel,
      status: 'running',
    };

    const preParsed = parseGameSnapshot(serializeGameSnapshot(preState, 1700000000000));
    assert.equal(preParsed.ok, true, `pre lines=${c.startLines}`);

    const post = hardDrop(preState);
    assert.equal(post.ok, true);
    assert.equal(post.state.level, c.nextLevel);
    assert.equal(post.state.score, MAX - 10);

    const postParsed = parseGameSnapshot(serializeGameSnapshot(post.state, 1700000000001));
    assert.equal(postParsed.ok, true, `post lines=${post.state.totalLines}`);
  }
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
