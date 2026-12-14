# Contributing

## Set up the project

Install Bun 1.3 or later. Node.js 24 matches the repository's `.nvmrc`, CI, and Vercel build tooling.

```bash
bun install
cp .env.example .env
```

In PowerShell, use `Copy-Item .env.example .env` for the second command. Configure the Neon database and Neon Auth values in `.env`, then apply the schema and start the app:

```bash
bun scripts/migrate.ts
bun run dev
```

See the [README](../README.md) for the full local setup and [`.env.example`](../.env.example) for the environment-variable reference. `USE_MOCK_DB=true` returns empty, non-persistent database results; use Neon for sign-in and end-to-end testing.

## Verify changes

Run the relevant checks before opening a pull request. The CI workflow runs:

```bash
bun run lint
bun run typecheck
bun run typecheck:api
bun test --coverage
bun run build
```

For focused development, Bun can run an individual test file:

```bash
bun test api/_routes/accounts.routes.test.ts
```

Other useful commands are `bun run api`, `bun run vite`, and `bun run preview`.

## Database changes

1. Add a new numbered SQL file under [`database/migrations/`](../database/migrations/); do not edit an already-applied migration to change deployed schema.
2. Keep migration statements safe to retry. The runner sends statements individually through Neon’s HTTP driver, so a failed file may already have committed earlier statements.
3. Apply pending migrations with `bun scripts/migrate.ts`. To intentionally re-apply one file, pass its path and `--force`.

`database/schema.sql` is a reference dump, not the canonical schema for new environments.

## Code conventions

- Put route-level screens in `src/pages/`, feature-specific UI in `src/features/<feature>/`, and shared layout or primitives in `src/components/`.
- Register API endpoints in `api/_routes/index.ts` so the Bun and Vercel runtimes use the same route handlers.
- Keep request/response handling in route modules, reusable validation and financial rules in `api/_domain/`, business logic in `api/_services/`, and SQL in `api/_repositories/`.
- Scope tenant-owned database operations to the authenticated user. Preserve the existing not-found behavior for resources the user does not own.
- Use the shared preference-aware date and currency formatters for displayed financial values.
- Keep API keys and other secrets out of client responses and logs.

## Documentation and pull requests

Update the relevant guide when changing an API contract, environment variable, setup command, data migration, or user-facing behavior. Keep the [API reference](./API.md) aligned with the route handlers and the [architecture guide](./ARCHITECTURE.md) aligned with the runtime.

Complete the checklist in the [pull request template](../.github/PULL_REQUEST_TEMPLATE.md).
