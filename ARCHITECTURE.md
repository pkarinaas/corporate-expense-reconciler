# ARCHITECTURE.md

## 1. Project Overview
Corporate Expense & Reconciliation PWA. A Progressive Web App designed to capture physical purchase receipts (~100/month) via smartphone camera for both **corporate credit card** and **cash (petty cash / fondo fijo)** expenses, extract structured data using multimodal AI, reconcile credit card expenses monthly against credit card statements (PDF/CSV), and export an audited native Microsoft Excel (`.xlsx`) workbook matching the company's 3-sheet reporting template (`Rendicion E.`, `Rendicion TC`, `Tickets`).

---

## 2. Tech Stack & Infrastructure
* **Frontend:** Angular 22+ (PWA enabled via `@angular/pwa`), TypeScript (strict mode), ESLint (`@angular-eslint/schematics`).
* **Backend & Database:** Supabase (PostgreSQL, Auth, Private Storage, Edge Functions with Deno/TypeScript).
* **AI Processing:** Gemini API (Paid Tier) invoked exclusively from Supabase Edge Functions.
* **Client-Side Utilities:**
  * `pdfjs-dist` for local PDF text extraction and PII sanitization.
  * `papaparse` for CSV reading.
  * `exceljs` for generating native `.xlsx` workbooks with preserved formulas, merged cells, currency formatting, and embedded JPEG receipt images.
* **Hosting & CI/CD:** Vercel (connected to `main` for production and `develop` for preview) + GitHub Actions (`lint`, `test`, `build` on every PR).

---

## 3. Repository Structure
Single repository containing both the Angular PWA and Supabase backend artifacts (migrations and Edge Functions).

```text
/
├── .github/workflows/          # CI/CD pipelines (ci.yml: lint, test, build)
├── supabase/
│   ├── migrations/             # Versioned SQL migrations (tables, RLS, indexes)
│   └── functions/              # Supabase Edge Functions (Deno)
│       ├── extract-receipt/    # Calls Gemini API for receipt image OCR
│       └── parse-statement/    # Calls Gemini API for sanitized statement text
├── src/
│   ├── app/
│   │   ├── core/               # Singleton services, auth guards, interceptors, Supabase client
│   │   ├── shared/             # Reusable dumb components, pipes, directives, shared types
│   │   └── features/           # Feature-based vertical slices
│   │       ├── auth/           # Login / session handling
│   │       ├── capture/        # Camera capture, JPEG compression, preview & manual edit
│   │       ├── expenses/       # Monthly expense list (card + cash), petty cash adjustments, filters
│   │       ├── reconciliation/ # Statement upload, PII sanitizer, matching engine, split UI
│   │       └── export/         # Decoupled ExcelJS 3-sheet workbook builder
│   └── environments/           # Environment configs (public keys ONLY)
├── ARCHITECTURE.md             # This file
└── .env.example                # Template for required environment variables
```

---

## 4. Angular 22+ & Clean Code Conventions

### Architecture & Reactivity
* **Standalone Only:** Do not use `NgModule`. All components, directives, and pipes must be standalone.
* **Signals First:** Use Angular Signals (`signal`, `computed`, `effect`, `input()`, `output()`) for component state and derived values. Use RxJS only when handling complex asynchronous streams or interoperability.
* **Change Detection:** Always set `changeDetection: ChangeDetectionStrategy.OnPush` on every component.
* **Control Flow:** Use Angular's built-in control flow (`@if`, `@for`, `@switch`, `@defer`). Do not use legacy structural directives (`*ngIf`, `*ngFor`).
* **Dependency Injection:** Use the `inject()` function instead of constructor-based dependency injection.

### Component & Service Design
* **Smart vs. Dumb Separation:**
  * *Container (Smart) components* interact with services/stores and manage state.
  * *Presentational (Dumb) components* receive data via `input()` and emit events via `output()` without direct service dependencies.
* **No Logic in Templates:** Keep templates declarative. Move formatting, filtering, or reconciliation calculations to `computed()` signals or dedicated pure TypeScript services.
* **TypeScript Strictness & Linting:** `strict: true` is mandatory. Never use `any`; use `unknown` with type guards or explicit interfaces/types. All code must pass `npm run lint` without errors or warnings.

### Language & Formatting Standards
* **English:** All source code, variable/function names, TypeScript interfaces, database tables/columns, SQL migrations, comments, and technical documentation.
* **Spanish:** All user-facing UI text, button labels, validation messages, error toasts, and exported Excel labels/headers.
* **Date, Time & Currency:** Store dates as ISO 8601 (`YYYY-MM-DD`), timestamps in UTC, and monetary amounts as standard numeric decimals (`DECIMAL(12,2)`). Parse Argentine currency strings (e.g., `87.018,64` -> `87018.64`) cleanly. Display times in 24-hour format (`HH:mm`).

---

## 5. Database Design & Extensibility Rules

