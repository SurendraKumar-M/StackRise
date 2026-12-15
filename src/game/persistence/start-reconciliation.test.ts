import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createGame, hardDrop } from '@/game/engine';
import { resolveStartCompletion } from './start-reconciliation';

test('resolveStartCompletion: unchanged latest state is idle', () => {
  const engine = createGame(1);
  const completion = resolveStartCompletion({
    attemptedEngine: engine,
    latestEngine: engine,
    generationAtAttempt: 3,
    currentGeneration: 3,
  });
  assert.equal(completion.kind, 'idle');
});

test('resolveStartCompletion: gameplay during in-flight start saves the latest state', () => {
  const attempted = createGame(1);
  const latest = hardDrop(attempted).state;
  assert.notEqual(latest, attempted);

  const completion = resolveStartCompletion({
    attemptedEngine: attempted,
    latestEngine: latest,
    generationAtAttempt: 1,
    currentGeneration: 1,
  });
  assert.equal(completion.kind, 'save-latest');
  if (completion.kind === 'save-latest') {
    assert.strictEqual(completion.engine, latest);
  }
});

test('resolveStartCompletion: game over during in-flight start finalizes after accounting', () => {
  const attempted = createGame(1);
  const latest = { ...attempted, status: 'gameover' as const, activePiece: null };

  const completion = resolveStartCompletion({
    attemptedEngine: attempted,
    latestEngine: latest,
    generationAtAttempt: 2,
    currentGeneration: 2,
  });
  assert.equal(completion.kind, 'finalize');
  if (completion.kind === 'finalize') {
    assert.strictEqual(completion.engine, latest);
  }
});

test('resolveStartCompletion: a newer start generation retries instead of clearing pending', () => {
  const attempted = createGame(1);
  const latest = hardDrop(attempted).state;

  const completion = resolveStartCompletion({
    attemptedEngine: attempted,
    latestEngine: latest,
    generationAtAttempt: 1,
    currentGeneration: 2,
  });
  assert.equal(completion.kind, 'retry-start');
});

test('resolveStartCompletion: unchanged attempted start that already carries offline score/lines saves latest', () => {
  const attempted = hardDrop(createGame(1)).state;
  const completion = resolveStartCompletion({
    attemptedEngine: attempted,
    latestEngine: attempted,
    generationAtAttempt: 2,
    currentGeneration: 2,
  });
  assert.equal(completion.kind, 'save-latest');
  if (completion.kind === 'save-latest') {
    assert.strictEqual(completion.engine, attempted);
  }
});
