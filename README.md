# Finance Tracker

A full-stack, AI-powered personal finance management platform for tracking accounts, transactions, budgets, savings goals, debts, and cash-flow analytics. Built with React 18, TypeScript, Tailwind CSS 4, Bun, Neon PostgreSQL, Neon Auth, and Vercel serverless functions.

## Features

### Dashboard & Analytics

- **Executive KPI cards**: Total Balance (with net-position status), Monthly Income, Monthly Expenses, and Monthly Net, with honest month-over-month deltas shown only when a prior-month baseline exists.
- **Budget Limits**: Monthly-normalized category spending limits sorted by highest usage, highlighting warning (`≥80%`) and exceeded (`≥100%`) states (`BudgetLimitsCard`).
- **Category Breakdown**: Interactive Recharts donut chart showing top expense categories (with long-tail categories grouped into **Other**) and period-over-period comparisons (`BudgetOverview`).
- **Income vs. Expenses Trend**: Full-width 6-month grouped bar chart comparing monthly income and spending (`SpendingChart`).
- **Reports & Exports**: Monthly and trailing-12-month reports (`/reports`) with summary KPIs, a **Cash Flow & Net Savings** composed bar-and-line chart (`ComposedChart`), a **Spending by Category** horizontal bar chart, account balance breakdowns, formatted **PDF** export (intentionally revealing amounts even when Hide Balances is active), and formula-safe **CSV** export.
- **Activity Calendar**: Daily income and expense calendar view (`/calendar`).

### AI-Powered Intelligence

- **AI Financial Coach**: Dashboard coaching insights, positive reinforcement kudos, and currency-aware anomaly detection persisted in `ai_insights` with per-card dismissal and refresh. Automatically falls back to rule-based detection when no API key is configured.
- **AI Assistant Chat**: Conversational assistant on the Dashboard (plus "Ask AI" drill-ins from Digest) using current balances, budgets, goals, debts, categories, and trends, rendered with React Markdown and streaming NDJSON responses (`2s` request cooldown).
- **Natural-Language Quick Entry**: Enter text such as *"paid $45 for groceries yesterday"* on the Transactions page to extract structured fields into the transaction form for review before saving.
- **AI Digest**: Period summaries on `/digest` supporting `week`, `month`, `year`, and `custom` date ranges, one-click regeneration, persistent digest history, and "Ask AI" follow-ups.
- **KiloCode AI Gateway**: Configure your Kilo Gateway key in **Settings → Preferences → AI Integration**. Choose from five curated free models (defaulting to `reflection/beam-contributor`), overrideable via `KILOCODE_FREE_MODELS`. Use `demo-key` for local demo AI responses without a live key.

### Core Financial Management

- **Accounts**: Multi-account tracking for checking, savings, credit, investment, and cash accounts, with active/archived filtering and search/sort controls. Account balances are maintained by the `update_account_balance` database trigger.
- **Transactions**: Income, expense, and internal transfer records with URL-persisted search/type filters, multi-column sorting, client-side pagination (API fetch capped at 1,000 rows with `total`/`truncated` metadata), and formula-safe CSV export.
- **Recurring Transactions**: Templates with `recurring_frequency`, optional `recurring_end_date`, and server-managed `next_due_date`. Materialized via the in-app **Process Recurring** action or the daily Vercel Cron job (`/api/cron?action=recurring`).
- **Budgets & Categories**: Weekly, monthly, and yearly category spending limits paired with custom categories featuring color swatches and icon pickers.
- **Savings Goals**: Target amounts, target dates, progress tracking, and contributions.
- **Debt Management & Payoff Planner**: Track loans and cards with payment history, principal/interest splits, payoff projections, and an **Interactive Payoff Planner** (`StrategyDialog`) featuring an extra-payment slider and a multi-series balance trajectory line chart (`LineChart`) comparing Minimums, Snowball, and Avalanche payoffs.
  - *Trigger-derived debt balances*: `debts.current_balance` is maintained by the `update_debt_balance_on_payment` trigger (`GREATEST(0, original_amount - SUM(debt_payments.principal_amount))`, restored in `009_fix_debt_balance_trigger.sql`), so settlements and "Mark as paid off" record rows in `debt_payments`.

### User Experience & Security

