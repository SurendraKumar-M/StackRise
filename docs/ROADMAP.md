# Roadmap

This roadmap defines the intended phases for StackRise. Phase 0, Phase 1, and Phase 2 are complete. Phase 3 implementation is present with fifth-pass audit corrections applied and is **not formally closed** (closure requires passing the fifth correction pass, an independent read-only audit, and any required human/device acceptance); Phase 4 (animation, audio, haptics and polish) has not been started.

## Phase 0 — Foundation and agent setup (Complete)

Goal: establish the project foundation, tooling, documentation, and agent instructions.

Tasks:

- [x] Keep the existing Expo project (SDK 58, Expo Router, TypeScript strict mode).
- [x] Set up ESLint (flat config via `eslint-config-expo/flat`) and Prettier (`.prettierrc`, `.prettierignore`).
- [x] Add npm scripts: `lint`, `typecheck`, `format`, `format:check`, `doctor`.
- [x] Add `expo-doctor` as a dev dependency.
- [x] Document the project: `README.md`, `docs/ARCHITECTURE.md`, this file, `docs/DEVELOPMENT_WORKFLOW.md`.
- [x] Update `AGENTS.md` as the shared project authority for all agents.
- [x] Verify: `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm run doctor`.

## Phase 1 — Pure falling-block engine (Complete)

Goal: implement the game logic without any React Native dependency.

Tasks:

- [x] 10-column × 20-visible-row board model (`22` logical rows including `2` hidden spawn rows, plus visible projection).
- [x] Seven standard tetromino definitions (`I`, `O`, `T`, `S`, `Z`, `J`, `L`) with SRS-compatible rotation states.
- [x] Pure gravity step (`tickGravity`) without internal engine timers.
- [x] Left/right movement, soft drop, hard drop, and clockwise SRS rotation with 5-offset wall/floor kicks and collision detection.
- [x] Piece locking.
- [x] Horizontal line clearing (simultaneous multi-line clear with downward row compaction).
- [x] Scoring (`100/300/500/800` × level, soft/hard drop bonuses) and level progression (every 10 lines, gravity interval `800 ms` down to `100 ms`).
- [x] Seeded deterministic xorshift32 RNG and seven-piece random-bag generation with 3-piece preview queue.
- [x] Top-out game-over detection.
- [x] Unit, deterministic simulation, and static architecture tests (`npm test` via `tsx --test`).

## Phase 2 — Gameplay UI and controls (Complete)

Goal: connect the engine to the UI.

Tasks:

- [x] Game screen route (`src/app/index.tsx`).
- [x] Board rendering from engine state.
- [x] HUD (score, level, lines, next piece).
- [x] Input controls (left, right, rotate, soft drop) via `react-native-gesture-handler` / `Pressable`.
- [x] Restart and game-over handling.
- [x] Use the installed animation stack conventions for any motion (Reanimated worklets, not `PanResponder` or per-frame `setState`).

Closure notes:

- AppState lifecycle hardened: single stable subscription with a pure, unit-tested transition helper (`src/game/hooks/app-state-lifecycle.ts`); backgrounding a running game pauses it, foregrounding never auto-resumes.
- Short viewports supported via an explicit compact layout mode (`computeLayoutMetrics` in `src/game/ui/board-view-model.ts`); the 10x20 board fits 320x480 and 320x568 with reachable controls and a demonstrated hard drop at 320x480.
- Line clearing verified through the running app on device: lines 0 -> 1, score 188 -> 318 (+100 x level 1 + 15 cells x 2 hard drop), rows compacted down one row, gameplay continued.
- Verification: `npm test` 85 passed / 0 failed; typecheck, format check, and lint passed; Expo Doctor 19/20 with the pre-existing package-version mismatch (`expo-router`, `expo`, `@expo/ui`) recorded as a separate maintenance issue. See `verification/phase-2/README.md` for the full evidence bundle.
- The user also manually tested StackRise on a physical device and confirmed it works correctly (recorded as a user-performed smoke test in the verification README, separate from the agent-performed automated/emulator evidence).
- Board swipe gestures were reviewed in code (`.runOnJS(true)` retained with documented rationale in `src/game/components/game-board.tsx`) but were not separately driven on-device during verification; on-screen buttons were used for verification taps.

## Phase 3 — SQLite persistence (Audit corrections — Not closed)

Goal: persist progress.

Tasks:

- [x] Install `expo-sqlite` (~58.0.19 for SDK 58) via `npx expo install expo-sqlite`.
- [x] Store high scores, settings, and resume data.
- [x] Database migrations (`PRAGMA user_version`, schema v2 with v1 → v2 migration).
- [x] Load/save integration in the game controller.

Closure notes:

