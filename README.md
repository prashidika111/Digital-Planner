PROJECT: DIGITAL PLANNER
STATUS: Completed for now. Continuous further updations if needed.

Overview
Digital Planner is an offline desktop personal information management system for Windows, designed around the idea of reducing fragmentation in everyday digital workflows.
Most users manage notes, reminders, schedules, journaling, temporary thoughts, and task tracking across multiple disconnected applications. While these tools individually solve specific problems, they often fail to support the actual way people think and organize information in practice.
This project was built to explore a different approach: creating a single environment where different forms of personal information can coexist naturally without forcing rigid workflows or unnecessary complexity.

The system functions as a lightweight "second brain" where users can:
-organize categories of life or work
-create entries for detailed information
-maintain task lists
-write notes freely
-manage reminders and schedules
-track journal entries, habits, and goals
-revisit stored information efficiently
The project started as a static React website and has since been rebuilt as a self-contained desktop application with a real database, real password protection, backups, and exports. It focuses not only on functionality, but also on interaction flow, cognitive organization, usability, and data ownership.

Problem Statement
Modern productivity systems are often optimized for tracking and performance rather than actual usability.
Common issues observed in existing systems include:
-fragmentation between applications
-excessive complexity for simple tasks
-rigid organizational structures
-interruption of thought flow
-dependency on cloud ecosystems for basic usage
-lack of contextual organization between information types
This creates unnecessary friction in the process of thinking, planning, remembering, and managing workflows.
The objective of this project was to study how a simpler and more integrated system could improve interaction between users and their information, while keeping that information entirely on the user's own computer.

Project Objective
The primary objective of Digital Planner is to create a centralized personal workspace that combines:
note-taking
task management
scheduling
categorized storage
journaling
habit and goal tracking
reminder systems
within a single lightweight interface that works without an internet connection.
The project is designed around the principle that software should adapt to user behavior instead of forcing users to adapt to software structure.

System Design Philosophy
The design of the project is based on three major principles.
1. Information Should Be Contextual
Human thinking is naturally contextual.
Tasks, notes, reminders, reflections, and plans are usually connected to a specific area of life, project, or workflow.
Instead of separating these into isolated systems, the application organizes them through categories and entries so that related information remains connected.

2. Low Friction Improves Consistency
Many systems fail because they introduce too much operational overhead for simple actions.
Digital Planner reduces this friction by:
-minimizing navigation complexity
-reducing unnecessary features
-storing everything locally with no account or internet required
-saving automatically while the user types
-allowing direct interaction with content
The focus is on immediate usability rather than feature density.

3. Interface Design Influences Interaction
The interface was intentionally designed to remain visually calm and readable.
The use of soft layouts, notebook-style pages, lightweight visual hierarchy, minimal interface clutter was intended to create an environment that supports extended usage without cognitive overload.

Core Features
1.Authentication and Profile
The application begins with a profile creation screen on first launch, and a password unlock on later launches.
Authentication is real: passwords are never stored directly. They are hashed with Node's scrypt and a random salt. A 24-character offline recovery key is generated at profile creation, shown once, and also stored only as a salted hash. Users can optionally stay signed in, in which case a session token is encrypted with Windows DPAPI.

2.Home Dashboard
The dashboard acts as the central organizational layer of the application.
It contains:
category navigation
daily routine tracking
schedules
to-do management
time display system
visual organization panels
The dashboard is designed to reduce unnecessary navigation while still maintaining clarity and accessibility.

3.Category-Based Organization
Users can create custom categories representing:
academics
projects
personal growth
career planning
journaling
research
or any other organizational domain
Each category acts as a container for entries and reminders associated with a specific context.
This prevents unrelated information from becoming mixed together.

4.Entry Management System
Inside each category, users can create entries that function as expandable information units.
Entries support:
detailed note writing
embedded task management
editable sections
notebook-style content pages
tags
file attachments (images, PDFs, documents)
This layered structure allows users to move from high-level organization to detailed information storage smoothly.

5.Notebook-Style Notes
The writing system was intentionally designed to imitate the experience of physical note-taking.
The interface includes:
lined page styling
editable writing areas
multiple page support
a rich-text editor with formatting controls
All typed content is sanitized with DOMPurify, so unsafe scripts or broken HTML can never be stored or rendered.
The objective was to make digital writing feel more natural and less mechanically structured.

6.Embedded To-Do System
Task management exists both globally and inside entries.
This distinction is important because some tasks belong to overall daily workflow while others belong specifically to a project or thought process
The system therefore supports contextual task tracking.

