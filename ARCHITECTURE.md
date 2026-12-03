# Architecture

## Runtime overview

Finance Tracker is a full-stack TypeScript application:

- React 18 and React Router 7 render the browser UI.
- Vite provides the development server and production bundle.
- Bun 1.3 runs API handlers, tests, migrations, and local development scripts.
- Neon PostgreSQL stores application data.
- Neon Auth provides identity and session cookies.
- Vercel serves the production frontend and a single API serverless function.

The browser and API communicate over `/api/*` with an HttpOnly
`pft_session` cookie. The API also proxies `/neon-auth/auth/*` to Neon Auth.

## Frontend structure

```text
src/app/         Browser entrypoint and protected/public route table
src/pages/       Route-level pages
src/features/    Feature components and feature-local hooks/helpers
src/components/  Shared layout, system components, and UI primitives
src/contexts/    Authentication and preference providers
src/hooks/       Cross-feature React hooks
src/lib/         API client and pure utility functions
src/types/       Shared API, database, and preference types
```

Protected pages use `AuthContext` session bootstrap. `PreferencesProvider`
holds persisted display preferences and currency/date formatting behavior.
Routes are lazy-loaded except the authentication pages.

## API structure

```text
api/_routes/       HTTP handlers and the central route registry
api/_services/     Auth, ownership, audit, AI, and finance operations
api/_repositories/ SQL and Neon database access
api/_domain/       Validation and pure finance calculations
api/_middleware/   Rate limiting
api/_errors/       AppError types
api/_utils/        Crypto, body parsing, default categories, responses, and formatting
api/_config/       CORS and server configuration
api/handler.ts     Vercel serverless entrypoint
api/_server.ts     Local Bun HTTP and WebSocket server
```

`api/_routes/index.ts` is the shared route registry for both deployments.
Incoming `/api/<path>` requests resolve to the matching registry handler.
The Vercel handler sends requests to that registry; the local server performs
the same resolution and additionally exposes `WS /api/ws-logs`.

## Data flow

1. The React API client sends JSON requests with credentials.
2. Route handlers validate the method and resolve the session user.
3. Domain and ownership logic validate resource rules and user scope.
4. Repositories execute parameterized Neon SQL queries.
5. Route handlers return JSON or an SSE/streaming response.
6. Frontend contexts and hooks update UI state.

AI chat and digest operations call KiloCode through the server. API keys may be
stored per user in encrypted profile preferences or supplied through
`KILOCODE_API_KEY` for server-wide fallback use.
AI insights fall back to rule-based detection when no KiloCode key is available.

## Database and isolation

The canonical schema history is `database/migrations/001_initial_schema.sql`
through the current migration files. Apply migrations in filename order with
`bun scripts/migrate.ts`.

Tenant resources carry `user_id`. API repositories and ownership checks scope
data access by the authenticated user. Migration `007` defines staged Row Level
Security policies, but RLS is not enabled at runtime. The code does not use a
per-request SQL session variable; enabling RLS without an activation role and
transaction context would block legitimate HTTP-driver queries.

## Local and production entrypoints

- `bun run dev` starts `api/_server.ts` on port 3001 and Vite on port 5173.
- Vite proxies `/api` to port 3001 and `/neon-auth` to Neon Auth.
- `api/handler.ts` is the only API function deployed to Vercel.
- `vercel.json` routes `/api/*` to that handler and rewrites `/neon-auth/auth/*`
  to Neon Auth.
- A daily cron at 03:00 UTC calls `/api/cron?action=recurring`.

## Security boundaries

- Authentication uses HttpOnly, SameSite, and production-Secure cookies.
- API requests are restricted by origin/CORS configuration.
- AI and cron routes have dedicated rate-limit or secret checks.
- User records are queried through server-side ownership checks.
- API-key preferences are encrypted before database storage.
- System logs are exposed only to the authenticated user's entries.
