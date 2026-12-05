# Architecture

## Runtime overview

Finance Tracker is a full-stack TypeScript application with shared routing and domain rules across local development and Vercel production:

- **Frontend**: React 18, TypeScript 5.9, React Router DOM 7, Tailwind CSS 4, Radix UI primitives, and Recharts.
- **Dev & Build Tooling**: Vite 6 with `vite-plugin-pwa` (injects/builds PWA assets and proxies `/api` and `/neon-auth` during development).
- **Backend Runtime**: Bun `>=1.3` runs `api/_server.ts`, tests (`bun test`), and SQL migrations (`scripts/migrate.ts`). In production, Vercel routes `/api/*` and `/neon-auth/auth/*` to [`api/handler.ts`](../api/handler.ts).
- **Database & Identity**: Neon PostgreSQL (`@neondatabase/serverless`) and Neon Auth (`@neondatabase/auth`) using an HttpOnly `pft_session` cookie.

## Frontend structure

```text
src/
├── app/         Entrypoint (main.tsx) and route definitions (App.tsx)
├── pages/       Lazy-loaded route pages & canonical route metadata (pages/index.ts)
├── features/    Feature-scoped UI, hooks, and helpers (accounts, dashboard, debts, system-logs, transactions)
├── components/  Shared shell (layout/), system chrome (system/), and UI primitives (ui/)
├── contexts/    AuthContext (session bootstrap) & PreferencesContext (currency, date format, privacy, theme accent)
├── hooks/       Cross-feature hooks (useAIInsights, useDebts, usePreferences, useSystemLogs, use-mobile, use-sidebar)
├── lib/         Typed API client, auth client, AI model allowlist, debt simulation, CSV/PDF/date/number utilities
└── types/       Shared API, database row, and preference TypeScript types
```

### Routing & resilience

- **Public routes**: `/login`, `/signup`, `/forgot-password` (eagerly loaded).
- **Protected routes** (wrapped in `ProtectedRoute` + `ErrorBoundary` + `MainLayout`): `/`, `/digest`, `/transactions`, `/reports`, `/calendar`, `/budgets`, `/goals`, `/debts`, `/categories`, `/accounts`, `/settings`, and `/system-logs`.
- **Stale-chunk recovery**: `lazyWithRetry` in [`src/pages/index.ts`](../src/pages/index.ts) intercepts dynamic import failures after a deploy, unregisters stale service workers, clears browser caches, and triggers a bounded one-time reload.
- **Canonical route metadata**: `ROUTE_TITLES` and `ROUTE_SUBTITLES` in [`src/pages/index.ts`](../src/pages/index.ts) drive document titles, sidebar labels, header breadcrumbs, and `<PageHeading />` uniformly.

### Visualization & formatting layer

- Charts use Recharts wrapped in [`src/components/ui/chart.tsx`](../src/components/ui/chart.tsx) across three high-signal views:
  - **Dashboard**: `BudgetLimitsCard` (sorted budget progress bars), `BudgetOverview` (top-category donut chart + tail grouping), and `SpendingChart` (6-month Income vs. Expenses grouped bars).
  - **Reports**: Trailing-12-month `ComposedChart` (Income bars, Expense bars, Net Savings line) and period Spending by Category horizontal bar chart.
  - **Debts**: Interactive Payoff Planner `LineChart` simulating Minimums, Snowball, and Avalanche balances (`StrategyDialog`).
- Privacy masking (`hideBalances`) and regional formatting (`currency`, `dateFormat`) are enforced centrally inside currency/date formatters so every card, table, calendar cell, and chart axis respects user preferences automatically.

## API structure