- **Appearance & Accessibility**: Responsive desktop/mobile shell, Light / Dark / System themes, and seven accent themes (`Default`, `Emerald`, `Navy`, `Violet`, `Cyan`, `Rose`, `Sunset` — stored internally as `amber`).
- **App-Wide Privacy Mode**: **Hide Balances** toggle in the header and Settings masks every monetary figure across cards, tables, calendar cells, and chart axes, persisted across sessions and navigation.
- **Localization**: Multi-currency formatting (`INR` default, `USD`, `EUR`, `GBP`, `JPY`) and configurable regional date formats (`DD/MM/YYYY` default, `MM/DD/YYYY`, `YYYY-MM-DD`) routed through `src/lib/format-date.ts`.
- **Audit Logs**: System Logs page (`/system-logs`) with severity/action/date-range filters, search, CSV export, and detail drawer. Live updates stream over WebSocket (`/api/ws-logs`) in local dev; production uses manual refresh.
- **PWA & Account Lifecycle**: Installable Vite PWA manifest/service worker, stale-chunk recovery on deploy, password reset flow, and full account deletion.
- **Security Defaults**: HttpOnly `pft_session` cookies via Neon Auth proxy, strict CORS origin validation, security headers (`vercel.json` & API config), DB-backed rate limiting, and server-side AES-encrypted user API keys (`API_KEY_ENCRYPTION_SECRET`).

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Runtime & Tooling | Bun `>=1.3`, Node.js `24` (CI / Vercel tooling) |
| Frontend | React 18, TypeScript 5.9, Vite 6, React Router DOM 7 |
| Styling & UI | Tailwind CSS 4, Radix UI / Shadcn-style primitives, Lucide React |
| Charts & Exports | Recharts 2.15, jsPDF + jspdf-autotable, React Markdown |
| Backend | Bun HTTP/WebSocket server (`api/_server.ts`), Vercel Serverless Function (`api/handler.ts`) |
| Database & Auth | Neon PostgreSQL (`@neondatabase/serverless`), Neon Auth (`@neondatabase/auth`) |
| AI | KiloCode AI Gateway (with rule-based insight fallback) |

## Quick Start

### Prerequisites

- **Bun 1.3.x** or later
- **Node.js 24** (matches `.nvmrc` and CI)
- **Neon PostgreSQL** database (optional if running with `USE_MOCK_DB=true`)
- **Kilo Gateway API key** (optional; only needed for AI Chat, Quick Entry parsing, and AI Digest — insights fall back to rule-based detection)

### 1. Clone and install

```bash
git clone https://github.com/sunil-gumatimath/ai-personal-finance-tracker.git
cd ai-personal-finance-tracker
bun install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Minimal local `.env` with Neon:

```env
NEON_DATABASE_URL=your_neon_database_url
NEON_AUTH_URL=https://ep-your-branch-id.neonauth.your-region.aws.neon.tech/neondb/auth
AUTH_SECRET=your_long_random_secret
API_KEY_ENCRYPTION_SECRET=your_long_random_32_char_secret
ALLOW_INSECURE_COOKIES=true
```

Or run locally without Neon (empty mock rows, non-persistent):

```env
USE_MOCK_DB=true
ALLOW_INSECURE_COOKIES=true
```

See [`.env.example`](./.env.example) for all optional variables (`ALLOWED_ORIGINS`, `KILOCODE_API_KEY`, `KILOCODE_FREE_MODELS`, `NEON_AUTH_UPSTREAM_URL`, `VITE_NEON_AUTH_URL`, `NEON_DNS_OVERRIDE`, `CRON_SECRET`, `PORT`, `VITE_DEMO_MODE`).

### 3. Apply database migrations

```bash
bun scripts/migrate.ts
```

This applies `database/migrations/001_initial_schema.sql` through `009_fix_debt_balance_trigger.sql` in filename order and tracks completed files in `schema_migrations`. Optionally run `database/seeds/default-categories.sql` if needed.

> **Important:** `database/migrations/` is the canonical schema source of truth. `database/schema.sql` is only a Neon console dump and lacks triggers, foreign keys, CHECK constraints, and staged RLS definitions — never provision a fresh database from it.

### 4. Start local development

```bash
bun run dev
```

Starts the Bun API/WebSocket server on `http://localhost:3001` and the Vite dev server on `http://localhost:5173` (with `/api` and `/neon-auth` proxied).

## Commands

| Command | Description |
| --- | --- |
| `bun run dev` | Start Bun API server and Vite frontend together |
| `bun run api` | Start only the Bun API server in watch mode |
| `bun run vite` | Start only the Vite frontend server |
| `bun run lint` | Run ESLint across the repository |
| `bun run typecheck` | Typecheck the frontend (`tsconfig.json`) |
| `bun run typecheck:api` | Typecheck the API (`api/tsconfig.json`) |
| `bun test` / `bun test --coverage` | Run the Bun test suite (`340` tests across `39` files) |
| `bun run build` | Run `tsc -b` and build the production Vite bundle |
| `bun run preview` | Preview the production Vite build |
| `bun scripts/migrate.ts` | Apply all pending SQL migrations |
| `bun scripts/migrate.ts <file.sql> [--force]` | Apply (or re-apply) a specific migration file |

## CI Pipeline