7.Schedule and Reminder System
The schedule section allows users to maintain time-based planning directly within the application. The reminder system inside categories ensures that planning remains associated with its relevant context rather than existing separately.

8.Journal, Habits and Goals
Beyond notes and tasks, the planner includes dedicated pages for life tracking:
a journal for daily reflection
habits with recorded completions over time
goals for longer-term planning
Search, Tags and Trash
Users can search across their planner and organize entries with tags.
Deleting an item does not destroy it immediately. Records receive a deleted_at timestamp (soft delete), so they can be recovered from the Trash or permanently deleted when the user chooses.

9.Backups, Export and Import
The application protects user data through:
automatic daily backups (the last 10 are retained)
manual backups
SHA-256 verified backup manifests
an automatic safety backup before every restore
export to JSON, Markdown, and PDF
validated JSON import
migration of data from the original website's browser storage
Interactive UI Components
Several interface components were implemented to improve interaction quality and usability:
animated flip clock
draggable entry folders
popup interaction system
editable quote sections
search and trash modals
settings modal
four themes: light, matcha, strawberry, and dark

These features were implemented to create a system that feels interactive rather than static.
Technical Implementation
Frontend Technologies

The interface was developed using:
HTML5
CSS3 with CSS variables for theming
JavaScript
React 19 with React Router (HashRouter)
Tailwind CSS 4
Vite as the build tool
Bundled offline fonts: Fredoka and Special Elite
Desktop Runtime

The application runs on Electron, which wraps the React interface in a native Windows window and pairs it with a Node.js main process.

Key Electron features in use:
IPC with a contextBridge (window.plannerAPI) for secure communication
safeStorage (Windows DPAPI) for remembered sessions
a custom planner-media:// protocol for displaying attached images
native Open/Save dialogs
printToPDF for offline PDF export
Local Database Integration

The project uses a local SQLite database through better-sqlite3, stored as a single file on the user's computer.
This decision was intentional for several reasons:
no cloud or server dependency
fast local access
a real relational structure instead of loose browser storage
full offline behavior
data that survives clearing browser caches and app updates

The database is configured with:
WAL mode for speed and crash safety
foreign keys enabled so parent-child relationships stay valid
integrity checks on startup and when verifying backups
the online backup API for safe live snapshots

On first launch, versioned SQL migrations create 21 tables covering:
identity and configuration (profiles, settings, backup history)
the home dashboard (routines, to-dos, schedules)
categories and entries (reminders, pages, entry to-dos, tags, attachments)
life tracking (journal entries, habits, habit records, goals)
Where Data Is Stored

Personal data is kept in the Windows user folder, separate from the installed program, so reinstalling or updating never erases it.
%APPDATA%\Digital Planner\data\planner.db for the database
%APPDATA%\Digital Planner\data\session.bin for the encrypted session token
%APPDATA%\Digital Planner\attachments\ for attached files
%APPDATA%\Digital Planner\backups\ for backups
%APPDATA%\Digital Planner\logs\planner.log for diagnostic logs, with passwords and keys redacted
Packaging

electron-builder and NSIS package the compiled app, the Electron backend, and the native SQLite binary into a standard Windows installer, Digital-Planner-Setup-1.0.0.exe, which also creates Start Menu and Desktop shortcuts.

Code Quality
ESLint with React Hooks and React Refresh rules
4 automated test suites using Node's built-in node:test runner
System Architecture

The application is split into two processes.

Renderer (frontend, src/): the React interface. It is locked down (contextIsolation: true, nodeIntegration: false, sandbox: true), so it cannot read the disk or run SQL directly. It sends requests through window.plannerAPI.

Main process (backend, electron/): runs in Node.js, validates every request (types, lengths, IDs, and whether the app is unlocked), and delegates to specialized services:

authService: profile, passwords, recovery key, lock state
plannerService: categories, entries, search, tags, attachments, trash, journal, habits, goals
migrationService: safe import of legacy website data
backupService: create, verify, rotate, and restore backups
exportImportService: JSON, Markdown, and PDF export, and validated import

The interface itself follows a layered navigation structure:

Authentication Layer
        ↓
Home Dashboard
        ↓
Category Layer
        ↓
Entry Layer
        ↓
Notes + Tasks + Reminders + Attachments

This structure improves:

navigational clarity
scalability
separation of responsibilities
organized data flow
Data Flow Overview

The system follows a user-centered data flow model.