```text
api/
├── _config/        Server limits, CORS allowlist resolution, security headers
├── _domain/        Pure validation & finance/AI domain rules
├── _errors/        AppError hierarchy (ValidationError, NotFoundError, etc.)
├── _middleware/    Sliding-window + PostgreSQL-backed rate limiting
├── _repositories/  Parameterized Neon SQL queries & query builder
├── _routes/        HTTP route handlers & central route registry (index.ts)
├── _services/      Auth, Neon Auth proxy, ownership, audit logging, AI gateway, digest & finance services
├── _utils/         AES encryption, body size limits, money/date helpers, response helpers
├── handler.ts      Vercel serverless entrypoint (single deployed function)
├── _server.ts      Local Bun HTTP + WebSocket server (/api/ws-logs)
└── tsconfig.json
```

Underscore-prefixed folders (`_routes/`, `_services/`, etc.) are ignored by Vercel function discovery, keeping the production backend inside one serverless function (`api/handler.ts`). Both `api/handler.ts` and `api/_server.ts` resolve handlers through [`api/_routes/index.ts`](../api/_routes/index.ts).

## Request & AI data flow

1. Client calls `/api/*` with credentials via [`src/lib/api-client.ts`](../src/lib/api-client.ts).
2. Entrypoint checks CORS origin, applies security headers, and enforces route-level rate limits (keyed by canonical route registry key).
3. Auth middleware resolves the authenticated `user_id` from the `pft_session` cookie (or `CRON_SECRET` for `/api/cron`).
4. Route handlers validate payloads through `api/_domain/*`, enforce ownership/tenant isolation in `api/_services/*` and `api/_repositories/*`, and execute parameterized Neon SQL queries.
5. **AI endpoints** (`/api/ai/chat`, `/api/ai/parse-transaction`, `/api/ai/digest`, `/api/ai/insights`) call KiloCode Gateway with server-decrypted user keys (or `KILOCODE_API_KEY` env fallback), enforcing the curated free-model allowlist (`api/_services/_ai_kilocode.ts`). Chat supports NDJSON streaming; `/api/ai/insights` falls back to rule-based detection when no key is configured.

## Database, triggers, and isolation

Canonical schema history lives in `database/migrations/001_initial_schema.sql` through `009_fix_debt_balance_trigger.sql`, applied in order by `bun scripts/migrate.ts` (tracked in `schema_migrations`):

- **Primary tables**: `users`, `profiles`, `accounts`, `categories`, `transactions`, `budgets`, `goals`, `debts`, `debt_payments`, `ai_insights`, `ai_digests`, `system_logs`, `rate_limits`.
- **Trigger-derived balances**:
  - `accounts.balance` is maintained by `update_account_balance` on transaction changes; `PUT /api/accounts` rejects manual balance edits.
  - `debts.current_balance` is maintained by `update_debt_balance_on_payment` (`GREATEST(0, original_amount - SUM(debt_payments.principal_amount))`, restored in `009_fix_debt_balance_trigger.sql`).
- **Tenant isolation & staged RLS**: Every tenant table carries `user_id`, and runtime queries scope strictly by the authenticated user ID. Migration `007_row_level_security_staged.sql` defines RLS policies (`app.current_user_id`), but `ENABLE ROW LEVEL SECURITY` remains commented out because the app uses Neon's stateless HTTP driver (`neon()`). Activating RLS requires switching to a WebSocket pool transaction wrapper with `SET LOCAL app.current_user_id` and connecting as a `NOBYPASSRLS` database role.

## Security boundaries

- **Sessions**: Neon Auth requests proxy through `/neon-auth/auth/*` (`vercel.json` → `api/handler.ts` → `proxyNeonAuthRequest` in production; Vite proxy in dev) so HttpOnly cookies remain same-origin.
- **Secrets**: Per-user KiloCode API keys are AES-encrypted using `API_KEY_ENCRYPTION_SECRET` (minimum 32 chars in production, no fallback to `AUTH_SECRET`) and sanitized out of client responses (`kilocodeApiKeyConfigured` boolean only).
- **Hardening**: Strict CORS allowlist, `4 MB` request body cap, CSP & frame/transport headers in `vercel.json`, per-IP rate limits on auth (`5/min`) and AI/cron (`20/min`), and audit logging to `system_logs`.