[`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs on pushes and pull requests to `main`, `master`, and `dev` (cancelling stale in-progress runs per ref):

1. Full-history secret scan (`gitleaks/gitleaks-action@v2` with `.gitleaks.toml`)
2. `bun install --frozen-lockfile` (Bun `1.3.x`, Node `24`)
3. `bun run lint`
4. `bun run typecheck`
5. `bun run typecheck:api`
6. `bun test --coverage`
7. `bun run build`

## Deployment (Vercel)

1. Import the repository into Vercel with the **Vite** framework preset (`vercel.json` uses `bun install` and `bun run build`).
2. Set the production environment variables:
   - `NEON_DATABASE_URL`
   - `NEON_AUTH_URL`
   - `AUTH_SECRET`
   - `API_KEY_ENCRYPTION_SECRET` (minimum 32 characters)
   - `CRON_SECRET` (required for the daily `0 3 * * *` recurring-transactions cron at `/api/cron?action=recurring`)
   - Optional: `ALLOWED_ORIGINS`, `KILOCODE_FREE_MODELS`, `KILOCODE_API_KEY`
3. Deploy. All `/api/*` and `/neon-auth/auth/*` traffic routes through the single serverless entrypoint [`api/handler.ts`](./api/handler.ts), keeping the deployment to one serverless function. `GET /api/health` provides a lightweight liveness probe.

## Project Structure

```text
├── api/                         # Bun dev backend & single Vercel serverless function
│   ├── _config/                 # Server config, CORS allowlist, security headers
│   ├── _domain/                 # Pure finance rules, AI parsing/validation, domain types
│   ├── _errors/                 # AppError hierarchy
│   ├── _middleware/             # DB-backed & sliding-window rate limiting
│   ├── _repositories/           # Neon SQL repositories & query builder
│   ├── _routes/                 # HTTP route handlers & central route registry (index.ts)
│   ├── _services/               # Auth, Neon Auth proxy, ownership, audit logs, AI & domain services
│   ├── _utils/                  # Crypto, body parsing, money formatting, query filtering, types
│   ├── handler.ts               # Vercel serverless entrypoint (only deployed function)
│   ├── _server.ts               # Local Bun HTTP + /api/ws-logs WebSocket server
│   └── tsconfig.json
├── database/
│   ├── migrations/              # Canonical versioned SQL migrations (001–009)
│   ├── seeds/                   # Default categories SQL seed
│   └── schema.sql               # Console reference dump (do not provision from this)
├── docs/
│   ├── API.md                   # HTTP & WebSocket endpoint contract
│   ├── ARCHITECTURE.md          # System architecture, data flow & security boundaries
│   ├── CHANGELOG.md             # Commit-backed history of main
│   └── CONTRIBUTING.md          # Setup, validation, migration & PR guidelines
├── public/                      # Favicon, PWA SVG icons, theme-init script
├── scripts/                     # Dev runner (dev.ts), SQL migration runner (migrate.ts)
├── src/
│   ├── app/                     # App entrypoint & route table (main.tsx, App.tsx)
│   ├── components/
│   │   ├── layout/              # MainLayout, AppSidebar, Header, PageHeading
│   │   ├── system/              # ErrorBoundary, ErrorState, ThemeProvider, AccentSync, Logo, toggles
│   │   └── ui/                  # Radix/Shadcn UI primitives & Recharts ChartContainer
│   ├── contexts/                # AuthContext & PreferencesContext
│   ├── features/
│   │   ├── accounts/            # Account cards, filters, summary cards, hooks & dialogs
│   │   ├── dashboard/           # StatCard, BudgetLimitsCard, BudgetOverview, SpendingChart, RecentTransactions, AICoach, AIAgentChat
│   │   ├── debts/               # DebtCard, DebtModal, PaymentModal, StrategyDialog (Payoff Planner)
│   │   ├── system-logs/         # LogTimeline, LogDetailDrawer, log visual helpers
│   │   └── transactions/        # TransactionTable, TransactionDialog, form validation
│   ├── hooks/                   # useAIInsights, useDebts, usePreferences, useSystemLogs, use-mobile, use-sidebar
│   ├── lib/                     # API client, auth client, AI models, debt math, CSV/export/date formatters
│   ├── pages/                   # Route pages & lazy-retry route registry (pages/index.ts)
│   ├── types/                   # Shared API, database & preference TypeScript types
│   └── index.css                # Tailwind v4 theme tokens & shared surface utilities
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/ci.yml
├── .env.example
├── vercel.json
└── vite.config.ts
```

## Documentation

- [**API Reference**](docs/API.md) — endpoints, authentication, status codes, rate limits, streaming chat, and cron behavior.
- [**Architecture**](docs/ARCHITECTURE.md) — runtime topology, frontend/API layering, chart architecture, database triggers, and staged RLS notes.
- [**Contributing**](docs/CONTRIBUTING.md) — prerequisites, validation checklist, migrations, and code conventions.
- [**Changelog**](docs/CHANGELOG.md) — summary of recent changes on `main`.
- [**Pull Request Template**](.github/PULL_REQUEST_TEMPLATE.md) — checklist used on PRs.
