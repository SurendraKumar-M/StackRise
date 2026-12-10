import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame,
  lockActivePiece,
  pauseGame,
  resumeGame,
  spawnNextPiece,
  startGame,
  tickGravity,
  softDrop,
  hardDrop,
  moveLeft,
  moveRight,
  rotateClockwise,
  rngFromState,
  createBag,
} from './index';
import { ActivePiece, GameState, TetrominoType } from './types';
import { getCell, setCell } from './board';
import { canPlacePiece } from './collision';
import { TETROMINO_TYPE_LIST, getPieceCells } from './tetrominoes';
import { findCompletedLines } from './line-clear';
import { TOTAL_ROWS } from './constants';

function activePieceOf(state: GameState): ActivePiece {
  const piece = state.activePiece;
  if (!piece) {
    throw new Error('expected an active piece');
  }
  return piece;
}

function withActivePiece(state: GameState, piece: ActivePiece): GameState {
  return { ...state, activePiece: piece };
}

test('createGame returns a running game with one active piece, a three-piece preview queue and the remaining bag', () => {
  const state = createGame(42);
  assert.equal(state.status, 'running');
  const piece = activePieceOf(state);
  assert.equal(state.nextQueue.length, 3);
  assert.equal(state.remainingBag.length, 3);
  assert.equal(state.score, 0);
  assert.equal(state.level, 1);
  assert.equal(state.totalLines, 0);
  assert.equal(state.board.length, TOTAL_ROWS);
  assert.ok(state.rng);
  assert.equal(state.rngSeed, 42);
  // the seven bag pieces are all accounted for exactly once
  const types = [
    piece.type,
    ...state.nextQueue.map((queued) => queued.type),
    ...state.remainingBag,
  ];
  assert.deepEqual([...types].sort(), [...TETROMINO_TYPE_LIST].sort());
  // piece ids are unique
  const ids = [piece.id, ...state.nextQueue.map((queued) => queued.id)];
  assert.equal(new Set(ids).size, ids.length);
});

test('identical seeds produce identical games', () => {
  const a = createGame(2024);
  const b = createGame(2024);
  assert.deepEqual(JSON.stringify(a), JSON.stringify(b));
});

test('tickGravity moves the active piece down one row while it can', () => {
  const base = createGame(1);
  const piece = activePieceOf(base);
  const result = tickGravity(base);
  assert.ok(result.ok);
  const nextPiece = activePieceOf(result.state);
  assert.equal(nextPiece.origin.y, piece.origin.y + 1);
});

test('hardDrop drops the piece to the bottom, locks it and awards drop points', () => {
  const base = createGame(1);
  const piece = activePieceOf(base);
  let distance = 0;
  for (;;) {
    const candidate = { ...piece, origin: { x: piece.origin.x, y: piece.origin.y + distance + 1 } };
    if (!canPlacePiece(base.board, getPieceCells(candidate))) break;
    distance += 1;
  }
  const result = hardDrop(base);
  assert.ok(result.ok);
  assert.equal(result.state.score, distance * 2);
  activePieceOf(result.state);
  // the dropped piece's cells are now on the board at their final position
  for (const cell of getPieceCells(piece)) {
    const finalY = cell.y + distance;
    assert.notEqual(result.state.board[finalY][cell.x], null);
  }
});

test('locking a piece that completes a row clears the line, updates the score and compacts the board', () => {
  const base = createGame(11);
  // Fill row 21 except columns 0 and 1.
  let board = base.board;
  for (let x = 2; x < 10; x += 1) {
    board = setCell(board, x, 21, { x, y: 21 });
  }
  // Lock an O piece at origin (0, 20); its cells are (0,20), (1,20), (0,21), (1,21).
  const state = withActivePiece(
    { ...base, board },
    { id: 999, type: 'O', rotation: 0, origin: { x: 0, y: 20 } }
  );
  const result = lockActivePiece(state);
  assert.equal(result.totalLines, 1);
  assert.equal(result.score, 100);
  assert.equal(result.level, 1);
  assert.equal(findCompletedLines(result.board).length, 0);
  // row 21 was cleared, so the remaining O-piece cells from row 20 shifted down to row 21
  assert.notEqual(getCell(result.board, 0, 21), null);
  assert.notEqual(getCell(result.board, 1, 21), null);
  assert.equal(getCell(result.board, 0, 20), null);
  assert.equal(getCell(result.board, 1, 20), null);
});

