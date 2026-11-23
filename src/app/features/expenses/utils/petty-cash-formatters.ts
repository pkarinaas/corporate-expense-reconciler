import {
  CashAdjustmentType,
  PettyCashAdjustment,
  toCashFundImpact,
} from '../../../core/models/petty-cash.model';
import { formatArsCurrency } from './expense-formatters';

export interface PettyCashSummary {
  readonly netAdjustments: number;
  readonly cashExpensesTotal: number;
  readonly balance: number;
  readonly isPositiveOrZero: boolean;
  readonly statusLabel: 'Disponible' | 'A reintegrar';
  readonly formattedAdjustments: string;
  readonly formattedCashExpenses: string;
  readonly formattedBalance: string;
}

/**
 * Returns the Spanish display label for a petty cash adjustment type.
 */
export function getCashAdjustmentTypeLabel(type: CashAdjustmentType): string {
  return type === 'deposit' ? 'Adelanto / Depósito' : 'Saldo anterior';
}

/**
 * Formats a petty cash fund impact amount with explicit + or - sign in Argentine pesos.
 */
export function formatSignedArsCurrency(impactAmount: number): string {
  const safe = Number.isFinite(impactAmount) ? impactAmount : 0;
  if (safe > 0) {
    return `+${formatArsCurrency(safe)}`;
  }
  return formatArsCurrency(safe);
}

/**
 * Computes net petty cash advances, cash expenses, and remaining balance for the active period.
 */
export function calculatePettyCashSummary(
  adjustments: readonly PettyCashAdjustment[],
  cashExpensesTotal: number,
): PettyCashSummary {
  let netAdjustments = 0;
  for (const adjustment of adjustments) {
    netAdjustments += toCashFundImpact(adjustment.amount);
  }

  const roundedAdjustments = Math.round(netAdjustments * 100) / 100;
  const roundedCashExpenses = Math.round(cashExpensesTotal * 100) / 100;
  const balance = Math.round((roundedAdjustments - roundedCashExpenses) * 100) / 100;
  const normalizedBalance = balance === 0 ? 0 : balance;
  const isPositiveOrZero = normalizedBalance >= 0;

  return {
    netAdjustments: roundedAdjustments,
    cashExpensesTotal: roundedCashExpenses,
    balance: normalizedBalance,
    isPositiveOrZero,
    statusLabel: isPositiveOrZero ? 'Disponible' : 'A reintegrar',
    formattedAdjustments: formatArsCurrency(roundedAdjustments),
    formattedCashExpenses: formatArsCurrency(roundedCashExpenses),
    formattedBalance: formatArsCurrency(normalizedBalance),
  };
}
