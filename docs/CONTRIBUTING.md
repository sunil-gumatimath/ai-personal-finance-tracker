# Contributing

## Prerequisites

- **Bun 1.3.x** or later
- **Node.js 24** (matches `.nvmrc` and CI/Vercel build tooling)
- **Neon PostgreSQL** database (or `USE_MOCK_DB=true` for stateless local API work)

## Local setup

```bash
bun install
cp .env.example .env
bun run dev
```

Set `NEON_DATABASE_URL`, `NEON_AUTH_URL`, `AUTH_SECRET`, and `API_KEY_ENCRYPTION_SECRET` for persistent database storage, or `USE_MOCK_DB=true` to run without a database. Also set `ALLOW_INSECURE_COOKIES=true` when serving locally over plain `http://localhost`. See [`.env.example`](../.env.example) for all environment variables.

## Validation

Run the full CI verification suite locally before opening a pull request:

```bash
bun run lint
bun run typecheck
bun run typecheck:api
bun test --coverage
bun run build
```

Targeted development commands:

```bash
bun test api/_routes/accounts.routes.test.ts
bun run api
bun run vite
bun run preview
```

## Database migrations

1. Add DDL changes as a new numbered, idempotent SQL file under [`database/migrations/`](../database/migrations/).
2. Apply pending migrations in order:

```bash
bun scripts/migrate.ts
```

Applied filenames are tracked in `schema_migrations`. Because the migration runner does not wrap files in a single transaction, fix and re-run a failed migration (or pass `<file.sql> --force` if needed). Never provision from `database/schema.sql`, which is a console dump without triggers, foreign keys, CHECK constraints, or staged RLS policies.

## Code conventions

- **Frontend layout**: Pages live in `src/pages/` and register routes/titles in [`src/app/App.tsx`](../src/app/App.tsx) and [`src/pages/index.ts`](../src/pages/index.ts). Feature-specific modules belong in `src/features/<feature>/`; shared chrome and Radix primitives belong in `src/components/`.
- **Backend layout**: Register endpoints in [`api/_routes/index.ts`](../api/_routes/index.ts) so [`api/handler.ts`](../api/handler.ts) and [`api/_server.ts`](../api/_server.ts) remain identical. Keep HTTP/auth parsing in `_routes/`, validation/math in `_domain/`, business logic in `_services/`, and SQL in `_repositories/`.
- **Tenant isolation**: Scope every tenant-owned query by the authenticated `user_id` and return `404` (never `403`) for resources owned by another user.
- **Formatting & errors**: Route all currency and date display through shared preference helpers (`usePreferences`, `src/lib/format-date.ts`) so privacy mode (`hideBalances`) holds everywhere, and keep raw internal errors out of API responses.

## Pull requests

Complete the checklist in [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md). Document user-facing changes, API contract updates ([`docs/API.md`](./API.md)), or schema migrations in the same pull request.
