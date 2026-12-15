# Architecture

This document describes the architecture of the StackRise falling-block game. Phase 0 (foundation), Phase 1 (pure TypeScript game engine in `src/game/engine/`), Phase 2 (gameplay UI), and Phase 3 (local persistence in `src/game/persistence/`) are implemented; Phases 4–6 remain planned.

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
- No manual native folder modifications (the project uses Continuous Native Generation; generated `android/`/`ios/` folders are gitignored build output, never hand-edited).
- No duplicate or unnecessary dependencies. Install packages with `npx expo install <package>` so versions stay SDK-compatible.

## Layer overview

| Layer               | Responsibility                                                                                                                                  | Location (planned)                     | Depends on                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------- |
| Game engine         | Pure TypeScript game logic: board, pieces, gravity, movement, rotation, collision, locking, line clears, scoring, levels, random bag, game over | `src/game/engine/`                     | None (framework-agnostic)                                |
| Game controller     | React hook that owns the engine loop, input dispatch, and state updates for the UI                                                              | `src/game/` or `src/state/`            | Game engine, React                                       |
| UI                  | Expo Router screens and components that render the board, the active piece, the HUD, and input handling                                         | `src/app/`, `src/components/`          | Game controller, React Native, Expo Router               |
| Persistence         | Save and restore the exact unfinished game, player statistics, and settings using `expo-sqlite`                                                 | `src/game/persistence/`                | Game engine types, `expo-sqlite` (phase 3)               |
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

## Layer 4: Persistence (implemented, phase 3)

Local persistence uses `expo-sqlite` (~58.0.19 for SDK 58, installed with `npx expo install expo-sqlite`) in a single database file, `stackrise.db`, opened lazily through `openDatabaseAsync` behind a small structural `SqlDatabase` interface (`src/game/persistence/database.ts`). The pure game engine has no SQLite, React, or timer imports; persistence depends on engine types only. Native module present means the development build must be rebuilt after installation (`npx expo run:android`).

Modules (`src/game/persistence/`):

- `database.ts` — concurrent-safe singleton open (`getStackRiseDatabase`), WAL journal mode, migration run on open; a failed open clears the cache so later callers can retry. All multi-statement writes use SDK 58 exclusive transactions (`withExclusiveTransactionAsync` on a separate connection, threading the provided `txn` handle through repository calls), so concurrent single-statement writers on the main connection (e.g. settings upserts) can never join, interleave with, or roll back alongside session/statistics transactions. The session store's serialized queue provides the application-level ordering on top of that isolation.
- `lazy-store.ts` — retryable lazy store loader used by the hook: concurrent callers share one open attempt, success is cached, and failure clears the in-flight promise so a later game transition retries initialization instead of leaving storage permanently unavailable.
- `session-id.ts` — unique persisted session identifier generator (`createSessionId()`).
- `schema.ts` — table DDL for schema version 2.
- `migrations.ts` — versioned migrations via `PRAGMA user_version` (currently version 2; handles v0→v2 and v1→v2 via transactional `ALTER TABLE`); idempotent, transactional, and refuses databases newer than the build supports.
- `game-snapshot.ts` — the versioned snapshot contract (pure TypeScript, no I/O).
- `game-repository.ts` / `stats-repository.ts` / `settings-repository.ts` — parameterized-SQL row access for the three tables.
- `autosave-queue.ts` — serialized write queue with newest-save coalescing (see Autosave below).
- `session-store.ts` — orchestrates hydration loads, autosaves, new-game starts, and game-over finalization keyed by `sessionId` and monotonic `revision`.
- `node-sqlite-adapter.ts` — test-only adapter over Node's built-in `node:sqlite` so repository/migration/transaction tests execute real SQL under `tsx --test` without the native module.

### Schema (version 2)

