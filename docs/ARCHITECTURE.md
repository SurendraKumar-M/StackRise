# Architecture

This document describes the architecture of the StackRise falling-block game. Phase 0 (foundation) and Phase 1 (pure TypeScript game engine in `src/game/engine/`) are implemented; Phases 2–6 remain planned.

## Overview

StackRise is a single-player falling-block puzzle:

- 10-column × 20-visible-row board (22 logical rows including 2 hidden spawn rows).
- Seven standard tetrominoes (the I, O, T, S, Z, J, and L pieces).
- Gravity, left/right movement, SRS clockwise rotation with wall/floor kicks, soft/hard drop, collision detection, piece locking, horizontal line clearing, scoring, increasing levels, seeded seven-piece random-bag generation, and game-over detection.

The architecture is deliberately split into layers so that the game logic runs and is tested without any React Native or Expo dependency.

## Constraints

- Expo SDK 58, React Native 0.88, React 19. TypeScript strict mode is enabled in `tsconfig.json`.
- No gameplay UI implementation in Phase 1.
- No backend.
- No advertising integration.
- No native folder modifications unless required and approved (the project uses Continuous Native Generation; `ios/` and `android/` do not exist).
- No duplicate or unnecessary dependencies. Install packages with `npx expo install <package>` so versions stay SDK-compatible.

## Layer overview

| Layer               | Responsibility                                                                                                                                  | Location (planned)                     | Depends on                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------- |
| Game engine         | Pure TypeScript game logic: board, pieces, gravity, movement, rotation, collision, locking, line clears, scoring, levels, random bag, game over | `src/game/engine/`                     | None (framework-agnostic)                                |
| Game controller     | React hook that owns the engine loop, input dispatch, and state updates for the UI                                                              | `src/game/` or `src/state/`            | Game engine, React                                       |
| UI                  | Expo Router screens and components that render the board, the active piece, the HUD, and input handling                                         | `src/app/`, `src/components/`          | Game controller, React Native, Expo Router               |
| Persistence         | Save and restore game progress (scores, settings) using `expo-sqlite`                                                                           | `src/storage/`                         | `expo-sqlite` (phase 3)                                  |
| Presentation polish | Animations, audio, haptics, and visual effects                                                                                                  | `src/components/`, `src/hooks/`        | Reanimated, expo-haptics, expo-audio (phase 4)           |
| Ads                 | Rewarded advertisement integration                                                                                                              | `src/ads/` or config plugins (phase 5) | Native ad SDK via Expo config plugin / development build |

## Layer 1: Game engine (implemented)

The engine is a pure TypeScript module tree under `src/game/engine/` with zero React, React Native, Expo, timer, or `Math.random()` dependencies. All state transitions are pure and immutable, operating on `GameState`. UI code only reads state and dispatches input actions.

Implemented modules:

- `src/game/engine/types.ts` — core types (`TetrominoType`, `RotationState`, `GameStatus`, `GameState`, `ActivePiece`, `Board`, `EngineActionResult`, `RngState`, `PieceBag`).
- `src/game/engine/constants.ts` — board dimensions (`10` columns × `20` visible rows + `2` hidden spawn rows = `22` logical rows), spawn origins, scoring, level, preview count (`3`), and gravity interval constants.
- `src/game/engine/board.ts` — immutable `22 × 10` board creation, integer bounds checks, cell read/write, and `getVisibleBoard` (`20 × 10` visible projection).
- `src/game/engine/tetrominoes.ts` — the seven tetromino definitions (`I`, `O`, `T`, `S`, `Z`, `J`, `L`), four SRS-compatible rotation states per piece, bounding-box clockwise rotation, and horizontal spawn origins (`x = 3, y = 0`; `x = 4, y = 0` for `O`).
- `src/game/engine/collision.ts` — `isColliding`, `canPlacePiece`, and `isGrounded` checks against walls, floor, ceiling, occupied cells, and hidden spawn rows.
- `src/game/engine/rotation.ts` — `tryRotatePiece` with 5-offset SRS clockwise kick tables (`STANDARD_KICKS` for `J/L/S/T/Z`, `I_KICKS` for `I`, single `(0, 0)` offset for invariant `O`).
- `src/game/engine/rng.ts` — deterministic serializable/restorable xorshift32 PRNG (`createRng`, `rngFromState`).
- `src/game/engine/piece-bag.ts` — deterministic Fisher-Yates seven-piece bag generator (`createBag`).
- `src/game/engine/line-clear.ts` — `findCompletedLines` and `clearCompletedLines` (removes completed rows and prepends empty rows at the top so remaining rows and hidden rows shift downward).
- `src/game/engine/scoring.ts` — line-clear base scores (`0, 100, 300, 500, 800`), drop score helpers (`1/cell` soft drop, `2/cell` hard drop), level progression (`1 + floor(totalLines / 10)`), and gravity interval (`max(100, 800 - (level - 1) * 70)` ms).
- `src/game/engine/movement.ts` — `moveLeft`, `moveRight`, `rotateClockwise`, `softDrop`, and `hardDrop`.
- `src/game/engine/gravity.ts` — `tickGravity` (moves active piece down one row or locks it when grounded).
- `src/game/engine/game-engine.ts` — `createGame`, `spawnNextPiece`, `lockActivePiece`, `startGame`, `pauseGame`, `resumeGame`, 3-piece preview queue replenishment, and top-out game-over detection.
- `src/game/engine/index.ts` — public barrel exports for the engine.

