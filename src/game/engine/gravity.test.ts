import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, pauseGame, tickGravity } from './index';
import { setCell } from './board';
import { getPieceCells } from './tetrominoes';
import { GameState } from './types';

test('tickGravity locks a piece on top of existing blocks and spawns the next piece', () => {
  const base = createGame(10);
  let board = base.board;
  board = setCell(board, 4, 15, { x: 4, y: 15 });
  board = setCell(board, 5, 15, { x: 5, y: 15 });

  const state: GameState = {
    ...base,
    board,
    activePiece: { id: 99, type: 'O', rotation: 0, origin: { x: 4, y: 13 } },
  };
  const cells = getPieceCells(state.activePiece!);
  const result = tickGravity(state);

  assert.equal(result.ok, true);
  for (const cell of cells) {
    assert.notEqual(result.state.board[cell.y][cell.x], null);
  }
  assert.ok(result.state.activePiece);
  assert.notEqual(result.state.activePiece.id, 99);
});

test('tickGravity does not advance when paused or gameover', () => {
  const base = createGame(10);
  const paused = pauseGame(base);
  const pausedRes = tickGravity(paused);
  assert.equal(pausedRes.ok, false);
  assert.equal(pausedRes.reason, 'blocked');
  assert.equal(pausedRes.state, paused);

  const over: GameState = { ...base, status: 'gameover', activePiece: null };
  const overRes = tickGravity(over);
  assert.equal(overRes.ok, false);
  assert.equal(overRes.reason, 'gameover');
  assert.equal(overRes.state, over);
});
