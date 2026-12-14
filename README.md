# StackRise — Falling Blocks

StackRise is a single-player falling-block puzzle game built with Expo (SDK 58) and Expo Router.

> **Phase 3 complete:** The pure TypeScript falling-block game engine (`src/game/engine/`), the gameplay UI and controller (Phase 2, `src/app/index.tsx` + `src/game/hooks/`), and local SQLite persistence (Phase 3, `src/game/persistence/`) are implemented and verified. The exact unfinished game — including deterministic future pieces — is restored after the app is closed or restarted; player statistics persist across games.

## Implemented engine (Phase 1)

The engine supports:

- A 10-column × 20-visible-row board (with 2 hidden spawn rows, 22 logical rows total).
- Seven standard SRS tetrominoes (`I`, `O`, `T`, `S`, `Z`, `J`, `L`) with four rotation states and wall/floor kicks.
- Gravity ticks, left/right movement, clockwise rotation, soft drop, and hard drop.
- Collision detection (walls, floor, occupied cells, and hidden spawn rows).
- Piece locking and horizontal line clearing with downward compaction.
- Scoring (`100` / `300` / `500` / `800` × level, plus soft/hard drop bonuses) and level progression (every 10 cleared lines, gravity `max(100, 800 - (level - 1) * 70)` ms).
- Deterministic seeded xorshift32 RNG and seven-piece random-bag generation with a 3-piece preview queue.
- Top-out game-over detection.

## Requirements

- Node.js and npm (the project uses `package-lock.json`; there is no `bun.lock`).

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start the dev server:

   ```bash
   npx expo start
   ```

## Commands

| Command                 | Description                                        |
| ----------------------- | -------------------------------------------------- |
| `npm run start`         | Start the Expo dev server.                         |
| `npm run android`       | Start the dev server targeting Android.            |
| `npm run ios`           | Start the dev server targeting iOS.                |
| `npm run web`           | Start the dev server targeting web.                |
| `npm run lint`          | Run ESLint (via `expo lint`).                      |
| `npm run typecheck`     | Run TypeScript type checking (`tsc --noEmit`).     |
| `npm run format`        | Format all files with Prettier.                    |
| `npm run format:check`  | Check formatting with Prettier without writing.    |
| `npm run doctor`        | Run Expo Doctor checks.                            |
| `npm test`              | Run Node unit and simulation tests (`tsx --test`). |
| `npm run reset-project` | Reset the project to a fresh Expo template state.  |

Install packages with the Expo CLI so versions stay SDK-compatible:

```bash
npx expo install <package>
```

## Project structure

- `app.json` — Expo app configuration (name, slug, icon, plugins, experiments).
- `package.json` — dependencies, dev dependencies, and npm scripts.
- `tsconfig.json` — TypeScript configuration (strict mode, `@/*` path alias to `src/*`).
- `eslint.config.js` — ESLint flat config (`eslint-config-expo/flat` + Prettier integration).
- `.prettierrc` / `.prettierignore` — Prettier configuration and ignored paths.
- `src/app/` — Expo Router routes only (every file there is a route).
- `src/game/engine/` — pure TypeScript falling-block game engine and unit tests (no React Native/Expo dependencies).
- `src/components/` — reusable UI components.
- `src/hooks/`, `src/constants/` — shared hooks and constants.
- `src/types/` — ambient TypeScript declarations (CSS modules).
- `docs/` — architecture, roadmap, and development workflow documentation.
- `assets/` — images and icons.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — architecture and layer responsibilities.
- [docs/ROADMAP.md](docs/ROADMAP.md) — planned phases.
- [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) — commands, code style, and agent workflow.

## Agent instructions

All agents (OpenCode, ChatGPT, Google Antigravity, GitHub Copilot) must read and follow [AGENTS.md](AGENTS.md).