test('game over is detected when the next piece cannot spawn', () => {
  const base = createGame(5);
  let board = base.board;
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 10; x += 1) {
      board = setCell(board, x, y, { x, y });
    }
  }
  const state: GameState = { ...base, board, activePiece: null, nextQueue: [], remainingBag: [] };
  const result = spawnNextPiece(state);
  assert.equal(result.status, 'gameover');
  assert.equal(result.activePiece, null);
});

test('hidden spawn rows outside the spawn footprint do not cause premature game over', () => {
  const base = createGame(5);
  let board = base.board;
  // Fill hidden rows on the left and right edges, leaving spawn columns 3..6 clear.
  for (const x of [0, 1, 2, 7, 8, 9]) {
    board = setCell(board, x, 0, { x, y: 0 });
    board = setCell(board, x, 1, { x, y: 1 });
  }
  const result = spawnNextPiece({ ...base, board, activePiece: null });
  assert.equal(result.status, 'running');
  assert.ok(result.activePiece);
});

test('tickGravity locks a grounded piece', () => {
  const base = createGame(1);
  const state = withActivePiece(base, { id: 999, type: 'I', rotation: 0, origin: { x: 4, y: 20 } });
  const piece = activePieceOf(state);
  const result = tickGravity(state);
  assert.ok(result.ok);
  activePieceOf(result.state);
  for (const cell of getPieceCells(piece)) {
    assert.notEqual(result.state.board[cell.y][cell.x], null);
  }
});

test('nextQueue stays at length 3 across bag boundaries and piece ids remain unique', () => {
  let state = createGame(777);
  const seenTypes: TetrominoType[] = [activePieceOf(state).type];
  const seenIds = new Set<number>([activePieceOf(state).id]);

  for (let i = 0; i < 34; i += 1) {
    assert.equal(state.nextQueue.length, 3);
    const nextRes = hardDrop(state);
    assert.ok(nextRes.ok);
    state = nextRes.state;
    if (state.status !== 'running') break;
    const active = activePieceOf(state);
    seenTypes.push(active.type);
    assert.equal(seenIds.has(active.id), false);
    seenIds.add(active.id);
  }

  // Every full 7-piece bag in seenTypes contains all 7 shapes once.
  for (let offset = 0; offset + 7 <= seenTypes.length; offset += 7) {
    assert.deepEqual(
      [...seenTypes.slice(offset, offset + 7)].sort(),
      [...TETROMINO_TYPE_LIST].sort()
    );
  }
});

test('reading nextQueue does not mutate rng state and rng restoration reproduces future bags', () => {
  const state = createGame(555);
  const rngBeforePreviewRead = state.rng.state;
  const previewTypes = state.nextQueue.map((p) => p.type);
  assert.equal(previewTypes.length, 3);
  assert.equal(state.rng.state, rngBeforePreviewRead);

  const restoredRng = rngFromState(state.rng);
  const expectedNextBag = createBag(restoredRng).types;
  // Advance past all 7 pieces of the first bag so the active piece, nextQueue,
  // and remainingBag form the complete second bag.
  let s = state;
  for (let i = 0; i < 7; i += 1) {
    s = spawnNextPiece({ ...s, activePiece: null });
  }
  const spawnedBagStart = [
    activePieceOf(s).type,
    ...s.nextQueue.map((p) => p.type),
    ...s.remainingBag,
  ];
  assert.deepEqual(spawnedBagStart, expectedNextBag);
});

test('line clear scoring multiplies by current level and advances level every 10 lines', () => {
  const base = createGame(11);
  let board = base.board;
  for (let y = 18; y <= 21; y += 1) {
    for (let x = 1; x < 10; x += 1) {
      board = setCell(board, x, y, { x, y });
    }
  }
  const state: GameState = {
    ...base,
    board,
    level: 2,
    totalLines: 16,
    activePiece: { id: 999, type: 'I', rotation: 1, origin: { x: -2, y: 18 } },
  };
  const next = lockActivePiece(state);
  // 4-line clear (800 base) * level 2 = 1600; totalLines becomes 20 -> level 3
  assert.equal(next.totalLines, 20);
  assert.equal(next.score, 1600);
  assert.equal(next.level, 3);
});

test('pauseGame, resumeGame, and startGame respect gameover state', () => {
  const base = createGame(3);
  const paused = pauseGame(base);
  assert.equal(paused.status, 'paused');
  assert.equal(resumeGame(paused).status, 'running');
  assert.equal(startGame(paused).status, 'running');

  const over: GameState = { ...base, status: 'gameover', activePiece: null };
  assert.equal(startGame(over).status, 'gameover');
  assert.equal(resumeGame(over).status, 'gameover');
  assert.equal(pauseGame(over).status, 'gameover');
});

