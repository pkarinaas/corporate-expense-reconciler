import { ExpenseStatus, PaymentMethod } from '../../../core/models/expense.model';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DateRange {
  readonly fromDate: string;
  readonly toDate: string;
}

/**
 * Returns the first and last ISO date (YYYY-MM-DD) of the current local calendar month.
 */
export function getCurrentMonthDateRange(): DateRange {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const paddedMonth = String(month).padStart(2, '0');
  const paddedLastDay = String(lastDay).padStart(2, '0');

  return {
    fromDate: `${year}-${paddedMonth}-01`,
    toDate: `${year}-${paddedMonth}-${paddedLastDay}`,
  };
}

/**
 * Formats a numeric amount in Argentine pesos (e.g., "$ 125.430,50").
 */
export function formatArsCurrency(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const fixed = Math.abs(safeAmount).toFixed(2);
  const [integerPart, decimalPart] = fixed.split('.');
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$ ${formattedInteger},${decimalPart}`;
}

/**
 * Formats an ISO 8601 date string (YYYY-MM-DD) into DD/MM/YYYY without timezone shifts.
 */
export function formatDisplayDate(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Returns the Spanish label for an expense payment method badge.
 */
export function getPaymentMethodLabel(method: PaymentMethod): string {
  return method === 'credit_card' ? 'Tarjeta' : 'Efectivo';
}

/**
 * Returns the Spanish label for a reconciliation status badge.
 */
export function getExpenseStatusLabel(status: ExpenseStatus): string {
  switch (status) {
    case 'matched':
      return 'Conciliado';
    case 'review_required':
      return 'Revisar';
    case 'unmatched':
      return 'Sin conciliar';
    case 'pending':
    default:
      return 'Pendiente';
  }
}
