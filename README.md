# Corporate Expense & Reconciliation

Mobile-first Progressive Web App (PWA) for receipt capture, monthly receipt verification, credit card statement reconciliation, and corporate Excel reporting.

## Live Demo & Access

**Production URL:** [https://corporate-expense-reconciler.vercel.app](https://corporate-expense-reconciler.vercel.app)

Public sign-up is disabled by design because this is a private corporate expense management tool backed by Supabase Row Level Security (RLS), private storage buckets, and authenticated API endpoints.

Credentials for an isolated test account are available upon request. If you would like to try the live application, feel free to reach out via [LinkedIn](https://www.linkedin.com/in/p-karina-acosta) or email (`pkarinaas@gmail.com`).

## Overview

Corporate Expense & Reconciliation streamlines the end-to-end corporate expense reporting workflow for field and administrative teams handling both corporate credit card purchases and cash (petty cash / fondo fijo) disbursements.

Instead of tracking paper tickets manually, losing thermal receipts, and reconciling bank PDFs row by row at month-end, users capture receipts directly from their phone camera, run server-side multimodal extraction, verify uploaded tickets in a monthly gallery, match credit card expenses against imported PDF or image statements, and export a formatted 3-sheet `.xlsx` workbook ready for accounting sign-off.

## Key Features

- **Mobile Receipt Capture (`/capture`):** Camera or gallery image upload with client-side JPEG compression, server-side OCR/extraction via a Supabase Edge Function, manual editing fallback, and upload to a private Supabase Storage bucket (`receipts`).
- **Expenses & Petty Cash Management (`/expenses`):** Full calendar date-range filtering (`From` / `To`), payment method and text search filters, period totals, inline edit and delete workflows, petty cash adjustments (`cash_adjustments`), and on-demand receipt inspection via a reusable modal (`Ver ticket`).
- **Monthly Receipt Gallery (`/tickets`, `/tickets/:yearMonth`):** Receipt-backed expenses grouped from newest to oldest calendar month (`01/MM/YYYY - DD/MM/YYYY`), batch-signed Storage thumbnail grid (`createSignedUrls`), reconciliation status indicators, and full-size modal preview with per-image retry support.
- **Credit Card Statement Reconciliation (`/reconcile`):** Statement upload (PDF or image) parsed through a dedicated Supabase Edge Function, editable draft review before persistence, automatic matching engine (`±` date tolerance and amount matching for credit card expenses), and manual link/unlink or expense creation flows.
- **Corporate Reporting & Print Summary (`/export`):** Period consolidated preview (`Credit Card`, `Cash`, `Petty Cash`, net balance, and reconciliation status), downloadable 3-sheet `.xlsx` report (`Rendicion E.`, `Rendicion TC`, and `Tickets` with embedded receipt images and `=SUM(...)` formulas), and an A4 `@media print` summary view.
- **Installable PWA & Security:** Offline connectivity indicator, non-blocking Service Worker update prompt with foreground `visibilitychange` checks (60s cooldown), safe `ngsw-config.json` that excludes Supabase API endpoints from Service Worker caching, Row Level Security (`auth.uid() = user_id`) across all PostgreSQL tables and Storage objects, and zero AI keys in the frontend bundle.

## Tech Stack

- **Frontend:** Angular 22 (`^22.1.0`, Standalone Components, Signals, `ChangeDetectionStrategy.OnPush`, `@if`/`@for`/`@switch`, lazy-loaded routes), TypeScript (`~6.0.2`, `strict: true`), RxJS (`~7.8.0`)
- **Backend, Database & Storage:** Supabase (`@supabase/supabase-js` `^2.119.2`), PostgreSQL with Row Level Security (RLS), Supabase Auth, Private Storage (`receipts` bucket with time-limited Signed URLs)
- **Serverless AI Processing:** Supabase Edge Functions (Deno + TypeScript: `extract-receipt` and `extract-statement`) powered by Gemini (`gemini-3.8-flash`)
- **Reporting & Exports:** ExcelJS (`^4.4.0`) for native multi-sheet `.xlsx` generation with embedded JPEG images, and CSS `@media print` for A4 PDF output
- **PWA, Testing & Tooling:** `@angular/service-worker` (`^22.1.0`), Vitest (`^4.0.8`) + `jsdom` (`^28.0.0`), ESLint (`^10.14.0`), `angular-eslint` (`22.8.0`), `typescript-eslint` (`8.72.2`), Prettier (`^3.8.1`)
- **CI/CD & Hosting:** GitHub Actions (`.github/workflows/ci.yml`), Vercel (`vercel.json` SPA routing and Service Worker cache headers)

For system design decisions, database schema details, and RLS policies, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Screenshots

| Expense Modal Preview | Monthly Tickets Gallery | Consolidated Export Summary |
| :---: | :---: | :---: |
| ![Expense Receipt Modal](docs/screenshots/expenses-modal.png) | ![Monthly Tickets Gallery](docs/screenshots/tickets-gallery.png) | ![Consolidated Export Summary](docs/screenshots/export-summary.png) |

## Getting Started

### Prerequisites

- Node.js `24.x` (matches `.github/workflows/ci.yml`)
- npm `12.x` (matches `packageManager` in `package.json`)
- A Supabase project configured with the migrations in `supabase/migrations/` and, for AI extraction, the Edge Functions in `supabase/functions/`

### 1. Clone and install dependencies

```bash
git clone https://github.com/pkarinaas/corporate-expense-reconciler.git
cd corporate-expense-reconciler
npm ci
```

### 2. Configure environment variables

Copy `.env.example` to `.env` (or `.env.local`) in the repository root and set your public Supabase project values:

```bash
cp .env.example .env
```

```dotenv
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<your-supabase-publishable-key>
```

The script `scripts/set-env.mjs` reads `process.env`, `.env.local`, and `.env` (in that order of precedence) and generates `src/environments/environment.ts` and `src/environments/environment.development.ts` automatically before `start`, `build`, `watch`, `test`, and `lint` via npm `pre*` lifecycle hooks (or manually via `npm run env`).

`GEMINI_API_KEY` and `GEMINI_MODEL` (`gemini-3.8-flash`) are server-side secrets for Supabase Edge Functions only. Configure them in Supabase via `supabase secrets set` and never expose them in the Angular frontend.

### 3. Database schema and Edge Functions (backend setup)

If setting up a fresh Supabase instance, apply the SQL migrations and deploy the Edge Functions from `supabase/`:

- `supabase/migrations/20261122000001_initial_schema.sql`
- `supabase/migrations/20261122000002_storage_receipts_bucket.sql`
- `supabase/functions/extract-receipt/`
- `supabase/functions/extract-statement/`

### 4. Start the development server

```bash
npm start
```

Open `http://localhost:4200` in your browser.

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Generates environment files and serves the app locally via `ng serve` |
| `npm run build` | Generates environment files and builds the production bundle and PWA Service Worker (`ng build`) |
| `npm run watch` | Runs `ng build --watch --configuration development` |
| `npm run lint` | Runs ESLint across `src/**/*.ts` and `src/**/*.html` (`ng lint`) |
| `npm test` | Runs Vitest unit tests in watch mode (`ng test`) |
| `npm run test:ci` | Runs the full unit test suite once for CI (`ng test --watch=false`) |
| `npm run env` | Runs `node scripts/set-env.mjs` to regenerate `src/environments/` files |
