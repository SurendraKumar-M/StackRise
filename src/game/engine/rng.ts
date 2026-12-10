import { RngState } from './types';

export interface Rng {
  next(): number;
  getState(): RngState;
}

function step(state: number): number {
  let x = state >>> 0;
  x ^= (x << 13) & 0xffffffff;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= (x << 5) & 0xffffffff;
  return x >>> 0;
}

function normalizeSeed(seed: number): number {
  const value = seed >>> 0;
  return value === 0 ? 0x1a2b3c4d : value;
}

export function createRng(seed: number): Rng {
  let state = normalizeSeed(seed);
  return {
    next(): number {
      state = step(state);
      return state;
    },
    getState(): RngState {
      return { state };
    },
  };
}

export function rngFromState(state: RngState): Rng {
  let current = normalizeSeed(state.state);
  return {
    next(): number {
      current = step(current);
      return current;
    },
    getState(): RngState {
      return { state: current };
    },
  };
}
