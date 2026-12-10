import { Point } from './types';

export const BOARD_WIDTH = 10;

export const VISIBLE_ROWS = 20;

export const HIDDEN_ROWS = 2;

export const TOTAL_ROWS = 22;

export const INITIAL_GRAVITY_INTERVAL_MS = 800;

export const GRAVITY_DECREASE_PER_LEVEL_MS = 70;

export const MIN_GRAVITY_INTERVAL_MS = 100;

export const LINE_CLEAR_BASE_POINTS: readonly number[] = [0, 100, 300, 500, 800];

export const LINES_PER_LEVEL = 10;

export const SOFT_DROP_POINTS_PER_CELL = 1;

export const HARD_DROP_POINTS_PER_CELL = 2;

export const NEXT_PIECE_PREVIEW_COUNT = 3;

export const DEFAULT_SEED = 1337;

export const SPAWN_ORIGIN: Point = { x: 3, y: 0 };

export const O_SPAWN_ORIGIN: Point = { x: 4, y: 0 };
