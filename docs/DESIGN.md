# Design Notes

This document explains *why* Digital Planner is built the way it is. For installation and usage, see the [README](../README.md).

## Overview

Digital Planner is an offline desktop personal information management system for Windows, designed around the idea of reducing fragmentation in everyday digital workflows. Most people manage notes, reminders, schedules, journaling, temporary thoughts and task tracking across several disconnected applications. Each tool solves its own problem, but together they often fail to match how people actually think and organise information.

This project explores a different approach: a single environment where different forms of personal information can coexist naturally, without rigid workflows or unnecessary complexity. It started as a static React website and was rebuilt as a self-contained desktop application with a real database, real password protection, backups and exports. It focuses not only on functionality, but also on interaction flow, cognitive organisation, usability and data ownership.

## Problem statement

Modern productivity systems are often optimised for tracking and performance rather than usability. Common issues include:

- fragmentation between applications
- excessive complexity for simple tasks
- rigid organisational structures
- interruption of thought flow
- dependency on cloud ecosystems for basic usage
- lack of contextual organisation between information types

This creates friction in the process of thinking, planning, remembering and managing work. The goal was to study how a simpler, more integrated system could improve the interaction between users and their information, while keeping that information entirely on the user's own computer.

## Objective

Create a centralised personal workspace that combines note-taking, task management, scheduling, categorised storage, journaling, habit and goal tracking, and reminders in a single lightweight interface that works without an internet connection.

The guiding principle: software should adapt to user behaviour instead of forcing users to adapt to software structure.

## Design philosophy

### Information should be contextual

Human thinking is contextual. Tasks, notes, reminders, reflections and plans usually belong to a specific area of life, project or workflow. Instead of splitting these into isolated systems, the app organises them through categories and entries, so related information stays connected.

### Low friction improves consistency

Many systems fail because simple actions carry too much overhead. Digital Planner reduces friction by:

- minimising navigation complexity
- limiting features to what is needed
- storing everything locally, with no account or internet required
- saving automatically while the user types
- allowing direct interaction with content

The focus is immediate usability rather than feature density.

### Interface design influences interaction

The interface is intentionally calm and readable. Soft layouts, notebook-style pages, a light visual hierarchy and minimal clutter are meant to support extended use without cognitive overload. The writing experience imitates physical note-taking so digital writing feels more natural and less mechanically structured.

## Design considerations

### Layered information structure

Rather than showing everything on one screen, information is revealed progressively:

```
Authentication
      ↓
Home dashboard
      ↓
Category
      ↓
Entry
      ↓
Notes + Tasks + Reminders + Attachments
```

This mirrors how people narrow their focus while thinking, and improves navigational clarity, scalability, separation of responsibilities and the organisation of data flow.

### Contextual task tracking

Task management exists both globally and inside entries. Some tasks belong to the overall daily workflow, while others belong to a specific project or train of thought, so both levels are supported. Likewise, reminders live inside categories so planning stays attached to its context.

### Avoiding over-engineering

The goal was not a large enterprise productivity suite, but a study of interaction quality, organisation systems, usability and lightweight architecture.

### Local-first data ownership

Moving from browser storage to a local database was a deliberate step toward reliability. Data lives on the user's machine, is never sent anywhere, is backed up automatically, and can always be exported in open formats.

### Human-centred interface decisions

A major focus was reducing visual and cognitive overload. This influenced spacing, typography, navigation flow, content hierarchy and interface density, with the aim of a system people continue to use comfortably over time.

## Data flow

1. The user enters through the profile creation or unlock screen.
2. From the dashboard, the user creates and opens categories.
3. Each category holds entries for a specific context.
4. Inside entries, the user writes notes, manages tasks, attaches files and updates reminders.
5. Every change is autosaved: after 450 ms of inactivity the renderer sends the update over IPC, the main process validates it, and the relevant service writes it to SQLite.
6. The top bar shows `Saving...`, then `Saved.`, or `Unable to save. Retry` on error.
7. If the window is closed right after typing, the app flushes all pending writes and checkpoints the database before exiting.

## Future direction

The current version focuses on personal organisation and information management. Several early plans are now complete: React component migration, backend and database integration, authentication, search, tagging, and import/export.

### Observability

One planned direction is evolving the app from a personal second-brain into a centralised monitoring and organisational environment that combines:

- personal workflow management
- project tracking
- operational monitoring
- system-state visualisation
- contextual logging

This would include dashboards for the status and behaviour of external systems or applications: system health monitoring, crash-state tracking, operational event logging, runtime activity visualisation, notification and alert integration, and centralised information panels.

The motivation is the observation that personal workflow systems and technical operational systems often stay disconnected even though they share similar organisational principles. The long-term objective is to study how observability systems, organisational interfaces, contextual information storage and monitoring dashboards can coexist in one environment.

### Other planned improvements

- database encryption at rest
- optional cloud synchronisation
- cross-device synchronisation
- Markdown support inside the editor
- modular dashboard architecture

## Project significance

This project is an exploration of personal information systems, human-computer interaction, usability-focused design, contextual organisation, local-first lightweight architecture and workflow-oriented interfaces. Development covered not only frontend implementation, but also desktop application architecture, relational database design, security, and how people use digital organisational systems in practice.
