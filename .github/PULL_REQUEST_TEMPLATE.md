## Summary

<!-- Describe what changed and why. -->

## Validation

- [ ] `bun run lint`
- [ ] `bun run typecheck`
- [ ] `bun run typecheck:api`
- [ ] `bun test --coverage`
- [ ] `bun run build`

## Database & Docs

- [ ] No database changes, or migration added under `database/migrations/`
- [ ] Documentation updated if behavior, routes, or env vars changed (`README.md`, `docs/API.md`, `docs/ARCHITECTURE.md`)

## Security & Hygiene

- [ ] No secrets, `.env`, or generated build/log artifacts committed
- [ ] Tenant isolation (`user_id` scoping) and authorization boundaries verified
