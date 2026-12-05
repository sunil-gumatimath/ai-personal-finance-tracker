# Contributing

## Prerequisites

- Bun 1.3.x or later
- Node.js 24 for parity with CI/Vercel build tooling
- A Neon PostgreSQL database for integration testing, or mock database mode for local API work

## Local setup

```bash
bun install
cp .env.example .env
bun run dev
```

Set `NEON_DATABASE_URL` and the required Neon Auth variables for a persistent
database. For local work that does not need database records, set
`USE_MOCK_DB=true`. See [`.env.example`](../.env.example) for the complete variable
list.

## Validation

Run the same checks used by CI before opening a pull request:

```bash
bun run lint
bun run typecheck
bun run typecheck:api
bun test --coverage
bun run build
```

Useful targeted commands:

```bash
bun test api/_routes/accounts.routes.test.ts
bun run api
bun run vite
bun run preview
```

## Database migrations

Put DDL changes in a new numbered file under `database/migrations/`. Keep each
file idempotent and additive when practical. Apply migrations with:

```bash
bun scripts/migrate.ts
```

The migration runner records applied filenames in `schema_migrations`. It does
not run inside a transaction; a failure can leave earlier statements in the
file committed. Re-run after fixing the migration. `database/schema.sql` is a
dump and is not the canonical migration source.

## Code conventions

- Frontend code lives in `src/`; feature components are colocated under
  `src/features/<feature>/` and shared UI belongs in `src/components/`.
- Frontend routes and route titles are registered in `src/app/App.tsx` and
  `src/pages/index.ts`.
- API routes are registered in `api/_routes/index.ts`. Both the Vercel and local
  Bun servers resolve handlers from that registry.
- Repository functions own data access; domain modules validate finance rules;
  route modules handle HTTP and authentication boundaries.
- Every tenant-owned query must be scoped by the authenticated `user_id`.
- Preserve existing formatting and keep user-safe errors separate from server
  logs.

## Pull requests

Use the checklist in [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md).
The CI workflow requires lint, both TypeScript checks, tests, and a production
build. Document user-facing behavior and database changes in the same pull
request.
