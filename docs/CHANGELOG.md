# Changelog

This changelog summarizes the recent state of `main` from repository commits.
It does not assign formal release versions.

## 2026-12-03

- Added a dedicated API-key encryption secret with no fallback to
  `AUTH_SECRET`.
- Refreshed the curated KiloCode free-model shortlist to five models and set
  `reflection/beam-contributor` as the default; `KILOCODE_FREE_MODELS` still
  overrides the list.
- Removed the deprecated `baseUrl` compiler option from `tsconfig.json` and
  `tsconfig.app.json`.
- Updated local goal-date handling.
- Added logout rate limiting.
- Updated the README and API reference to match the current application.
- Current CI measures 87.56% line coverage and 82.61% function coverage;
  coverage values are reported but no Bun coverage threshold is enforced.

## 2026-11-30

- Fixed the Sunday weekly-digest window.
- Aligned login status handling for disabled/blocked accounts.
- Restored support for editing historical transactions on archived accounts.
- Added or corrected CI, test, auth, UI, account, debt, and review fixes across
  the merge series.
- Added system-log filtering, export, and WebSocket streaming for local
  development.
- Added migration-backed debt balance and recurring transaction behavior.

For older or line-level history, inspect `git log --oneline`.