Engine rules implemented:

- Pieces are tetrominoes (4 unique cells each, 4 rotation states).
- The logical board is `10` columns × `22` rows (`0..1` are hidden spawn rows; `2..21` are the `20` visible rows projected by `getVisibleBoard`).
- Pieces spawn centered horizontally inside the hidden spawn rows (`y = 0..1`).
- Pieces fall one row per gravity tick; players move left/right, rotate clockwise with SRS kicks, soft drop (`+1` pt/cell), or hard drop (`+2` pts/cell and immediate lock).
- A piece locks when grounded on a gravity tick or immediately on hard drop.
- Completed rows clear simultaneously, rows above shift downward, and scoring awards `base * level`; levels increase every 10 cleared lines.
- Each 7-bag contains all 7 tetromino types exactly once via deterministic Fisher-Yates shuffling; reading the 3-piece `nextQueue` does not consume RNG calls.
- Game over (`status: 'gameover'`, `activePiece: null`) occurs when a newly spawned piece collides at its spawn position.

### Architectural adjustments from initial plan

- **Modular pure functions instead of a stateful class:** Rather than a single `engine.ts` class, the engine is split into single-responsibility modules under `src/game/engine/` operating via immutable `GameState` transitions. This makes replay, snapshot restoration, and React controller integration simpler and safer.
- **Logical 22-row board with visible projection:** Added `HIDDEN_ROWS = 2` (`TOTAL_ROWS = 22`) and `getVisibleBoard()` so pieces spawn cleanly above the visible playfield without premature top-out.
- **Standard 7-bag boundary behavior:** Each 7-piece bag guarantees all seven shapes appear once without duplicates within a bag; consecutive bags are shuffled independently, which matches standard guideline 7-bag behavior.
- **Node test runner via `tsx --test`:** Configured `"test": "tsx --test"` in `package.json` using Node's built-in `node:test` and `node:assert/strict` so engine tests run directly in TypeScript with zero extra test-framework dependencies.

## Layer 2: Game controller

A React hook (for example `useFallingBlocks`) wires the engine to React state:

- Creates the engine on mount.
- Advances gravity on a timer (or via a game loop with requestAnimationFrame).
- Dispatches player input (left, right, rotate, soft drop, hard drop/rotate on tap) to the engine.
- Maps engine results (piece locked, lines cleared, score/level changes) into React state for rendering.
- Exposes the current board, active piece, score, level, lines, and game-over state to the UI.

Input handling should use the already-installed `react-native-gesture-handler` and/or `Pressable` handlers depending on the control scheme chosen in phase 2. Per the animation skill rules, any finger-driven motion must use shared values and worklets (Reanimated), not `PanResponder` or per-frame `setState`.

## Layer 3: UI

Routes live in `src/app/` (Expo Router file-based routing). Non-route code stays outside `src/app/`.

Planned routes:

- `/` (home / game entry, currently the template index).
- `/game` (the falling-blocks game screen, added in phase 2).

The game screen renders:

- The board (grid of cells).
- The active piece.
- The HUD (score, level, lines, next piece preview).
- Controls (left, right, rotate, soft drop, restart).

The board should render from engine state (a cell grid), not by manually animating piece positions.

## Layer 4: Persistence (phase 3)

Use `expo-sqlite` (recommended version ~58.0.18 for SDK 58; install with `npx expo install expo-sqlite`). Store:

- High scores.
- Settings (if any).
- Current level/score/line counters for resume.

Use migrations (`PRAGMA user_version` or a migration table) rather than schema changes without versioning. The database is created lazily and accessed through `SQLiteProvider`/`useSQLiteContext()` or `openDatabaseAsync()`.

## Layer 5: Presentation polish (phase 4)

- Animations: Reanimated (already a dependency, version 4.7.1) for piece drop, line clear, and lock animations.
- Haptics: `expo-haptics` (planned dependency).
- Audio: `expo-audio` or another Expo audio module (planned dependency).
- Respect reduced motion settings (`useReducedMotion`).

## Layer 6: Rewarded advertisements (phase 5)

Rewarded ads require native code, so they cannot run in Expo Go. They will be integrated in phase 5 only, using an Expo config plugin or a development build (`eas build --profile development`). No ad SDK or plugin is configured in this phase.

## Dependency policy

Only add dependencies via `npx expo install <package>`. Do not add duplicate or unnecessary dependencies.

## Conventions

- TypeScript strict mode is on.
- Path alias `@/*` maps to `./src/*`.
- Files use kebab-case (for example `tetrominoes.ts`).
- Non-route code lives outside `src/app/`.
- ESLint (flat config) and Prettier enforce style; run `npm run format` before committing.

## Current (phase 1) layout

```
app.json
package.json
tsconfig.json
eslint.config.js
.prettierrc
.prettierignore
src/
  app/          # Expo Router routes (template)
  game/
    engine/     # Pure TypeScript game engine + unit & simulation tests
  components/   # template components
  hooks/
  constants/
  types/        # ambient declarations (CSS modules)
docs/
README.md
AGENTS.md
```