- Exact unfinished-game restoration: the complete engine `GameState` (board, active piece, preview queue, remaining bag, RNG state, piece counter, score/level/lines, status) is persisted as a versioned, runtime-validated snapshot in `stackrise.db`. Restored games come back paused; gravity resumes only via the explicit Resume action. Deterministic continuation after restore is covered by automated tests and was verified on device (restored board identical cell-for-cell; next spawned piece matched the saved queue).
- Autosave runs after every accepted transition through a serialized, coalescing write queue; session + statistics updates commit in single transactions (`accounted_lines` delta accounting prevents double-counting; failed saves roll back and retry cleanly). Game over finalizes statistics and removes the session atomically.
- Player statistics (high score, best level, lifetime lines, games played) persist across sessions; BEST score is shown in the HUD. Settings storage exists with no UI yet (sound/haptics are Phase 4).
- Recovery: corrupt or unsupported snapshots are quarantined (session cleared, statistics kept, fresh Ready game with a warning); storage failures never crash the app.
- Verification: `npm test` 157 passed / 0 failed; typecheck, format check, and lint passed; Expo Doctor 19/20 with the pre-existing package-version mismatch recorded separately as a maintenance issue. Android manual acceptance (force-stop/relaunch restore, resume, deterministic continuation, restart, live v1→v2 migration, fresh install) was performed on a physical device; see `verification/phase-3/README.md` and `verification/phase-3/evidence/MANIFEST.json`.
- Post-review audit corrections: verification evidence made trackable again (`.gitignore` `/verification` line removed); failed start/finalize writes now stay pending and retry without losing credits or double-counting `games_played`; database initialization retries after failure (lazy loader); background pause enqueues the exact paused snapshot synchronously before flushing (no passive-effect/timer ordering); persisted accounting metadata (`snapshot_version`, `accounted_lines`) is validated against the snapshot; snapshot counters require safe integers; all session/statistics writes use SDK 58 exclusive transactions. Regression tests cover each path, and the corrected background/start/game-over flows were re-verified on a physical device.
- Second audit lifecycle corrections: transitions accepted during an in-flight new-game start are reconciled on completion (generation-tracked, latest-state save / superseded-start retry / finalize-after-accounting via the pure `resolveStartCompletion` helper); new-game accounting resolves before game-over finalization (including after initialization recovery); the controller ref backing background handling updates synchronously at dispatch time (tracked dispatch, no render mutation or passive-effect dependency); snapshot validation enforces safe-integer arithmetic headroom; the Node SQLite test adapter models per-transaction exclusive connections. Regression tests cover deferred-write races, restart-during-start, boundary arithmetic, overlapping exclusive transactions, and concurrent stores; corrected flows were re-verified on a physical device (see `verification/phase-3/README.md`).
- Third audit corrections: superseded-game accounting is retained independently of session-active state (restart captures the previous game whenever one was started, with an owed-games counter so every genuinely started game counts exactly once across initialization failure, delayed starts, restarts, and game over); line deltas are computed from `accounted_lines` read inside the exclusive transaction (concurrent stores cannot double-credit; finalize is idempotent and supersede-safe; stale saves are refused); score validation derives its bound from actual engine arithmetic including level changes, and engine drop/lock/spawn paths guard safe-integer overflow by failing safe instead of corrupting counters; mismatched Phase 3 evidence pairs were marked non-authoritative and recaptured as matched screenshot/dump pairs.
- Fourth correction pass: extracted `StackRisePersistenceCoordinator` with bounded O(1) superseded-game accounting across offline starts/restarts; added schema v2 persisted `session_id` and per-session monotonic `revision` (with v1 → v2 migration preserving existing stats and saves); aligned `validateGameState` and `lockActivePiece` safe-integer checks so legal level-ups near `MAX_SAFE_INTEGER` serialize and parse cleanly; added hook-coordinator integration tests against real SQLite; captured physical-device `pass4-*` verification pairs and generated `verification/phase-3/evidence/MANIFEST.json` with SHA-256 hashes.
- Fifth correction pass (not formally closed; awaiting independent read-only audit and any required human/device acceptance): closed the `expectedPreviousSessionId: null` stale-start bypass in `GameSessionStore.startNewGame`, made invalid-session quarantine cleanup conditional on unchanged `(session_id, revision)` inside an exclusive transaction (`quarantinedDeleted`), fixed the immediate Start-before-passive-effect backgrounding race in `StackRisePersistenceCoordinator` (synchronous start registration + background flush awaiting in-flight start creation and queued paused snapshot), removed `/verification` from `.gitignore` so evidence files are visible to Git, and added deterministic dual-connection/coordinator regression tests. Test total is now 157.

## Phase 4 — Animation, audio, haptics and polish

Goal: make the game feel native.

Tasks:

- Piece drop, lock, and line-clear animations (Reanimated).
- Sound effects and music (Expo audio module).
- Haptics for meaningful actions (one haptic per user action).
- Reduced-motion support.

## Phase 5 — Rewarded advertisements

Goal: add rewarded ads.

Tasks:

- Choose the ad SDK and add it via an Expo config plugin or development build (no Expo Go).
- Implement rewarded ad triggers (for example, revive a game or remove ads).
- Test in a development build.

## Phase 6 — Android QA and release

Goal: ship to Android.

Tasks:

- EAS build profiles (development, production).
- Android QA checklist (rotation, performance, input, line clears, game over).
- Store submission via EAS (TestFlight / Google Play) once ready.
