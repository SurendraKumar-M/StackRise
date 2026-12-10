import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TETROMINOES,
  getGridSize,
  getRotationStates,
  getRotationStateCells,
  getTetromino,
  getPieceCells,
  getSpawnOrigin,
  rotateCellsClockwise,
  TETROMINO_TYPE_LIST,
} from './tetrominoes';
import { HIDDEN_ROWS } from './constants';
import { ActivePiece } from './types';

test('all seven tetromino types are defined', () => {
  assert.equal(TETROMINO_TYPE_LIST.length, 7);
  assert.deepEqual(Object.keys(TETROMINOES).sort(), [...TETROMINO_TYPE_LIST].sort());
});

test('every tetromino has four rotation states with four unique cells each', () => {
  for (const type of TETROMINO_TYPE_LIST) {
    const definition = TETROMINOES[type];
    assert.equal(definition.states.length, 4);
    for (const state of definition.states) {
      assert.equal(state.length, 4);
      const keys = state.map((cell) => `${cell.x},${cell.y}`);
      assert.equal(new Set(keys).size, 4);
    }
  }
});

test('rotating a state clockwise yields the next state and four rotations restore original geometry', () => {
  for (const type of TETROMINO_TYPE_LIST) {
    if (type === 'O') {
      continue;
    }
    const gridSize = getGridSize(type);
    const states = getRotationStates(type);
    for (let k = 0; k < 3; k += 1) {
      const current = states[k];
      const next = rotateCellsClockwise(current, gridSize);
      assert.equal(next.length, 4);
      assert.deepEqual(next, states[k + 1]);
    }
    const wrapped = rotateCellsClockwise(states[3], gridSize);
    assert.deepEqual(wrapped, states[0]);
  }
});

test('O-piece rotation states are identical', () => {
  const states = getRotationStates('O');
  for (const state of states) {
    assert.deepEqual(state, states[0]);
  }
});

test('every tetromino spawns horizontally centered inside the hidden spawn rows', () => {
  for (const type of TETROMINO_TYPE_LIST) {
    const piece: ActivePiece = { id: 1, type, rotation: 0, origin: getSpawnOrigin(type) };
    const cells = getPieceCells(piece);
    assert.equal(cells.length, 4);
    for (const cell of cells) {
      assert.ok(cell.y >= 0 && cell.y < HIDDEN_ROWS, `${type} spawned outside hidden rows`);
      assert.ok(cell.x >= 3 && cell.x <= 6, `${type} spawned off-center at x=${cell.x}`);
    }
  }
});

test('getPieceCells maps rotation state cells through the piece origin', () => {
  const piece: ActivePiece = { id: 1, type: 'I', rotation: 0, origin: { x: 5, y: 5 } };
  assert.deepEqual(getPieceCells(piece), [
    { x: 5, y: 6 },
    { x: 6, y: 6 },
    { x: 7, y: 6 },
    { x: 8, y: 6 },
  ]);
});

test('mutating geometry returned by getRotationStates or getRotationStateCells does not corrupt canonical definitions', () => {
  const expectedState0 = getPieceCells({ id: 1, type: 'T', rotation: 0, origin: { x: 0, y: 0 } });
  const expectedState1 = getPieceCells({ id: 1, type: 'T', rotation: 1, origin: { x: 0, y: 0 } });

  const states = getRotationStates('T');
  states[0][0].x = 999;
  states[0].push({ x: 42, y: 42 });
  states.pop();

  const state1Cells = getRotationStateCells('T', 1);
  state1Cells[0].y = -999;
  state1Cells.length = 0;

  assert.deepEqual(
    getPieceCells({ id: 2, type: 'T', rotation: 0, origin: { x: 0, y: 0 } }),
    expectedState0
  );
  assert.deepEqual(
    getPieceCells({ id: 2, type: 'T', rotation: 1, origin: { x: 0, y: 0 } }),
    expectedState1
  );
  assert.deepEqual(getRotationStates('T')[0], expectedState0);
  assert.deepEqual(getRotationStateCells('T', 1), expectedState1);
});

test('canonical TETROMINOES, getTetromino(), and TETROMINO_TYPE_LIST are deeply frozen', () => {
  assert.equal(Object.isFrozen(TETROMINOES), true);
  assert.equal(Object.isFrozen(TETROMINO_TYPE_LIST), true);
  const def = getTetromino('I');
  assert.equal(Object.isFrozen(def), true);
  assert.equal(Object.isFrozen(def.states), true);
  assert.equal(Object.isFrozen(def.states[0]), true);
  assert.equal(Object.isFrozen(def.states[0][0]), true);

  assert.throws(() => {
    (def.states[0][0] as { x: number }).x = 999;
  }, TypeError);
});
