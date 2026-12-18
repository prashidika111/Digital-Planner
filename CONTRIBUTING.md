# Contributing

Thanks for your interest in Digital Planner!

## Setup

Requirements: Node.js 22+, and on Windows the **Desktop development with C++** workload from the Visual Studio Build Tools (needed to compile `better-sqlite3`).

```bash
git clone https://github.com/prashidika111/Digital-Planner.git
cd Digital-Planner
npm ci
npm run dev
```

## Before opening a pull request

Make sure all of these pass:

```bash
npm run lint
npm test
npm run build
```

CI runs the same checks on every pull request.

## Guidelines

- Keep changes focused; one topic per pull request.
- Use clear commit messages, e.g. `feat: add habit streaks`, `fix: flush pending saves on close`, `docs: update README`.
- Add or update tests in `tests/` when you change behaviour in `electron/`.
- Keep the renderer sandboxed: all disk and database access goes through the main process via `window.plannerAPI`, with input validation in the IPC handlers.

## Reporting bugs and ideas

Open an issue using the templates. For security problems, see [SECURITY.md](SECURITY.md).