The user enters the application through the profile creation or unlock screen.
From the dashboard, the user can create and access categories.
Each category stores multiple entries associated with a specific context or organizational domain.
Inside entries, users can create notes, manage tasks, attach files, and update reminders.
Every change is auto-saved: after 450 ms of inactivity the renderer sends the update over IPC, the main process validates it, and the service writes it to SQLite. The top bar shows Saving..., then Saved., or Unable to save. Retry on error.
If the window is closed immediately after typing, the app flushes all pending writes and checkpoints the database before exiting.

The purpose of this structure is to maintain continuity between organization, interaction, and retrieval of information, without ever losing what the user typed.

User Flow
Step 1: Authentication

On first launch the user creates a profile and saves the recovery key. On later launches the user unlocks the app with their password, or goes straight to the dashboard if remembered sessions are enabled.

Step 2: Dashboard Access

The dashboard provides access to:

routines
schedules
categories
tasks
Step 3: Category Creation

Users organize information into categories representing different domains.

Step 4: Entry Expansion

Inside categories, users create entries for detailed information storage.

Step 5: Content Interaction

Users interact with:

notes
editable pages
reminders
embedded task systems
tags and attachments

inside each entry environment.

Step 6: Review and Protection

Users can search, review the journal, habits, and goals, recover items from the Trash, and create backups or exports from Settings.

Design Considerations

Several design decisions were made intentionally during development.

Layered Information Structure

Instead of displaying everything on one screen, the system separates information progressively:

dashboard
category
entry
content

This mirrors how people naturally narrow focus while thinking.

Avoiding Over-Engineering

The project intentionally avoids unnecessary complexity.

The goal was not to create a large enterprise-scale productivity application, but rather to study:

interaction quality
organization systems
usability
lightweight architecture
Local-First Data Ownership

Moving from browser storage to a local database was a deliberate step toward reliability. Data lives on the user's machine, is never sent anywhere, is backed up automatically, and can always be exported in open formats.

Human-Centered Interface Decisions

A major focus during development was reducing visual and cognitive overload.

This influenced:

spacing
typography
navigation flow
content hierarchy
interface density

The objective was to create a system that users would continue using comfortably over time.

Security Note

The planner password locks the application's interface and API. The database file, planner.db, is a standard unencrypted SQLite file protected by the user's Windows account permissions.

Installation and Running
Install (end users)
Run Digital-Planner-Setup-1.0.0.exe.
Launch Digital Planner from the Start Menu or Desktop shortcut.

No browser, terminal, or internet connection is needed.

Run in development
bash
npm install
npm run dev

This starts Vite, waits for http://localhost:5173, and then launches Electron.

Build the installer
bash
npm run dist:win

The installer is produced in the release/ folder.

Platform Requirements
Windows 10 or later
Node.js 22 or later (development only)
Migration From the Original Website

Data from the original web version can be brought across:

automatically, if legacy browser storage is detected inside the app
manually, by pasting data exported from Chrome or Edge in Settings → Export & Import

A raw JSON snapshot is saved first, the import runs as one atomic database transaction, and the result is verified by row counts.

Future Improvements

The current version of Digital Planner focuses primarily on personal organization and information management. Several items from the original plan are now complete: React component migration, backend and database integration, authentication, search, tagging, and import/export support.

One of the planned future developments is integrating observability-oriented features into the platform.

The idea is to evolve the application from a personal second-brain system into a centralized monitoring and organizational environment capable of combining:

personal workflow management
project tracking
operational monitoring
system-state visualization
contextual logging

A major planned direction includes building dashboards capable of monitoring the status and behavior of external systems or applications.

This includes concepts such as:

system health monitoring
crash-state tracking
operational event logging
runtime activity visualization
notification and alert integration
centralized information panels

The motivation behind this expansion is based on the observation that personal workflow systems and technical operational systems often remain disconnected despite sharing similar organizational principles.

The long-term objective is therefore to study how:

observability systems
organizational interfaces
contextual information storage
monitoring dashboards

can coexist within a unified environment.

Additional planned improvements include:

database encryption at rest
optional cloud synchronization
cross-device synchronization
markdown support inside the editor
modular dashboard architecture
Project Significance

This project represents an exploration of:

personal information systems
human-computer interaction
usability-focused design
contextual organization
local-first, lightweight architecture
workflow-oriented interface systems

The development process involved not only frontend implementation, but also desktop application architecture, relational database design, security, and understanding how users interact with digital organizational systems in practical environments.
