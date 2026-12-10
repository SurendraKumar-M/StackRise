This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Project

StackRise is a single-player falling-block puzzle (10-column × 20-row board, seven standard tetrominoes, gravity, left/right movement, rotation, collision detection, piece locking, horizontal line clearing, scoring, increasing levels, seven-piece random-bag generation, game-over detection).

No gameplay implementation yet. The repository contains the project foundation: tooling, configuration, documentation, and the default Expo template screens.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the intended architecture and [docs/ROADMAP.md](docs/ROADMAP.md) for the planned phases.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page and never answer from memory.

## Commands

The project uses npm (`package-lock.json` is present; there is no `bun.lock`).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npm run start              # start the dev server
npm run lint               # lint (expo lint)
npm run typecheck          # tsc --noEmit
npm run format             # prettier --write .
npm run format:check       # prettier --check .
npm run doctor             # expo-doctor
npx expo start              # start the dev server
npx tsc --noEmit           # typecheck
npx expo-doctor            # diagnose dependency and config issues
npx expo install --fix     # fix incompatible package versions
```

Run lint, typecheck, and format checks before declaring any task done.

## Scripts

- `npm run start`, `npm run android`, `npm run ios`, `npm run web` — start the dev server for a target.
- `npm run lint` — ESLint via `expo lint`.
- `npm run typecheck` — TypeScript (`tsc --noEmit`).
- `npm run format` / `npm run format:check` — Prettier write/check.
- `npm run doctor` — Expo Doctor.
- `npm run reset-project` — reset to a fresh Expo template state.

## Code style

- TypeScript strict mode is enabled in `tsconfig.json`.
- Prettier configuration: `.prettierrc`; ignored paths: `.prettierignore`.
- ESLint flat config: `eslint.config.js` (`eslint-config-expo/flat` + `eslint-plugin-prettier/recommended`).
- Path alias `@/*` maps to `./src/*`.
- Files use kebab-case.
- Routes (Expo Router) live in `src/app/`; non-route code lives outside `src/app/`.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `npx eas-cli@latest <command>`.

Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check the available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
- Do not introduce duplicate or unnecessary dependencies. Install packages with `npx expo install <package>`.
- Do not implement gameplay mechanics in the foundation phase. Gameplay is planned in `docs/ROADMAP.md`.

## Agent ecosystem

All agents must read and follow this AGENTS.md and the docs in `docs/`.

- **OpenCode** is the primary implementation agent.
- **ChatGPT** is used for architecture and prompts.
- **Google Antigravity** is used for alternative implementation and visual verification.
- **GitHub Copilot** is used for independent review and development assistance.

No commits or pushes without explicit approval.
