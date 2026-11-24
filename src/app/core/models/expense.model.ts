export type PaymentMethod = 'credit_card' | 'cash';

export type ExpenseStatus = 'pending' | 'matched' | 'review_required' | 'unmatched';

export interface Expense {
  readonly id: string;
  readonly user_id: string;
  readonly merchant: string;
  readonly concept: string;
  readonly purchase_date: string;
  readonly receipt_number: string | null;
  readonly total_amount: number;
  readonly currency: string;
  readonly payment_method: PaymentMethod;
  readonly receipt_storage_path: string | null;
  readonly status: ExpenseStatus;
  readonly metadata: Record<string, unknown>;
  readonly created_at: string;
}

export interface CreateExpenseInput {
  readonly merchant: string;
  readonly concept: string;
  readonly purchase_date: string;
  readonly receipt_number: string | null;
  readonly total_amount: number;
  readonly currency?: string;
  readonly payment_method: PaymentMethod;
}

export interface UpdateExpenseInput {
  readonly merchant: string;
  readonly concept: string;
  readonly purchase_date: string;
  readonly receipt_number: string | null;
  readonly total_amount: number;
  readonly payment_method: PaymentMethod;
}

export interface ExtractedReceiptData {
  readonly merchant: string | null;
  readonly purchase_date: string | null;
  readonly receipt_number: string | null;
  readonly total_amount: number | null;
  readonly currency: string;
  readonly suggested_concept: string | null;
}
