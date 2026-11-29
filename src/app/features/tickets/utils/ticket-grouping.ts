import { Expense, ExpenseStatus, PaymentMethod } from '../../../core/models/expense.model';

const YEAR_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const SPANISH_MONTH_NAMES: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export interface MonthCalendarMetadata {
  readonly yearMonth: string;
  readonly title: string;
  readonly fromDate: string;
  readonly toDate: string;
  readonly dateRangeLabel: string;
}

export interface TicketMonthGroup {
  readonly yearMonth: string;
  readonly title: string;
  readonly dateRangeLabel: string;
  readonly fromDate: string;
  readonly toDate: string;
  readonly ticketCount: number;
  readonly countLabel: string;
}

/**
 * Returns the exact number of calendar days in a 1-based month (1..12), accounting for leap years.
 */
export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Builds Spanish month title and exact calendar range (01/MM/YYYY - DD/MM/YYYY) for a YYYY-MM key.
 */
export function getMonthCalendarMetadata(yearMonth: string): MonthCalendarMetadata | null {
  const match = YEAR_MONTH_PATTERN.exec(yearMonth.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const monthPadded = match[2];
  const lastDay = getLastDayOfMonth(year, month);
  const lastDayPadded = String(lastDay).padStart(2, '0');
  const monthName = SPANISH_MONTH_NAMES[month - 1];

  return {
    yearMonth: `${match[1]}-${monthPadded}`,
    title: `${monthName} ${match[1]}`,
    fromDate: `${match[1]}-${monthPadded}-01`,
    toDate: `${match[1]}-${monthPadded}-${lastDayPadded}`,
    dateRangeLabel: `01/${monthPadded}/${match[1]} - ${lastDayPadded}/${monthPadded}/${match[1]}`,
  };
}

/**
 * Formats singular/plural ticket count labels in Spanish.
 */
export function formatTicketCountLabel(count: number): string {
  return count === 1 ? '1 ticket' : `${count} tickets`;
}

/**
 * Groups expenses with attached receipt paths by calendar month (YYYY-MM), sorted newest first.
 */
export function groupTicketsByMonth(expenses: readonly Expense[]): TicketMonthGroup[] {
  const countsByMonth = new Map<string, number>();

  for (const expense of expenses) {
    const storagePath = expense.receipt_storage_path?.trim();
    if (!storagePath) {
      continue;
    }

    const dateMatch = ISO_DATE_PATTERN.exec(expense.purchase_date.trim());
    if (!dateMatch) {
      continue;
    }

    const yearMonth = `${dateMatch[1]}-${dateMatch[2]}`;
    countsByMonth.set(yearMonth, (countsByMonth.get(yearMonth) ?? 0) + 1);
  }

  const sortedYearMonths = Array.from(countsByMonth.keys()).sort((a, b) => b.localeCompare(a));
  const groups: TicketMonthGroup[] = [];

  for (const yearMonth of sortedYearMonths) {
    const metadata = getMonthCalendarMetadata(yearMonth);
    const ticketCount = countsByMonth.get(yearMonth) ?? 0;
    if (!metadata || ticketCount === 0) {
      continue;
    }

    groups.push({
      yearMonth: metadata.yearMonth,
      title: metadata.title,
      dateRangeLabel: metadata.dateRangeLabel,
      fromDate: metadata.fromDate,
      toDate: metadata.toDate,
      ticketCount,
      countLabel: formatTicketCountLabel(ticketCount),
    });
  }

  return groups;
}

/**
 * Formats an ISO 8601 date string (YYYY-MM-DD) into DD/MM/YYYY without timezone shifts.
 */
export function formatTicketDisplayDate(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }

  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Formats a numeric amount in Argentine pesos (e.g., "$ 125.430,50").
 */
export function formatTicketArsCurrency(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const fixed = Math.abs(safeAmount).toFixed(2);
  const [integerPart, decimalPart] = fixed.split('.');
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$ ${formattedInteger},${decimalPart}`;
}

/**
 * Returns the Spanish label for a payment method badge.
 */
export function getTicketPaymentMethodLabel(method: PaymentMethod): string {
  return method === 'credit_card' ? 'Tarjeta' : 'Efectivo';
}

/**
 * Returns the Spanish label for a reconciliation status badge, matching /expenses.
 */
export function getTicketStatusLabel(status: ExpenseStatus): string {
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
