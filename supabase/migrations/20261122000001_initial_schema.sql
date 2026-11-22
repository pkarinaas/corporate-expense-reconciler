-- Migration: Initial domain schema, indexes, and strict Row Level Security (RLS)
-- Tables: expenses, cash_adjustments, statements, statement_lines

-- 1. Expenses: daily captured receipts (credit card and petty cash)
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  merchant TEXT NOT NULL,
  concept TEXT NOT NULL DEFAULT '',
  purchase_date DATE NOT NULL,
  receipt_number TEXT,
  total_amount NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'ARS',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('credit_card', 'cash')),
  receipt_storage_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'matched', 'review_required', 'unmatched')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Cash adjustments: initial petty cash movements per billing period (Rendicion E.)
CREATE TABLE IF NOT EXISTS public.cash_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  billing_period VARCHAR(7) NOT NULL CHECK (billing_period ~ '^\d{4}-\d{2}$'),
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('previous_balance', 'deposit')),
  provider_label TEXT NOT NULL DEFAULT 'AP',
  concept TEXT NOT NULL,
  adjustment_date DATE NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Statements: monthly credit card billing cycles (metadata only, raw PDFs are never persisted)
CREATE TABLE IF NOT EXISTS public.statements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  billing_period VARCHAR(7) NOT NULL CHECK (billing_period ~ '^\d{4}-\d{2}$'),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'reconciled')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Statement lines: sanitized transaction lines extracted from monthly credit card statements
CREATE TABLE IF NOT EXISTS public.statement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  statement_id UUID NOT NULL REFERENCES public.statements(id) ON DELETE CASCADE,
  transaction_date DATE NOT NULL,
  coupon_number TEXT,
  merchant_raw TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  matched_expense_id UUID REFERENCES public.expenses(id) ON DELETE SET NULL,
  match_confidence TEXT NOT NULL DEFAULT 'unmatched' CHECK (match_confidence IN ('matched', 'review_required', 'unmatched')),
  line_order INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for frequent queries
CREATE INDEX IF NOT EXISTS idx_expenses_user_purchase_date
  ON public.expenses (user_id, purchase_date);

CREATE INDEX IF NOT EXISTS idx_expenses_user_payment_method_date
  ON public.expenses (user_id, payment_method, purchase_date);

CREATE INDEX IF NOT EXISTS idx_cash_adjustments_user_billing_period
  ON public.cash_adjustments (user_id, billing_period);

CREATE INDEX IF NOT EXISTS idx_statements_user_billing_period
  ON public.statements (user_id, billing_period);

CREATE INDEX IF NOT EXISTS idx_statement_lines_user_id
  ON public.statement_lines (user_id);

CREATE INDEX IF NOT EXISTS idx_statement_lines_statement_id_order
  ON public.statement_lines (statement_id, line_order);

CREATE INDEX IF NOT EXISTS idx_statement_lines_matched_expense_id
  ON public.statement_lines (matched_expense_id)
  WHERE matched_expense_id IS NOT NULL;

-- Row Level Security (RLS)
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_lines ENABLE ROW LEVEL SECURITY;

-- Policies for public.expenses
DROP POLICY IF EXISTS "expenses_select_own" ON public.expenses;
CREATE POLICY "expenses_select_own"
  ON public.expenses
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "expenses_insert_own" ON public.expenses;
CREATE POLICY "expenses_insert_own"
  ON public.expenses
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "expenses_update_own" ON public.expenses;
CREATE POLICY "expenses_update_own"
  ON public.expenses
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "expenses_delete_own" ON public.expenses;
CREATE POLICY "expenses_delete_own"
  ON public.expenses
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Policies for public.cash_adjustments
DROP POLICY IF EXISTS "cash_adjustments_select_own" ON public.cash_adjustments;
CREATE POLICY "cash_adjustments_select_own"
  ON public.cash_adjustments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "cash_adjustments_insert_own" ON public.cash_adjustments;
CREATE POLICY "cash_adjustments_insert_own"
  ON public.cash_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "cash_adjustments_update_own" ON public.cash_adjustments;
CREATE POLICY "cash_adjustments_update_own"
  ON public.cash_adjustments
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "cash_adjustments_delete_own" ON public.cash_adjustments;
CREATE POLICY "cash_adjustments_delete_own"
  ON public.cash_adjustments
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Policies for public.statements
DROP POLICY IF EXISTS "statements_select_own" ON public.statements;
CREATE POLICY "statements_select_own"
  ON public.statements
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "statements_insert_own" ON public.statements;
CREATE POLICY "statements_insert_own"
  ON public.statements
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "statements_update_own" ON public.statements;
CREATE POLICY "statements_update_own"
  ON public.statements
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "statements_delete_own" ON public.statements;
CREATE POLICY "statements_delete_own"
  ON public.statements
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Policies for public.statement_lines
DROP POLICY IF EXISTS "statement_lines_select_own" ON public.statement_lines;
CREATE POLICY "statement_lines_select_own"
  ON public.statement_lines
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "statement_lines_insert_own" ON public.statement_lines;
CREATE POLICY "statement_lines_insert_own"
  ON public.statement_lines
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "statement_lines_update_own" ON public.statement_lines;
CREATE POLICY "statement_lines_update_own"
  ON public.statement_lines
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "statement_lines_delete_own" ON public.statement_lines;
CREATE POLICY "statement_lines_delete_own"
  ON public.statement_lines
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
