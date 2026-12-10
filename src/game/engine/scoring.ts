import {
  GRAVITY_DECREASE_PER_LEVEL_MS,
  INITIAL_GRAVITY_INTERVAL_MS,
  LINES_PER_LEVEL,
  LINE_CLEAR_BASE_POINTS,
  MIN_GRAVITY_INTERVAL_MS,
} from './constants';

export function calculateLineScore(lineCount: number): number {
  if (lineCount < 0 || lineCount > LINE_CLEAR_BASE_POINTS.length - 1) {
    return 0;
  }
  return LINE_CLEAR_BASE_POINTS[lineCount];
}

export function calculateDropScore(distance: number, pointsPerCell: number): number {
  return Math.max(0, distance) * pointsPerCell;
}

export function updateLevel(totalLines: number): number {
  return 1 + Math.floor(Math.max(0, totalLines) / LINES_PER_LEVEL);
}

export function getGravityInterval(level: number): number {
  const effectiveLevel = Math.max(1, level);
  return Math.max(
    MIN_GRAVITY_INTERVAL_MS,
    INITIAL_GRAVITY_INTERVAL_MS - (effectiveLevel - 1) * GRAVITY_DECREASE_PER_LEVEL_MS
  );
}
