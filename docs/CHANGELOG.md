# Changelog

This changelog highlights selected committed changes on `main`. For commit-level details, run `git log --oneline`.

## 2026-12-15

- Added mobile bottom navigation and refreshed the Settings page.
- Tightened page and component spacing across the app.

## 2026-12-09

- Fixed theme contrast and dark-mode overrides, dropdown scroll locking, and accent synchronization.

## 2026-12-05

- **Repository & documentation cleanup**: Moved project guides (`ARCHITECTURE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`) into [`docs/`](./), removed stale `.gitignore` rules and added agent-local ignores (`.claude/`, `.cursor/`, `.gemini/`), and rebuilt all project Markdown documentation from the current codebase.
- **Production chart streamlining**:
  - Replaced `FinancialHealthScore` (and `useFinancialHealth`) on the Dashboard with `BudgetLimitsCard`, showing category budget limits sorted by usage with monthly normalization and warning/exceeded indicators.
  - Enhanced `BudgetOverview` donut chart with top-5 category slicing + `Other` grouping and explicit zero-baseline comparison copy.
  - Upgraded Dashboard `SpendingChart` and Reports (`ComposedChart` for 12-month Income/Expenses/Net Savings trajectory plus horizontal category spending bars).
  - Removed the decorative `PayoffProgressRing` from Debt cards and refined the Interactive Payoff Planner (`StrategyDialog`) balance trajectory chart.
- **End-to-end UI alignment & theme contrast fixes**: Fixed spacing, alignment, theme/accent surface contrast, responsive headers, and PWA/brand SVG icons across all routes (`51cf1fe` on `main`).

## 2026-12-04

- **Digest, Debts & System Logs fixes (PR #55)**: Stabilized custom AI digest period archive keys (`getPeriodStartDate`), improved debt creation validation and UX, and added defensive metadata guards in system-log formatting alongside additional unit tests.

## 2026-12-03

- **AI & Security hardening**:
  - Added dedicated `API_KEY_ENCRYPTION_SECRET` with no fallback to `AUTH_SECRET`.
  - Refreshed the curated KiloCode free-model shortlist to five models with `reflection/beam-contributor` as default (overridable via `KILOCODE_FREE_MODELS`).
  - Added logout rate limiting and updated local goal-date handling.
  - Resolved Vercel build compatibility without requiring auth env vars at build time, removed deprecated `baseUrl` options in TypeScript configs, and addressed CodeRabbit/Qodo review findings.

## 2026-11-30

- Fixed Sunday weekly-digest period boundaries, disabled/blocked login status handling, and edits for historical transactions on archived accounts.
- Added migration-backed debt balance trigger fixes (`009_fix_debt_balance_trigger.sql`) and recurring transaction automation.
- Added system-log filtering, CSV export, and local-dev WebSocket streaming (`/api/ws-logs`).
