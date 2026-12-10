import { Rng } from './rng';
import { PieceBag } from './types';
import { TETROMINO_TYPE_LIST } from './tetrominoes';

export function createBag(rng: Rng): PieceBag {
  const types = [...TETROMINO_TYPE_LIST];
  // Fisher-Yates shuffle using the seeded RNG.
  for (let i = types.length - 1; i > 0; i -= 1) {
    const j = rng.next() % (i + 1);
    const tmp = types[i];
    types[i] = types[j];
    types[j] = tmp;
  }
  return { seed: rng.getState().state, types };
}
