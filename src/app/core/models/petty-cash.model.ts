export type CashAdjustmentType = 'previous_balance' | 'deposit';

export interface PettyCashAdjustment {
  readonly id: string;
  readonly user_id: string;
  readonly billing_period: string;
  readonly adjustment_type: CashAdjustmentType;
  readonly provider_label: string;
  readonly concept: string;
  readonly adjustment_date: string;
  readonly amount: number;
  readonly metadata: Record<string, unknown>;
  readonly created_at: string;
}

export interface CreatePettyCashAdjustmentInput {
  readonly adjustment_type: CashAdjustmentType;
  readonly provider_label?: string;
  readonly concept: string;
  readonly adjustment_date: string;
  readonly amount: number;
  readonly billing_period?: string;
}

export interface UpdatePettyCashAdjustmentInput {
  readonly adjustment_type: CashAdjustmentType;
  readonly provider_label?: string;
  readonly concept: string;
  readonly adjustment_date: string;
  readonly amount: number;
  readonly billing_period?: string;
}

/**
 * Converts a stored database adjustment amount into its petty cash fund impact.
 * In cash_adjustments, deposits/advances are stored negative so Rendicion E. =SUM(...) subtracts them.
 */
export function toCashFundImpact(storedAmount: number): number {
  const impact = -storedAmount;
  return impact === 0 ? 0 : impact;
}

/**
 * Converts a UI cash fund impact (+ for deposits/advances, - for returns) into the stored DB sign.
 */
export function toStoredAdjustmentAmount(cashFundImpact: number): number {
  const stored = -Math.round(cashFundImpact * 100) / 100;
  return stored === 0 ? 0 : stored;
}
