import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from './rng';
import { createBag } from './piece-bag';
import { TETROMINO_TYPE_LIST } from './tetrominoes';

test('bag contains all seven tetromino types exactly once', () => {
  const bag = createBag(createRng(5));
  assert.equal(bag.types.length, 7);
  assert.deepEqual([...bag.types].sort(), [...TETROMINO_TYPE_LIST].sort());
});

test('identical seeds produce identical bags', () => {
  const a = createBag(createRng(77));
  const b = createBag(createRng(77));
  assert.deepEqual(a.types, b.types);
});

test('consecutive bags each contain all seven shapes exactly once', () => {
  const rng = createRng(31415);
  for (let bagIndex = 0; bagIndex < 10; bagIndex += 1) {
    const bag = createBag(rng);
    assert.equal(bag.types.length, 7);
    assert.deepEqual([...bag.types].sort(), [...TETROMINO_TYPE_LIST].sort());
  }
});