- `game_session` — singleton row (`id = 1`): `session_id`, `revision` (monotonic per-session counter starting at `1`), `snapshot_version`, `snapshot_json`, `accounted_lines` (lifetime-stat lines already credited for this session), `saved_at`. At most one unfinished game exists.
- `player_stats` — singleton row: `high_score`, `best_level`, `lifetime_lines`, `games_played`, `updated_at`.
- `app_settings` — `key` primary key, `value_json`, `updated_at`. Storage foundation only; no settings UI exists yet (sound/haptics are Phase 4), and no settings are read by gameplay yet.

### Snapshot contract

`PersistedGameSnapshotV1` is `{ snapshotVersion: 1, savedAt, gameState }`, serialized as JSON. `gameState` is the complete engine `GameState` — board (22x10 locked cells), active piece (id/type/rotation/origin), 3-piece preview queue, remaining bag, RNG seed and live RNG state, score, level, total lines, status, and piece counter — so future piece generation after a restore is deterministic and identical to uninterrupted play (covered by a dedicated continuation test).

Deserialization never casts parsed JSON. `parseGameSnapshot` rebuilds the state field by field and enforces engine invariants: board dimensions and cell coordinates, valid piece types/rotations, placeable active piece, preview queue shape (fresh pieces at spawn origins), distinct bag entries, uint32 RNG state, level consistent with total lines, and status/active-piece consistency. All counters, scores, ids, coordinates, and timestamps must additionally be **safe integers** (`Number.isSafeInteger`), matching the engine's exact safe-integer arithmetic guards (`hardDrop`/`softDrop` refuse out-of-range drop points, `lockActivePiece` guards `linePoints`, `nextScore`, and `nextTotalLines` and fails safe to a consistent game-over state on overflow, and spawn paths never mint ids past `MAX_SAFE_INTEGER`). Because the engine rejects or fails safe at unsafe boundaries directly rather than relying on tighter synthetic headroom subtractions, any state the engine can legally produce (including a Tetris level-up near `MAX_SAFE_INTEGER`) serializes and parses cleanly while ordinary scoring remains unchanged. RNG fields keep their uint32 range checks. Rebuilt objects are fresh; the parsed input is never mutated or retained. A `gameover` snapshot is not a resumable session and is treated as unusable at load time. The session row's own metadata is validated against the parsed snapshot at load: `session_id` must be non-empty, `revision` must be a safe positive integer, `snapshot_version` must match the snapshot version, and `accounted_lines` must be a safe nonnegative integer not exceeding the snapshot's total lines — inconsistent metadata quarantines the session like a corrupt snapshot (statistics preserved).

### Hydration and restore

On startup the hook initializes the database (through the retryable lazy loader), runs migrations, loads stats and any saved session, and validates the snapshot. A valid snapshot is dispatched through the controller's `HYDRATE` action **before** hydration is marked complete, which also gates all autosaves — the initial default state can never overwrite a saved game, and Start/Restart are ignored while hydration is pending (the screen shows a loading overlay meanwhile). Restored games are normalized to paused (`HYDRATE` pauses a saved running state), so gravity never resumes from elapsed wall-clock time; the existing paused overlay offers Resume (same piece, same board) or Restart (fresh game replacing the session). If initialization fails, the game remains playable and later transitions retry opening/initializing storage rather than leaving persistence permanently disabled.

### Autosave

After every accepted engine transition (gravity tick, move, rotate, soft/hard drop, pause, and background-triggered pause), the hook's autosave effect hands the new engine state to the session store. Writes are serialized through `AutosaveQueue`: operations run in submission order, and snapshot saves coalesce so only the newest scheduled save executes — an older pending save can never overwrite a newer snapshot. Gameplay never blocks on a write. On AppState backgrounding, the existing lifecycle pause dispatches first, then a deferred `flush()` waits for the write queue to drain before the process can be suspended.

