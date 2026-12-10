import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, rngFromState } from './rng';

test('identical seeds produce identical sequences', () => {
  const a = createRng(1234);
  const b = createRng(1234);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(a.next(), b.next());
  }
});

test('rng state is serializable and restorable', () => {
  const rng = createRng(99);
  rng.next();
  rng.next();
  const state = rng.getState();
  const restored = rngFromState(state);
  assert.equal(restored.next(), rng.next());
  assert.deepEqual(restored.getState(), rng.getState());
});

test('seed zero is normalized to a non-zero deterministic sequence', () => {
  const a = createRng(0);
  const b = createRng(0);
  for (let i = 0; i < 10; i += 1) {
    const val = a.next();
    assert.notEqual(val, 0);
    assert.equal(val, b.next());
  }
});
