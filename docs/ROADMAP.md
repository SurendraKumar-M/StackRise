# Roadmap

This roadmap defines the intended phases for StackRise. Phase 0 and Phase 1 are complete; Phase 2 (gameplay UI and controls) is next.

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

## Phase 2 — Gameplay UI and controls

Goal: connect the engine to the UI.

Tasks:

- Game screen route (`src/app/game.tsx` or similar).
- Board rendering from engine state.
- HUD (score, level, lines, next piece).
- Input controls (left, right, rotate, soft drop) via `react-native-gesture-handler` / `Pressable`.
- Restart and game-over handling.
- Use the installed animation stack conventions for any motion (Reanimated worklets, not `PanResponder` or per-frame `setState`).

## Phase 3 — SQLite persistence

Goal: persist progress.

Tasks:

- Install `expo-sqlite` (version ~58.0.18 for SDK 58) via `npx expo install expo-sqlite`.
- Store high scores, settings, and resume data.
- Database migrations.
- Load/save integration in the game controller.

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