Each save runs in one exclusive SQLite transaction: verify `existingRow.session_id === sessionId` and monotonic `nextRevision > existingRow.revision` (with `Number.isSafeInteger(nextRevision)` guarding revision exhaustion), credit progress (high score / best level maxima, lifetime lines by delta against the session's `accounted_lines` **read authoritatively from the persisted row inside that transaction**, never from a per-instance cache), and upsert the session snapshot with the new revision and accounted count. A save whose `session_id` does not match, whose revision is stale (`nextRevision <= existingRow.revision`), or where the session row is absent/finalized is refused rather than regressing state (even at equal line counts), regressing accounting, or resurrecting a finalized session. The hook delegates lifecycle and offline recovery orchestration to `StackRisePersistenceCoordinator` (`src/game/hooks/stack-rise-persistence-coordinator.ts`): new starts and restarts generate a fresh `session_id`, ignore repeated `startNewGame()` calls once the game has left Ready, fold genuinely superseded offline games into bounded O(1) pending aggregates (`unpersistedAggregate` / `whileInFlightAggregate`), and consume only actually committed aggregates when SQLite confirms success. A start generation counter plus `resolveStartCompletion` (`src/game/persistence/start-reconciliation.ts`) reconcile transitions accepted while a start is in flight, and `handleAppStateChange` synchronously captures and enqueues a `PAUSE` snapshot (even before an in-flight start completes) prior to flushing. Save failures surface as a non-blocking warning banner while the in-memory game stays playable.

### Statistics integrity

- `games_played` increments exactly once per genuinely new game (first Start or Restart), inside the same transaction that credits any replaced session and writes the new session. Resume/restore never increments it.
- `high_score` and `best_level` are monotonic maxima, updated on every save.
- `lifetime_lines` grows by `current totalLines - accounted_lines` per transaction; repeated saves of unchanged progress credit zero.
- Game over finalizes atomically: remaining delta (against the transactionally read `accounted_lines`) + maxima are credited and the session row is deleted in one transaction. Finalization is idempotent and supersede-safe (no row, or a row with a different `session_id`, is a no-op). Statistics survive session clearing, restart, and game over.
- The persistent best score is shown in the HUD as a BEST stat (existing responsive layout unchanged; stat cards share one row).

### Recovery behavior

Corrupt, unsupported-version, or gameover snapshots are quarantined at load: only the invalid session row is deleted, player statistics are preserved, a restrained warning is shown, and the game starts at the existing Ready screen. Database open/migration failures are caught the same way (playable fresh game, warning shown, autosave attempts keep failing non-blockingly and retry on later transitions). Initialization failure never crashes the app.

### Testing

Snapshot round-trip and rejection tests, SQL repository/migration/transaction tests against real dual-connection SQLite (`node:sqlite` adapter), autosave-queue ordering/coalescing/failure tests, session-store identity/revision/accounting tests (same-seed isolation, equal-line stale-revision rejection, exactly-once games/lines, rollback, retry), `StackRisePersistenceCoordinator` lifecycle integration tests, controller `HYDRATE` tests, and deterministic-continuation tests all run under the existing `tsx --test` suite with no native-module dependency.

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

## Current layout (phase 3)

```
app.json
package.json
tsconfig.json
eslint.config.js
.prettierrc
.prettierignore
src/
  app/          # Expo Router routes (game screen)
  game/
    engine/       # Pure TypeScript game engine + unit & simulation tests
    persistence/  # expo-sqlite schema, migrations, snapshot, repositories, session store + tests
    hooks/        # Game controller reducer + React hook (gravity, lifecycle, persistence wiring)
    components/   # Board, HUD, controls, overlays
    ui/           # Board view-model, layout metrics, theme
  components/   # template components
  hooks/
  constants/
  types/        # ambient declarations (CSS modules)
docs/
verification/
  phase-2/      # Phase 2 device/emulator evidence
  phase-3/      # Phase 3 persistence acceptance evidence
README.md
AGENTS.md
```
