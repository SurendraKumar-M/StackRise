import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDropScore, calculateLineScore, getGravityInterval, updateLevel } from './scoring';

test('line clear scoring table', () => {
  assert.equal(calculateLineScore(0), 0);
  assert.equal(calculateLineScore(1), 100);
  assert.equal(calculateLineScore(2), 300);
  assert.equal(calculateLineScore(3), 500);
  assert.equal(calculateLineScore(4), 800);
  assert.equal(calculateLineScore(5), 0);
});

test('drop scoring multiplies distance by points per cell', () => {
  assert.equal(calculateDropScore(3, 2), 6);
  assert.equal(calculateDropScore(1, 1), 1);
});

test('level increases by one every 10 cleared lines', () => {
  assert.equal(updateLevel(0), 1);
  assert.equal(updateLevel(9), 1);
  assert.equal(updateLevel(10), 2);
  assert.equal(updateLevel(19), 2);
  assert.equal(updateLevel(20), 3);
});

test('gravity interval decreases by 70 ms per level and never drops below 100 ms', () => {
  assert.equal(getGravityInterval(1), 800);
  assert.equal(getGravityInterval(2), 730);
  assert.equal(getGravityInterval(10), 170);
  assert.equal(getGravityInterval(11), 100);
  assert.equal(getGravityInterval(12), 100);
  assert.equal(getGravityInterval(50), 100);
  assert.equal(getGravityInterval(0), 800);
});

test('scoring helpers clamp negative drop distances and line counts safely', () => {
  assert.equal(calculateDropScore(-3, 2), 0);
  assert.equal(updateLevel(-5), 1);
  assert.equal(calculateLineScore(-1), 0);
});
