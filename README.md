# Finance Tracker

Finance Tracker is a full-stack personal finance app for recording transactions and reviewing balances, budgets, goals, debts, and spending trends. It has a React/Vite frontend, a Bun API for local development, and a Neon PostgreSQL backend. AI tools are optional.

## What you can do

- Track accounts, income, expenses, transfers, and recurring transactions.
- Organize spending with categories and budgets; track savings goals, debts, and debt payments.
- Review activity on the dashboard, calendar, and reports. Export transactions as CSV and reports as CSV or PDF.
- Use optional AI features for financial insights, chat, transaction entry drafts, and period digests. Chat, parsing, and digest generation need a KiloCode API key; insights can use rule-based results without one.
- Set currency, date format, appearance, and balance-visibility preferences. The signed-in app also includes audit logs and responsive navigation.

## How the app is put together

The browser app calls the `/api/*` backend. Local development runs that API with Bun and proxies frontend requests from Vite. Production routes API and Neon Auth proxy traffic through `api/handler.ts` on Vercel. Both API runtimes use the same route registry and Neon database layer.

| Area | Main tools |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, React Router |
| UI | Tailwind CSS 4, Radix UI, Recharts |
| Local API | Bun HTTP server and WebSocket endpoint |
| Production API | Vercel serverless function |
| Data and identity | Neon PostgreSQL and Neon Auth |
| Optional AI | KiloCode AI Gateway |

## Run locally

### Prerequisites

- Bun 1.3 or later
- A Neon database and Neon Auth configuration for a usable, persistent app
- Node.js 24 for parity with CI and Vercel build tooling

### Install and configure

```bash
git clone https://github.com/sunil-gumatimath/ai-personal-finance-tracker.git
cd ai-personal-finance-tracker
bun install
cp .env.example .env
```

In PowerShell, copy the example with:

```powershell
Copy-Item .env.example .env
```

Set these values in `.env` for a connected local setup:

```env
NEON_DATABASE_URL=your_neon_database_url
NEON_AUTH_URL=https://ep-your-branch-id.neonauth.your-region.aws.neon.tech/neondb/auth
AUTH_SECRET=your_long_random_secret
API_KEY_ENCRYPTION_SECRET=your_long_random_secret
ALLOW_INSECURE_COOKIES=true
```

`ALLOW_INSECURE_COOKIES=true` is only for local HTTP development; production ignores it. Set `API_KEY_ENCRYPTION_SECRET` to at least 32 characters in production. Add `KILOCODE_API_KEY` if you want to use AI without configuring a key in Settings. See [`.env.example`](./.env.example) for optional settings and their defaults.

### Prepare the database and start

Apply the migrations to the configured Neon database, then start the app:

```bash
bun scripts/migrate.ts
bun run dev
```

The dev runner starts the API on `http://localhost:3001` and Vite on `http://localhost:5173`. Vite proxies `/api` to the API and, when configured, `/neon-auth` to Neon Auth. Set `PORT` to change the API port; the Vite API proxy reads the same setting.

`USE_MOCK_DB=true` makes database queries return empty, non-persistent results. It is for backend experimentation, not a substitute for Neon when you need sign-in or a working finance-data workflow.

## Useful commands

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the API and Vite frontend together |
| `bun run api` | Start only the Bun API in watch mode |
| `bun run vite` | Start only the Vite frontend |
| `bun run lint` | Run ESLint |
| `bun run typecheck` | Typecheck the frontend |
| `bun run typecheck:api` | Typecheck the API |
| `bun test` | Run tests |
| `bun test --coverage` | Run tests with coverage |
| `bun run build` | Typecheck and build the frontend |
| `bun run preview` | Preview the production frontend build |
| `bun scripts/migrate.ts` | Apply pending migrations |

To apply or intentionally re-apply one SQL file, pass its path; `--force` bypasses the migration ledger:

```bash
bun scripts/migrate.ts database/migrations/009_fix_debt_balance_trigger.sql --force
```

## Database notes

`database/migrations/` is the canonical schema history. The runner applies SQL files in filename order and records applied versions in `schema_migrations`. The Neon HTTP driver commits statements individually, so a failed file can be partially applied; migration DDL should remain idempotent before retrying. `database/schema.sql` is a reference dump, not the source for provisioning a new database.

## Deploy to Vercel

`vercel.json` configures the Vite build, routes `/api/*` and `/neon-auth/auth/*` through `api/handler.ts`, and schedules recurring-transaction processing daily at 03:00 UTC. Configure `NEON_DATABASE_URL`, `NEON_AUTH_URL`, `AUTH_SECRET`, and `API_KEY_ENCRYPTION_SECRET` in Vercel. Do not set `ALLOW_INSECURE_COOKIES` in production. Set `CRON_SECRET` to enable the scheduled job; without it the cron endpoint refuses to run. Add `ALLOWED_ORIGINS` for any additional application origins.

## Project map

```text
api/                    Shared API routes, services, repositories, and Vercel handler
database/migrations/    Canonical SQL migrations
docs/                   API, architecture, and contribution guides
scripts/                Local dev runner and migration runner
src/app/                Browser app and route table
src/components/         Shared layout and UI primitives
src/features/           Feature-specific UI and hooks
src/pages/              Dashboard and signed-in page routes
```

## Documentation

- [API reference](docs/API.md) — HTTP endpoints, authentication, rate limits, and local WebSocket behavior.
- [Architecture](docs/ARCHITECTURE.md) — runtime flow, data boundaries, and database behavior.
- [Contributing](docs/CONTRIBUTING.md) — setup, validation, migrations, and code conventions.
- [Changelog](docs/CHANGELOG.md) — selected changes recorded in repository history.
- [Pull request template](.github/PULL_REQUEST_TEMPLATE.md) — contribution checklist.
