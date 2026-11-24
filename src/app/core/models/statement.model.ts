export type SupportedStatementMimeType =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp';

export type StatementStatus = 'pending' | 'in_progress' | 'reconciled';
export type StatementMatchConfidence = 'matched' | 'review_required' | 'unmatched';
export type StatementCurrency = 'ARS' | 'USD';

export interface ExtractedStatementItem {
  readonly transaction_date: string | null;
  readonly merchant: string;
  readonly amount: number;
  readonly currency: string;
  readonly installment: string | null;
  readonly is_fee_or_tax: boolean;
}

export interface ExtractedStatementResponse {
  readonly statement_period_start: string | null;
  readonly statement_period_end: string | null;
  readonly closing_date: string | null;
  readonly card_brand: string | null;
  readonly items: readonly ExtractedStatementItem[];
}

export interface StatementMetadata {
  readonly statement_period_start?: string | null;
  readonly statement_period_end?: string | null;
  readonly closing_date?: string | null;
  readonly card_brand?: string | null;
}

export interface StatementLineMetadata {
  readonly currency?: string;
  readonly installment?: string | null;
  readonly is_fee_or_tax?: boolean;
}

export interface StatementLine {
  readonly id: string;
  readonly user_id: string;
  readonly statement_id: string;
  readonly transaction_date: string;
  readonly coupon_number: string | null;
  readonly merchant_raw: string;
  readonly amount: number;
  readonly matched_expense_id: string | null;
  readonly match_confidence: StatementMatchConfidence;
  readonly line_order: number;
  readonly metadata: StatementLineMetadata;
  readonly created_at: string;
}

export interface CreditCardStatement {
  readonly id: string;
  readonly user_id: string;
  readonly billing_period: string;
  readonly uploaded_at: string;
  readonly status: StatementStatus;
  readonly metadata: StatementMetadata;
  readonly created_at: string;
  readonly lines: readonly StatementLine[];
}

export interface CreateStatementLineInput {
  readonly transaction_date: string;
  readonly merchant: string;
  readonly amount: number;
  readonly currency: string;
  readonly installment?: string | null;
  readonly is_fee_or_tax: boolean;
  readonly coupon_number?: string | null;
}

export interface CreateStatementInput {
  readonly billing_period?: string;
  readonly statement_period_start: string | null;
  readonly statement_period_end: string | null;
  readonly closing_date: string | null;
  readonly card_brand: string | null;
  readonly items: readonly CreateStatementLineInput[];
}

export interface EditableStatementLine {
  readonly localId: string;
  readonly transaction_date: string;
  readonly merchant: string;
  readonly amount: number;
  readonly currency: string;
  readonly installment: string | null;
  readonly is_fee_or_tax: boolean;
}
