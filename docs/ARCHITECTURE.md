# Architecture

## Runtime flow

The app is a React single-page application backed by a shared TypeScript API:

```text
Browser (React/Vite)
  └── /api/* ──> route registry ──> route handler ──> service/domain code ──> Neon PostgreSQL
```

In local development, `scripts/dev.ts` starts the Bun server in `api/_server.ts` and the Vite frontend. Vite proxies `/api` to the Bun server and proxies `/neon-auth` to the configured Neon Auth upstream. In production, `vercel.json` rewrites `/api/*` and `/neon-auth/auth/*` to `api/handler.ts`. Both API entry points resolve application endpoints through `api/_routes/index.ts`.

The frontend is defined in `src/app/App.tsx`. Login, signup, and password recovery are public routes; the dashboard, transactions, reports, calendar, budgets, goals, debts, accounts, categories, settings, AI digest, and system logs are behind the authenticated layout. Pages are lazy-loaded. The layout uses a desktop sidebar and a compact mobile bottom bar with a link to the full navigation menu.

## API request path

1. The frontend calls same-origin `/api/*` endpoints through the typed client in `src/lib/api-client.ts`.
2. The Bun or Vercel entry point applies CORS checks, security headers, request-size limits, and configured rate limits.
3. Authenticated handlers resolve the session user from the `pft_session` cookie (or a bearer token where supported).
4. Route handlers validate input and call domain, service, and repository modules. Repository queries use Neon’s serverless HTTP driver.
5. AI routes use a per-user KiloCode key or the server `KILOCODE_API_KEY`. The natural-language transaction parser returns a draft; the user reviews and saves it through the regular transaction flow.

`api/handler.ts` is the production serverless entry point. The `/api/ws-logs` WebSocket is only available from the local Bun server; production system logs use the HTTP API.

## Data and migrations

`database/migrations/` is the canonical schema history. `bun scripts/migrate.ts` sorts the SQL files by name, applies each statement through the Neon HTTP driver, and tracks completed file versions in `schema_migrations`. Since statements are individually committed, a failed migration file can be partially applied.

The main data areas are users and profiles, accounts, categories, transactions, budgets, goals, debts and payments, AI insights and digests, system logs, and rate-limit records. Database triggers maintain account balances from transactions and debt balances from principal payments.

Migration `007_row_level_security_staged.sql` defines RLS policies but does not enable them. Current isolation depends on authenticated user checks and user-scoped application queries. Enabling RLS requires transaction-scoped user context and an application database role that does not bypass RLS; the stateless Neon HTTP query path does not currently set that context.

`USE_MOCK_DB=true` is a development-only path that returns empty, non-persistent query results. It does not provide a substitute for Neon Auth or a realistic end-to-end app environment.

## AI and user preferences

The optional AI integration powers assistant chat, transaction parsing, digests, and insights. Chat can stream newline-delimited JSON; transaction parsing does not write a transaction to the database. Insights can fall back to rule-based detection when no AI key is configured.

User preferences and currency are stored with the profile. User-provided KiloCode API keys are encrypted at rest using `API_KEY_ENCRYPTION_SECRET` and removed from profile responses; clients receive only whether a key is configured. The application-wide preference layer formats currencies and dates and applies balance visibility across the UI.

## Source map

```text
src/app/                 Browser entry point and protected route table
src/pages/               Route-level screens
src/features/            Feature-specific components and hooks
src/components/          Shared layout, accessibility, and UI primitives
src/contexts/             Authentication and user preference state
src/lib/                  API client, formatting, exports, and UI helpers
api/_routes/              HTTP handlers and shared route registry
api/_domain/              Validation and finance/AI rules
api/_services/            Authentication, business logic, and AI integration
api/_repositories/        Database access
api/_config/              CORS, security headers, and rate-limit configuration
database/migrations/      Canonical database schema changes
scripts/                  Local runner and migration runner
```
