# ARCHITECTURE.md

## 1. Project Overview
Corporate Expense & Reconciliation PWA. A Progressive Web App designed to capture physical purchase receipts (~100/month) via smartphone camera, extract structured data using multimodal AI, reconcile them monthly against credit card statements (PDF/CSV), and export an audited Excel report.

---

## 2. Tech Stack & Infrastructure
* **Frontend:** Angular 22+ (PWA enabled via `@angular/pwa`), TypeScript (strict mode).
* **Backend & Database:** Supabase (PostgreSQL, Auth, Private Storage, Edge Functions with Deno/TypeScript).
* **AI Processing:** Gemini API (Paid Tier) invoked exclusively from Supabase Edge Functions.
* **Client-Side Utilities:**
  * `pdfjs-dist` for local PDF text extraction and PII sanitization.
  * `papaparse` / `xlsx` for CSV reading and Excel (`.xlsx`) export generation.
* **Hosting & CI/CD:** Vercel (connected to `main` for production and `develop` for preview) + GitHub Actions.

---

## 3. Repository Structure
Single repository containing both the Angular PWA and Supabase backend artifacts (migrations and Edge Functions).

```text
/
├── .github/workflows/          # CI/CD pipelines (lint, test, build)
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
│   │       ├── capture/        # Camera capture, image compression, preview & manual edit
│   │       ├── expenses/       # Monthly expense list, filters, receipt detail modal
│   │       ├── reconciliation/ # Statement upload, PII sanitizer, matching engine, split UI
│   │       └── export/         # Decoupled Excel report builder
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
* **TypeScript Strictness:** `strict: true` is mandatory. Never use `any`; use `unknown` with type guards or explicit interfaces/types.

### Language & Formatting Standards
* **English:** All source code, variable/function names, TypeScript interfaces, database tables/columns, SQL migrations, comments, and technical documentation.
* **Spanish:** All user-facing UI text, button labels, validation messages, error toasts, and exported Excel column headers.
* **Date & Time:** Store dates as ISO 8601 (`YYYY-MM-DD`) and timestamps in UTC. Display times in 24-hour format (`HH:mm`).

---

## 5. Database Design & Extensibility Rules

### Schema Strategy
* All tables must include `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `user_id UUID NOT NULL REFERENCES auth.users(id)`, and `created_at TIMESTAMPTZ DEFAULT now()`.
* **Extensibility (`JSONB`):** Core tables (`expenses`, `statement_lines`) must include a `metadata JSONB DEFAULT '{}'::jsonb` column. This allows storing variable bank or accounting fields (e.g., CUIT, invoice type, installments, cost center) without breaking core schemas when requirements evolve.
* **Core Entities:**
  * `expenses`: Daily captured receipts (`merchant`, `purchase_date`, `total_amount`, `currency`, `receipt_storage_path`, `status`, `metadata`).
  * `statements`: Monthly billing cycles (`billing_period`, `uploaded_at`, `status`).
  * `statement_lines`: Extracted transactions from the credit card statement (`statement_id`, `transaction_date`, `merchant_raw`, `amount`, `matched_expense_id`, `match_confidence`, `metadata`).

---

## 6. Security & Privacy Architecture (NON-NEGOTIABLE)

Agents must strictly enforce the following security boundaries:

1. **Zero AI Keys in Frontend:** Never call Gemini or any external AI API from Angular. Never place AI API keys in `src/environments/`. All AI calls must go through Supabase Edge Functions reading secrets via `Deno.env.get(...)`.
2. **Client-Side PDF Sanitization:**
   * Credit card statements contain PII (full name, address, account/card numbers, credit limits).
   * Angular must parse the PDF locally in browser memory using `pdfjs-dist`, strip header/footer blocks, and mask patterns matching card numbers, DNI, and CUIT before sending **only anonymized transaction lines** to the `parse-statement` Edge Function.
3. **Zero Statement PDF Persistence:** Never upload or store the raw credit card statement PDF in Supabase Storage. Process it in memory and discard it immediately after extracting the structured lines.
4. **Private Storage Buckets & Signed URLs:**
   * Receipt images must be stored in a **private** Supabase Storage bucket (`receipts`), organized under `{user_id}/{year}/{month}/{expense_id}.webp`.
   * Never make the bucket public. Generate time-limited **Signed URLs** on demand for UI previews and Excel export links.
5. **Strict Row Level Security (RLS):**
   * Enable RLS on **every** table and Storage bucket.
   * Every policy must enforce `auth.uid() = user_id` for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
6. **Secret Management:** `.env` files are strictly gitignored. Never hardcode tokens, service role keys, or credentials in code or tests.

---

## 7. Core Domain Modules & Decoupling

To prevent rework when real bank statement formats or accounting templates change:

* **Input Isolation (`features/reconciliation/parsers/`):** Isolate PDF text extraction, PII sanitization, and CSV parsing behind a common `StatementParser` interface that always outputs a normalized `ParsedStatementLine[]` array.
* **Reconciliation Engine (`features/reconciliation/engine/`):** Pure TypeScript service (100% unit-testable, zero Angular/Supabase dependencies).
  * Matches exact `total_amount` with a configurable date tolerance (default `±2 days`).
  * Assigns deterministic states: `matched` (green), `review_required` (yellow - same amount with wider date gap or ambiguous merchant), `unmatched` (red).
* **Output Isolation (`features/export/`):** Isolate Excel generation behind an `ExportTemplate` mapper so column ordering, formatting, and Signed URL hyperlinks can be adjusted without touching reconciliation logic.

---

## 8. Git Workflow & Commit Standards
* **Branches:**
  * `main`: Production-ready code (auto-deploys to Vercel Production).
  * `develop`: Integration branch for completed features.
  * Feature branches: `feat/<short-name>` or `fix/<short-name>` branched from `develop`.
* **Pull Requests:** Every feature/fix merges into `develop` via PR. Merge `develop` into `main` only when a full Milestone is tested and verified.
* **Commits:** Follow **Conventional Commits** in English (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`).

---

## 9. Agent Operating Rules (Antigravity)
* **Read Before Writing:** Always check existing types, services, and `supabase/migrations/` before creating new files.
* **Small, Focused Diffs:** Implement one task/issue at a time. Do not refactor unrelated modules unless explicitly requested.
* **No Unapproved Dependencies:** Do not install new npm packages without stating the reason and confirming necessity.
* **Always Include Tests for Pure Logic:** Any change to the PII sanitizer or the reconciliation matching engine must include unit tests covering edge cases (date boundaries, duplicate amounts, masked PII patterns).
* **Verify RLS on Migrations:** Every new SQL table migration must include `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and its corresponding policies in the same file.