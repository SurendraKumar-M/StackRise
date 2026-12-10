# Development Workflow

This document describes how to set up, verify, and work in this project. All agents must follow [AGENTS.md](../AGENTS.md).

## Setup

```bash
npm install
npx expo start
```

The project uses npm (there is a `package-lock.json`; there is no `bun.lock`).

## Commands

| Command                                           | What it does                                         |
| ------------------------------------------------- | ---------------------------------------------------- |
| `npm run start`                                   | Start the Expo dev server.                           |
| `npm run android` / `npm run ios` / `npm run web` | Start the dev server for a specific platform target. |
| `npm run lint`                                    | Run ESLint (`expo lint`).                            |
| `npm run typecheck`                               | Run TypeScript type checking (`tsc --noEmit`).       |
| `npm run format`                                  | Format all files with Prettier.                      |
| `npm run format:check`                            | Check formatting with Prettier without writing.      |
| `npm run doctor`                                  | Run Expo Doctor checks.                              |
| `npm run reset-project`                           | Reset the project to a fresh Expo template state.    |

Install packages with the Expo CLI so versions stay SDK-compatible:

```bash
npx expo install <package>
```

## Code style

- TypeScript strict mode is enabled in `tsconfig.json`.
- Prettier configuration is in `.prettierrc`; ignored paths are in `.prettierignore`.
- ESLint uses the flat config in `eslint.config.js`: `eslint-config-expo/flat` plus the Prettier integration (`eslint-plugin-prettier/recommended`). Formatting is enforced by Prettier both through ESLint and through `npm run format:check`.
- Path alias `@/*` maps to `./src/*`.
- Files use kebab-case.
- Routes (Expo Router) live in `src/app/`; non-route code lives outside `src/app/`.

## Verification checklist

Run these before declaring any task done:

```bash
npm run format:check
npm run typecheck
npm run lint
npm run doctor
```

Run `npm run format` to apply formatting changes.

## Git and commits

- No commits or pushes without explicit approval.

## Agent roles

- **OpenCode** is the primary implementation agent.
- **ChatGPT** is used for architecture and prompts.
- **Google Antigravity** is used for alternative implementation and visual verification.
- **GitHub Copilot** is used for independent review and development assistance.

All agents must read and follow [AGENTS.md](../AGENTS.md) and the docs in [docs/ARCHITECTURE.md](ARCHITECTURE.md) and [docs/ROADMAP.md](ROADMAP.md).
