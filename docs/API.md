# API Reference

The API is served under `/api/*` from a single Vercel serverless function ([`api/handler.ts`](../api/handler.ts)). The local Bun dev server ([`api/_server.ts`](../api/_server.ts)) shares the same route registry ([`api/_routes/index.ts`](../api/_routes/index.ts)), so route behavior stays aligned between development and production.

Unless noted otherwise, endpoints return JSON. Authentication uses an HttpOnly session cookie (`pft_session`, `SameSite=Lax`, `Secure` in production) issued via Neon Auth. Requests without a valid session return `401 { "error": "Unauthorized" }` (except `/api/health` and `/api/cron`, which authenticates with `CRON_SECRET`).

## Status codes & conventions

| Status | Meaning |
| --- | --- |
| `200` | Success (read / update / delete) |
| `201` | Created |
| `400` | Validation error (`ValidationError`, user-safe message) |
| `401` | Not authenticated |
| `403` | Origin not allowed (CORS) or forbidden (e.g., invalid `CRON_SECRET`) |
| `404` | Unknown route or missing resource (another user's resource returns `404`, never `403`) |
| `405` | Method not allowed |
| `413` | Request body exceeds `MAX_REQUEST_BODY_BYTES` (`4 MB`) |
| `422` | Unprocessable input (e.g., AI could not extract a transaction) |
| `429` | Rate limit exceeded (`{ "error": "Rate limit exceeded…" }` + `Retry-After` header) |
| `500` | Internal error (`"Server error"` body; details logged server-side) |
| `501` | Not implemented (`POST /api/notifications`) |
| `502` | Upstream auth provider failure |
| `503` | Service unavailable (`CRON_SECRET` unset or upstream AI provider unreachable) |

### Rate limits

- **Auth** (`login`, `signup`, `logout` in `auth.routes.ts`): `5 req/min` per client IP (failed logins count triple), followed by a `15 min` block.
- **AI & Cron** (`/api/ai/*`, `/api/cron`): `20 req/min` per client IP per canonical registry key, followed by a `15 min` block.

## Auth

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/auth?action=me` | Current session user (`401` if invalid/expired) |
| `POST` | `/api/auth?action=login` | Sign in (`email`, `password`) |
| `POST` | `/api/auth?action=signup` | Register (`email`, `password`, `fullName`); seeds default categories |
| `POST` | `/api/auth?action=sync` | Update profile after sign-in (`fullName`) and ensure default categories exist |
| `POST` | `/api/auth?action=logout` | End session and clear cookie |
| `DELETE` | `/api/auth?action=delete-account` | Permanently delete user data and auth identity |

## Profile & Preferences

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/profile` | Returns `{ preferences, currency }` with API keys sanitized out (`kilocodeApiKeyConfigured` flag only) |
| `PATCH` | `/api/profile` | Update `preferences`, `apiKeys` (`kilocodeApiKey`, or `null` to clear), `currency` (`USD`, `EUR`, `GBP`, `INR`, `JPY`), optional `full_name` / `avatar_url`. Returns `{ ok: true, preferences, currency }` |

## Accounts

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/accounts` | List user accounts |
| `POST` | `/api/accounts` | Create account (opening `balance` allowed on creation) |
| `PUT` | `/api/accounts?id=…` | Update account metadata (`balance` is rejected with `400` because it is maintained by `update_account_balance`) |
| `DELETE` | `/api/accounts?id=…&cascade=0\|1` | Delete account (optional transaction cascade) |
| `GET` | `/api/accounts?action=linked-count&accountId=…` | Return `{ count }` of linked transactions |

## Categories

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/categories?type=income\|expense` | List categories (optional type filter) |
| `POST` | `/api/categories` | Create category |
| `PUT` | `/api/categories?id=…` | Update category |
| `DELETE` | `/api/categories?id=…` | Delete category |

## Transactions

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/transactions?limit=…&since=…&until=…` | List transactions (`limit` `1–1000`; `since`/`until` `YYYY-MM-DD`). Returns `{ transactions, total, truncated }` |
| `POST` | `/api/transactions` | Create income, expense, or transfer; rejects archived (`is_active = false`) source/destination accounts with `400` |
| `POST` | `/api/transactions?action=process-recurring` | Materialize due recurring transactions for the signed-in user (`{ created, completed }`) |
| `PUT` | `/api/transactions?id=…` | Update transaction (checks active status when assigning/changing accounts while preserving edits on archived historical rows) |
| `DELETE` | `/api/transactions?id=…` | Delete transaction |

## Budgets

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/budgets` | List budgets |
| `POST` | `/api/budgets` | Create budget |
| `PUT` | `/api/budgets?id=…` | Update budget |
| `DELETE` | `/api/budgets?id=…` | Delete budget |

## Goals

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/goals` | List goals |
| `POST` | `/api/goals` | Create goal |
| `PUT` | `/api/goals?id=…` | Update goal |
| `DELETE` | `/api/goals?id=…` | Delete goal |

## Debts

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/debts` | List debts |
| `POST` | `/api/debts` | Create debt (validates `current_balance <= original_amount` and `end_date >= start_date`) |
| `PUT` | `/api/debts?id=…` | Update debt (validates cross-field coherence against stored row) |
| `DELETE` | `/api/debts?id=…` | Delete debt |
| `GET` | `/api/debts?action=payments&debtId=…` | List payment history for a debt (`{ payments }`) |
| `POST` | `/api/debts?action=payments&debtId=…` | Record a payment (`{ payment, debt }`); rejects overpayment with `400`; resolves omitted `principal_amount` to `amount - interest_amount` |

## AI

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/ai/insights` | Non-dismissed insights from the last 7 days |
| `POST` | `/api/ai/insights` | Generate insights (`forceRefresh: true` skips cached recent rows); uses rule-based detection when no API key is configured |
| `PATCH` | `/api/ai/insights?id=…` | Dismiss an insight |
| `POST` | `/api/ai/chat` | Chat (`message` ≤ 4000 chars, optional `aiPreferences`, `history`). Supports `Accept: text/event-stream` NDJSON streaming (`delta`, `done`, `error`) or JSON response |
| `POST` | `/api/ai/parse-transaction` | Extract structured transaction fields from natural language (`message` ≤ 500 chars) without writing to DB; `422` if unparseable |
| `GET` | `/api/ai/digest` | Latest stored digest and up to 20 archived entries (`{ digest, history }`) |
| `POST` | `/api/ai/digest` | Generate or regenerate digest (`period`: `week\|month\|year\|custom`, optional `days`, `startDate`/`endDate` `YYYY-MM-DD`, max `3650`-day span) |

Chat, parse-transaction, and digest require a KiloCode API key (user preferences or `KILOCODE_API_KEY`); missing keys return `400`. Users can add a key under **Settings → AI Integration**. Only free models in the allowlist are accepted (disallowed saved models fall back to `reflection/beam-contributor`).

## Cron, System & Notifications

| Method | Path | Description |
| --- | --- | --- |
| `GET` / `POST` | `/api/cron?action=recurring` | Materialize due recurring transactions across all users (`03:00 UTC` daily per `vercel.json`). Requires `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret` |
| `GET` | `/api/system-logs?severity=…&action=…&days=…&limit=…` | Audit logs (`severity`: `info\|warning\|error\|critical`, `days`: `1–365`, `limit`: `1–500`). Returns `{ logs, total }` |
| `GET` | `/api/health` | Unauthenticated liveness probe returning `{ "status": "ok" }` |
| `WS` | `/api/ws-logs` | Real-time audit log stream in local Bun dev server (`api/_server.ts`) only; requires valid session cookie and allowed CORS origin |
| `GET` | `/api/notifications` | Backend-only summary of budget alerts and recent activity (not wired to the UI) |
| `POST` | `/api/notifications` | Returns `501` (notification persistence is not implemented) |

## Neon Auth proxy

`/neon-auth/auth/*` requests are routed to Neon Auth (`NEON_AUTH_URL`) through `vercel.json` + [`api/handler.ts`](../api/handler.ts) in production and Vite's dev proxy in local development.

## Payload & type definitions

Database row types and domain validators live in [`src/types/database.ts`](../src/types/database.ts) and [`api/_domain/`](../api/_domain/). Resource CRUD routes follow these response shapes:
- Lists: `{ accounts }`, `{ categories }`, `{ transactions, total, truncated }`, `{ budgets }`, `{ goals }`, `{ debts }`, `{ payments }`, `{ logs, total }`
- Create (`201`) / Update (`200`): `{ account }`, `{ category }`, `{ transaction }`, `{ budget }`, `{ goal }`, `{ debt }`, or `{ payment, debt }`
- Delete (`200`): `{ ok: true }`