### Schema Strategy
* All tables must include `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `user_id UUID NOT NULL REFERENCES auth.users(id)`, and `created_at TIMESTAMPTZ DEFAULT now()`.
* **Extensibility (`JSONB`):** Core tables (`expenses`, `statement_lines`) must include a `metadata JSONB DEFAULT '{}'::jsonb` column to accommodate variable accounting fields (e.g., CUIT, invoice type, installments, cost center) without breaking core schemas.

### Core Entities
* **`expenses`:** Daily captured receipts for both payment methods.
  * Columns: `merchant` (Razón Social), `concept` (motivo del gasto, ej: "Cena", "Peaje"), `purchase_date`, `receipt_number` (`N° DE COMP`, nullable), `total_amount`, `currency` (default `'ARS'`), `payment_method` (`'credit_card' | 'cash'`), `receipt_storage_path`, `status` (`'pending' | 'matched' | 'review_required' | 'unmatched'`), `metadata`.
* **`cash_adjustments`:** Initial petty cash movements for the `Rendicion E.` sheet per reporting period.
  * Columns: `billing_period` (`YYYY-MM`), `adjustment_type` (`'previous_balance' | 'deposit'`), `provider_label` (default `'AP'`), `concept`, `adjustment_date`, `amount` (stored as negative decimal to subtract from total), `metadata`.
* **`statements`:** Monthly credit card billing cycles.
  * Columns: `billing_period` (`YYYY-MM`), `uploaded_at`, `status`.
* **`statement_lines`:** Extracted transactions from the credit card statement.
  * Columns: `statement_id`, `transaction_date`, `coupon_number` (6-digit coupon from statement), `merchant_raw`, `amount`, `matched_expense_id` (nullable FK to `expenses`), `match_confidence`, `metadata`.

---

## 6. Security & Privacy Architecture (NON-NEGOTIABLE)

Agents must strictly enforce the following security boundaries:

1. **Zero AI Keys in Frontend:** Never call Gemini or any external AI API from Angular. Never place AI API keys in `src/environments/`. All AI calls must go through Supabase Edge Functions reading secrets via `Deno.env.get(...)`.
2. **Client-Side PDF Sanitization:**
   * Credit card statements contain PII (full name, address, account/card numbers, credit limits).
   * Angular must parse the PDF locally in browser memory using `pdfjs-dist`, strip header/footer blocks, and mask patterns matching card numbers, DNI, and CUIT before sending **only anonymized transaction lines** to the `parse-statement` Edge Function.
3. **Zero Statement PDF Persistence:** Never upload or store the raw credit card statement PDF in Supabase Storage. Process it in memory and discard it immediately after extracting the structured lines.
4. **Private Storage Buckets & JPEG Compression:**
   * Receipt images must be compressed client-side to **JPEG** (max width `1200px`, quality ~`0.75`) for ExcelJS compatibility and manageable `.xlsx` file sizes.
   * Store images in a **private** Supabase Storage bucket (`receipts`), organized under `{user_id}/{year}/{month}/{expense_id}.jpg`.
   * Never make the bucket public. Generate time-limited **Signed URLs** on demand for UI previews and download blobs securely when building the Excel export.
5. **Strict Row Level Security (RLS):**
   * Enable RLS on **every** table and Storage bucket.
   * Every policy must enforce `auth.uid() = user_id` for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
6. **Secret Management:** `.env` files are strictly gitignored. Never hardcode tokens, service role keys, or credentials in code or tests.

---

## 7. Core Domain Modules & Decoupling

* **Input Isolation (`features/reconciliation/parsers/`):** Isolate PDF text extraction, PII sanitization, Argentine number normalization (`87.018,64` -> `87018.64`), block year/month inheritance (e.g., `26 Agosto` applied to subsequent day rows), and CSV parsing behind a common `StatementParser` interface outputting `ParsedStatementLine[]`.
* **Reconciliation Engine (`features/reconciliation/engine/`):** Pure TypeScript service (100% unit-testable, zero Angular/Supabase dependencies).
  * Matches only `payment_method === 'credit_card'` expenses against `statement_lines`.
  * Matches exact `total_amount` with configurable date tolerance (default `±2 days`) and handles duplicate amounts on different dates cleanly.
  * Assigns deterministic states: `matched` (green), `review_required` (yellow - e.g., aggregator names like `MERPAGO*`, `PAYU*AR*`, `TACATACA*`, or wider date gaps), `unmatched` (red).
* **Output Isolation (`features/export/`):** Uses `exceljs` to generate a native `.xlsx` file matching the company template:
  * Sheet 1 (`Rendicion E.`): Header metadata, `cash_adjustments` (negative values), cash `expenses` (`B`: Razón Social, `C:D` merged: Concepto, `E`: Fecha, `F`: N° de Comp, `G`: Total), dynamic `=SUM(...)` formula, signature block.
  * Sheet 2 (`Rendicion TC`): Same column structure populated in the exact order of the reconciled credit card statement, dynamic `=SUM(...)` formula, signature block.
  * Sheet 3 (`Tickets`): Embedded JPEG receipt images ordered strictly following the `Rendicion E.` and `Rendicion TC` listings.

---

## 8. Git Workflow & Commit Standards
* **Branches:**
  * `main`: Production-ready code (auto-deploys to Vercel Production).
  * `develop`: Default integration branch for completed features.
  * Feature branches: `feat/<issue-number>-<short-name>` or `fix/<issue-number>-<short-name>` branched from `develop`.
* **Pull Requests:** Every feature/fix merges into `develop` via PR referencing the issue (`Closes #N`). Merge `develop` into `main` only when a full Milestone is tested and verified.
* **Commits:** Follow **Conventional Commits** in English (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`).

---

## 9. Agent Operating Rules (Antigravity)
* **Read Before Writing:** Always read `ARCHITECTURE.md` and inspect existing types, services, and `supabase/migrations/` before creating new files.
* **Small, Focused Diffs:** Implement one task/issue at a time. Do not refactor unrelated modules unless explicitly requested.
* **No Unapproved Dependencies:** Do not install new npm packages without stating the reason and confirming necessity.
* **Always Include Tests for Pure Logic:** Any change to the PII sanitizer, Argentine currency parser, or reconciliation matching engine must include unit tests covering edge cases (date boundaries, duplicate amounts, masked PII patterns).
* **Verify RLS on Migrations:** Every new SQL table migration must include `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and its corresponding policies in the same file.