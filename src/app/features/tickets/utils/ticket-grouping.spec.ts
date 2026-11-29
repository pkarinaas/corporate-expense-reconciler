import { Expense } from '../../../core/models/expense.model';
import {
  formatTicketArsCurrency,
  formatTicketCountLabel,
  formatTicketDisplayDate,
  getLastDayOfMonth,
  getMonthCalendarMetadata,
  getTicketPaymentMethodLabel,
  getTicketStatusLabel,
  groupTicketsByMonth,
} from './ticket-grouping';

function makeExpense(overrides: Partial<Expense>): Expense {
  return {
    id: 'exp-1',
    user_id: 'user-1',
    merchant: 'YPF S.A.',
    concept: 'Combustible',
    purchase_date: '2026-11-15',
    receipt_number: null,
    total_amount: 10000,
    currency: 'ARS',
    payment_method: 'credit_card',
    receipt_storage_path: 'user-1/2026/11/exp-1.jpg',
    status: 'pending',
    metadata: {},
    created_at: '2026-11-15T12:00:00Z',
    ...overrides,
  };
}

describe('ticket-grouping', () => {
  it('computes exact last calendar day including leap and non-leap Februaries', () => {
    expect(getLastDayOfMonth(2024, 2)).toBe(29);
    expect(getLastDayOfMonth(2025, 2)).toBe(28);
    expect(getLastDayOfMonth(2026, 11)).toBe(30);
    expect(getLastDayOfMonth(2026, 12)).toBe(31);
  });

  it('builds Spanish capitalized month metadata and full calendar range', () => {
    expect(getMonthCalendarMetadata('2024-02')).toEqual({
      yearMonth: '2024-02',
      title: 'Febrero 2024',
      fromDate: '2024-02-01',
      toDate: '2024-02-29',
      dateRangeLabel: '01/02/2024 - 29/02/2024',
    });

    expect(getMonthCalendarMetadata('2026-11')).toEqual({
      yearMonth: '2026-11',
      title: 'Noviembre 2026',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      dateRangeLabel: '01/11/2026 - 30/11/2026',
    });

    expect(getMonthCalendarMetadata('invalid-month')).toBeNull();
    expect(getMonthCalendarMetadata('2026-13')).toBeNull();
  });

  it('filters out expenses without receipt images, counts accurately, and sorts newest month first', () => {
    const expenses: Expense[] = [
      makeExpense({
        id: 'exp-oct-1',
        purchase_date: '2026-10-05',
        receipt_storage_path: 'user-1/2026/10/exp-oct-1.jpg',
      }),
      makeExpense({
        id: 'exp-no-photo',
        purchase_date: '2026-12-01',
        receipt_storage_path: null,
      }),
      makeExpense({
        id: 'exp-blank-photo',
        purchase_date: '2026-12-02',
        receipt_storage_path: '   ',
      }),
      makeExpense({
        id: 'exp-nov-1',
        purchase_date: '2026-11-01',
        receipt_storage_path: 'user-1/2026/11/exp-nov-1.jpg',
      }),
      makeExpense({
        id: 'exp-nov-2',
        purchase_date: '2026-11-30',
        receipt_storage_path: 'user-1/2026/11/exp-nov-2.jpg',
      }),
      makeExpense({
        id: 'exp-feb-leap',
        purchase_date: '2024-02-29',
        receipt_storage_path: 'user-1/2024/02/exp-feb-leap.jpg',
      }),
    ];

    const groups = groupTicketsByMonth(expenses);

    expect(groups.map((g) => g.yearMonth)).toEqual(['2026-11', '2026-10', '2024-02']);
    expect(groups[0]).toEqual({
      yearMonth: '2026-11',
      title: 'Noviembre 2026',
      dateRangeLabel: '01/11/2026 - 30/11/2026',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      ticketCount: 2,
      countLabel: '2 tickets',
    });
    expect(groups[1]?.countLabel).toBe('1 ticket');
    expect(groups[2]?.dateRangeLabel).toBe('01/02/2024 - 29/02/2024');
  });

  it('formats dates, ticket counts, payment method labels, and ARS amounts', () => {
    expect(formatTicketCountLabel(1)).toBe('1 ticket');
    expect(formatTicketCountLabel(12)).toBe('12 tickets');
    expect(formatTicketDisplayDate('2026-11-09')).toBe('09/11/2026');
    expect(formatTicketArsCurrency(125430.5)).toBe('$ 125.430,50');
    expect(getTicketPaymentMethodLabel('credit_card')).toBe('Tarjeta');
    expect(getTicketPaymentMethodLabel('cash')).toBe('Efectivo');
    expect(getTicketStatusLabel('matched')).toBe('Conciliado');
    expect(getTicketStatusLabel('pending')).toBe('Pendiente');
    expect(getTicketStatusLabel('review_required')).toBe('Revisar');
    expect(getTicketStatusLabel('unmatched')).toBe('Sin conciliar');
  });
});
