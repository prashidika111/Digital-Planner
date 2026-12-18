# Security Policy

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting instead: go to the **Security** tab of this repository and click **Report a vulnerability**.

Include what you found, steps to reproduce it, and the version you tested. You can expect an acknowledgement within a few days.

## Scope and known limitations

Digital Planner is an offline, local-first app.

- The planner password locks the app's interface and API. The database file (`planner.db`) is a standard **unencrypted** SQLite file protected only by your Windows account permissions. Database encryption at rest is on the roadmap, so this is a known limitation rather than a vulnerability to report.
- Passwords and the recovery key are hashed with scrypt and a random salt and are never stored directly.
- The installer is not currently code-signed, so Windows SmartScreen may show a warning. Verify downloads against the SHA-256 checksum in the release notes.
