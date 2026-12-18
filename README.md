# Digital Planner

**An offline Windows desktop planner: notes, tasks, journal, habits and goals in one local-first app.**

[![Release](https://img.shields.io/github/v/release/prashidika111/Digital-Planner?style=flat-square)](https://github.com/prashidika111/Digital-Planner/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/prashidika111/Digital-Planner/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/prashidika111/Digital-Planner/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2B-0078D6?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-desktop-47848F?style=flat-square)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?style=flat-square)

Digital Planner is a lightweight "second brain" for everyday life. Instead of scattering notes, reminders, schedules, journaling and task lists across separate apps, you keep them together, organised by the area of life they belong to. There is no account, no cloud and no internet connection required. Your data stays on your computer.

**[Download the latest release](https://github.com/prashidika111/Digital-Planner/releases/latest)**

---

## Features

- **Home dashboard**: category navigation, daily routine, schedule, to-dos and an animated flip clock
- **Categories and entries**: organise anything (academics, projects, career, research) into categories, each holding expandable entries and reminders
- **Notebook-style pages**: lined pages, multiple pages per entry, and a rich-text editor with formatting controls
- **Embedded to-dos**: global tasks on the dashboard, plus tasks that live inside a specific entry
- **Tags and attachments**: tag entries and attach images, PDFs and documents
- **Journal, habits and goals**: daily reflection, habit completions tracked over time, and longer-term goals
- **Search and Trash**: search across the planner; deleted items are soft-deleted and recoverable
- **Autosave**: changes save about 450 ms after you stop typing, with a live `Saving...` / `Saved.` indicator
- **Backups and export**: automatic daily backups, manual backups, and export to JSON, Markdown or PDF
- **Four themes**: light, matcha, strawberry and dark
- **Real password protection**: scrypt-hashed password plus an offline recovery key

## Install

1. Download `Digital-Planner-Setup-1.0.0.exe` from the [latest release](https://github.com/prashidika111/Digital-Planner/releases/latest).
2. Run it. Because the installer is not code-signed, Windows SmartScreen may warn you. Click **More info**, then **Run anyway**.
3. Launch **Digital Planner** from the Start Menu or Desktop shortcut.

Requires Windows 10 or later. No browser, terminal or internet connection is needed. The release notes include a SHA-256 checksum so you can verify the download.

## Run from source

**Prerequisites**

- Node.js 22 or later
- Windows build tools for the native SQLite module (`better-sqlite3`): install the **Desktop development with C++** workload from the Visual Studio Build Tools installer

```bash
git clone https://github.com/prashidika111/Digital-Planner.git
cd Digital-Planner
npm install
npm run dev
```

`npm run dev` starts Vite, waits for `http://localhost:5173`, then launches Electron.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start Vite and Electron in development |
| `npm run lint` | Run ESLint |
| `npm test` | Run the automated test suites (`node:test`) |
| `npm run build` | Build the React app into `dist/` |
| `npm run dist:win` | Build the Windows installer into `release/` |

## Architecture

The app is split into two processes. The renderer (the React UI) is locked down and cannot touch the disk or run SQL. The main process (Node.js) validates every request and does the real work.

```mermaid
flowchart LR
    UI["Renderer: React UI (src/)<br/>contextIsolation, sandbox, no Node"]
    API["Preload bridge<br/>window.plannerAPI"]
    IPC["IPC handlers<br/>validate types, lengths, IDs, lock state"]
    SVC["Services"]
    DB[("SQLite<br/>planner.db")]
    FS["Files: attachments, backups, logs"]

    UI --> API --> IPC --> SVC
    SVC --> DB
    SVC --> FS
```

The main process delegates to focused services in `electron/services/`:

| Service | Responsibility |
| --- | --- |
| `authService` | Profile, passwords, recovery key, lock state |
| `plannerService` | Categories, entries, search, tags, attachments, trash, journal, habits, goals |
| `migrationService` | Safe import of data from the original website's browser storage |
| `backupService` | Create, verify, rotate and restore backups |
| `exportImportService` | JSON, Markdown and PDF export; validated JSON import |

### Project structure

```
electron/   Main process: main.cjs, preload.cjs, ipc/, services/, db/ (migrations)
src/        React UI: pages, components, context, hooks
tests/      Automated test suites
scripts/    Build helpers (e.g. icon generation)
public/     Static images
```

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 19, React Router (HashRouter), Tailwind CSS 4, bundled Fredoka and Special Elite fonts |
| Build | Vite, ESLint |
| Desktop | Electron (IPC with `contextBridge`, `safeStorage`, custom `planner-media://` protocol, `printToPDF`) |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys, integrity checks, online backup API) |
| Security | Node `crypto` (scrypt, `timingSafeEqual`, SHA-256), DOMPurify for editor content |
| Packaging | electron-builder + NSIS |
| Tests | Node's built-in `node:test` runner |

## Your data

Personal data lives in your Windows user folder, separate from the installed program, so reinstalling or updating never erases it.

| Path | Contents |
| --- | --- |
| `%APPDATA%\Digital Planner\data\planner.db` | The SQLite database |
| `%APPDATA%\Digital Planner\data\session.bin` | Encrypted "stay signed in" token (Windows DPAPI) |
| `%APPDATA%\Digital Planner\attachments\` | Files you attach to entries |
| `%APPDATA%\Digital Planner\backups\` | Automatic and manual backups |
| `%APPDATA%\Digital Planner\logs\planner.log` | Diagnostic logs, with passwords and keys redacted |

Backups keep the last 10 automatic snapshots, include a SHA-256 manifest, and a safety backup is created automatically before every restore.

### Security note

The planner password locks the app's interface and API. The database file `planner.db` itself is a standard **unencrypted** SQLite file, protected only by your Windows account permissions. Database encryption at rest is on the roadmap.

Passwords and the 24-character recovery key are never stored directly. Both are hashed with scrypt and a random salt.

## Roadmap

- Database encryption at rest
- Markdown support in the editor
- Modular dashboard architecture
- Optional cloud and cross-device sync
- Observability features: dashboards for monitoring the status of external systems alongside personal workflows (see [docs/DESIGN.md](docs/DESIGN.md#future-direction))

## Design notes

The reasoning behind the project (the problem statement, design philosophy and interface decisions) is in [docs/DESIGN.md](docs/DESIGN.md).

## License

[MIT](LICENSE)
