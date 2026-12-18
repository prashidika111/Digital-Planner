# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-12-18

First stable release: the original React website rebuilt as an offline Windows desktop app.

### Added
- Electron desktop shell with a sandboxed renderer and a secure `window.plannerAPI` bridge
- Local SQLite database (`better-sqlite3`) with versioned migrations, WAL mode and integrity checks
- Profile creation, scrypt-hashed password, offline recovery key and optional remembered session (Windows DPAPI)
- Categories, entries, notebook pages, embedded to-dos, tags and file attachments
- Journal, habits and goals
- Search and Trash with soft delete and restore
- Autosave with a Saving / Saved indicator and flush on close
- Automatic daily and manual backups with SHA-256 manifests and a safety backup before restore
- Export to JSON, Markdown and PDF; validated JSON import
- Migration of data from the original website's browser storage
- Four themes: light, matcha, strawberry, dark
- NSIS Windows installer
- Automated tests and ESLint