test('spawnNextPiece preserves gameover state and never assigns a new active piece', () => {
  const base = createGame(5);
  const over: GameState = { ...base, status: 'gameover', activePiece: null };
  const spawned = spawnNextPiece(over);
  assert.equal(spawned, over);
  assert.equal(spawned.status, 'gameover');
  assert.equal(spawned.activePiece, null);
  assert.deepEqual(spawned.nextQueue, over.nextQueue);
  assert.deepEqual(spawned.remainingBag, over.remainingBag);
  assert.deepEqual(spawned.rng, over.rng);
  assert.equal(spawned.pieceCounter, over.pieceCounter);

  // Even if a gameover state arrives with a stale activePiece, it is cleared without spawning.
  const malformedOver: GameState = { ...base, status: 'gameover' };
  const sanitized = spawnNextPiece(malformedOver);
  assert.equal(sanitized.status, 'gameover');
  assert.equal(sanitized.activePiece, null);
  assert.deepEqual(sanitized.nextQueue, malformedOver.nextQueue);
  assert.deepEqual(sanitized.remainingBag, malformedOver.remainingBag);
  assert.deepEqual(sanitized.rng, malformedOver.rng);
  assert.equal(sanitized.pieceCounter, malformedOver.pieceCounter);
});

test('lockActivePiece preserves gameover and paused states without mutating board or queue', () => {
  const base = createGame(7);
  const paused = pauseGame(base);
  assert.equal(lockActivePiece(paused), paused);

  const over: GameState = { ...base, status: 'gameover', activePiece: null };
  assert.equal(lockActivePiece(over), over);

  const malformedOver: GameState = { ...base, status: 'gameover' };
  const sanitized = lockActivePiece(malformedOver);
  assert.equal(sanitized.status, 'gameover');
  assert.equal(sanitized.activePiece, null);
  assert.deepEqual(sanitized.board, malformedOver.board);
  assert.deepEqual(sanitized.nextQueue, malformedOver.nextQueue);
});

test('seeded deterministic simulation across multiple seeds and mid-game snapshot restoration', () => {
  function runScript(
    initial: GameState,
    startStep: number,
    totalSteps: number
  ): { finalState: GameState; snapshots: GameState[]; pieceSeq: TetrominoType[] } {
    let s = initial;
    const snapshots: GameState[] = [s];
    const pieceSeq: TetrominoType[] = s.activePiece ? [s.activePiece.type] : [];
    let prevPieceId = s.activePiece?.id ?? -1;

    for (let i = startStep; i < totalSteps; i += 1) {
      if (s.status !== 'running') break;
      const pick = (i * 2654435761) % 100;
      let res = tickGravity(s);
      if (pick < 25) {
        const r = moveLeft(s);
        if (r.ok) res = r;
      } else if (pick < 50) {
        const r = moveRight(s);
        if (r.ok) res = r;
      } else if (pick < 70) {
        const r = rotateClockwise(s);
        if (r.ok) res = r;
      } else if (pick < 82) {
        const r = softDrop(s);
        if (r.ok) res = r;
      } else if (pick < 90) {
        const r = hardDrop(s);
        if (r.ok) res = r;
      }
      s = res.state;
      snapshots.push(s);
      if (s.activePiece && s.activePiece.id !== prevPieceId) {
        pieceSeq.push(s.activePiece.type);
        prevPieceId = s.activePiece.id;
      }
    }
    return { finalState: s, snapshots, pieceSeq };
  }

  for (const seed of [42, 1337, 2024]) {
    const a = runScript(createGame(seed), 0, 400);
    const b = runScript(createGame(seed), 0, 400);
    assert.deepEqual(a.pieceSeq, b.pieceSeq);
    assert.equal(JSON.stringify(a.finalState), JSON.stringify(b.finalState));

    // Mid-game snapshot resumption produces the exact same continuation.
    const midIndex = Math.floor(a.snapshots.length / 2);
    const midCopy = JSON.parse(JSON.stringify(a.snapshots[midIndex])) as GameState;
    const resumed = runScript(midCopy, midIndex, 400);
    assert.equal(JSON.stringify(resumed.finalState), JSON.stringify(a.finalState));
  }
});
