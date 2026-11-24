import { Expense } from '../models/expense.model';
import { CreditCardStatement, StatementLine } from '../models/statement.model';
import {
  calculateReconciliationDateWindow,
  computeMerchantSimilarity,
  findStatementMatches,
  normalizeMerchantText,
} from './reconciliation-matcher';

function makeLine(overrides: Partial<StatementLine> = {}): StatementLine {
  return {
    id: 'line-1',
    user_id: 'user-1',
    statement_id: 'stmt-1',
    transaction_date: '2026-08-20',
    coupon_number: null,
    merchant_raw: 'MERPAGO*SHELLBOX',
    amount: 45200,
    matched_expense_id: null,
    match_confidence: 'unmatched',
    line_order: 0,
    metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
    created_at: '2026-08-25T10:00:00Z',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'exp-1',
    user_id: 'user-1',
    merchant: 'Shell',
    concept: 'Combustible',
    purchase_date: '2026-08-20',
    receipt_number: null,
    total_amount: 45200,
    currency: 'ARS',
    payment_method: 'credit_card',
    receipt_storage_path: null,
    status: 'pending',
    metadata: {},
    created_at: '2026-08-20T12:00:00Z',
    ...overrides,
  };
}

describe('reconciliation-matcher', () => {
  it('normalizes accented merchants and scores aggregator/abbreviated statement names accurately', () => {
    expect(normalizeMerchantText("  McDonald's   Lomas Café  ")).toBe('MCDONALD S LOMAS CAFE');
    expect(computeMerchantSimilarity('MERPAGO*SHELLBOX', 'Shell')).toBe(0.85);
    expect(computeMerchantSimilarity('MC DONALDS L2C', "McDonald's")).toBe(0.85);
    expect(computeMerchantSimilarity('FARMACITY SA', 'Farmacity')).toBe(0.85);
  });

  it('matches exact amount and date with high confidence and tolerates 0.01 diff and <=5 day gap', () => {
    const exactMatch = findStatementMatches([makeLine()], [makeExpense()]);
    expect(exactMatch).toHaveLength(1);
    expect(exactMatch[0]).toMatchObject({
      statementLineId: 'line-1',
      expenseId: 'exp-1',
      confidence: 'high',
      reasonCode: 'exact_amount_and_date',
    });

    const tolerantMatch = findStatementMatches(
      [makeLine({ transaction_date: '2026-08-25', amount: 1500.01, merchant_raw: 'OTRO COMERCIO' })],
      [makeExpense({ purchase_date: '2026-08-20', total_amount: 1500, merchant: 'Libreria Norte' })],
    );
    expect(tolerantMatch).toHaveLength(1);
    expect(tolerantMatch[0]).toMatchObject({
      confidence: 'medium',
      amountDiff: 0.01,
      dateDiffDays: 5,
      reasonCode: 'close_amount_and_date',
    });

    const outOfWindow = findStatementMatches(
      [makeLine({ transaction_date: '2026-08-26' })],
      [makeExpense({ purchase_date: '2026-08-20' })],
    );
    expect(outOfWindow).toEqual([]);

    const outOfAmount = findStatementMatches(
      [makeLine({ amount: 45200.02 })],
      [makeExpense({ total_amount: 45200 })],
    );
    expect(outOfAmount).toEqual([]);
  });

  it('resolves duplicate amounts 1-to-1 by picking the closest date/merchant pair without reusing expenses or lines', () => {
    const lines = [
      makeLine({ id: 'l-aug-20', transaction_date: '2026-08-20', amount: 10000, merchant_raw: 'YPF' }),
      makeLine({ id: 'l-aug-25', transaction_date: '2026-08-25', amount: 10000, merchant_raw: 'YPF' }),
    ];
    const expenses = [
      makeExpense({ id: 'e-aug-25', purchase_date: '2026-08-25', total_amount: 10000, merchant: 'YPF' }),
      makeExpense({ id: 'e-aug-21', purchase_date: '2026-08-21', total_amount: 10000, merchant: 'YPF' }),
    ];

    const matches = findStatementMatches(lines, expenses);
    expect(matches).toHaveLength(2);
    expect(matches.find((m) => m.statementLineId === 'l-aug-25')?.expenseId).toBe('e-aug-25');
    expect(matches.find((m) => m.statementLineId === 'l-aug-20')?.expenseId).toBe('e-aug-21');

    // Only one expense for two lines -> assigns at most 1 line
    const singleExpenseMatch = findStatementMatches(lines, [expenses[0]]);
    expect(singleExpenseMatch).toHaveLength(1);
    expect(singleExpenseMatch[0]?.statementLineId).toBe('l-aug-25');
  });

  it('excludes fees/taxes, already matched lines, cash expenses, and matched expenses', () => {
    const lines = [
      makeLine({ id: 'fee-line', metadata: { currency: 'ARS', is_fee_or_tax: true } }),
      makeLine({ id: 'linked-line', matched_expense_id: 'exp-existing' }),
      makeLine({ id: 'free-line', merchant_raw: 'CABIFY' }),
    ];
    const expenses = [
      makeExpense({ id: 'cash-exp', merchant: 'CABIFY', payment_method: 'cash' }),
      makeExpense({ id: 'matched-exp', merchant: 'CABIFY', status: 'matched' }),
      makeExpense({ id: 'already-used', id_hint: undefined } as Partial<Expense>),
    ];

    // No match against cash or matched expenses
    expect(findStatementMatches(lines, expenses.slice(0, 2))).toEqual([]);

    // Currency mismatch prevents cross-currency false matches
    expect(
      findStatementMatches(
        [makeLine({ id: 'usd-line', metadata: { currency: 'USD', is_fee_or_tax: false } })],
        [makeExpense({ currency: 'ARS' })],
      ),
    ).toEqual([]);
  });

  it('calculates ±7 day window from explicit period or ±10 day window from lines when period is missing', () => {
    const statementWithPeriod: CreditCardStatement = {
      id: 'stmt-1',
      user_id: 'user-1',
      billing_period: '2026-08',
      uploaded_at: '2026-08-31T10:00:00Z',
      status: 'pending',
      metadata: {
        statement_period_start: '2026-08-01',
        statement_period_end: '2026-08-31',
        closing_date: '2026-08-31',
        card_brand: 'Visa',
      },
      created_at: '2026-08-31T10:00:00Z',
      lines: [],
    };
    expect(calculateReconciliationDateWindow(statementWithPeriod)).toEqual({
      fromDate: '2026-07-25',
      toDate: '2026-09-07',
    });

    const statementFromLines: CreditCardStatement = {
      ...statementWithPeriod,
      metadata: { card_brand: 'Visa' },
      lines: [
        makeLine({ transaction_date: '2026-08-20' }),
        makeLine({ id: 'line-2', transaction_date: '2026-08-27' }),
      ],
    };
    expect(calculateReconciliationDateWindow(statementFromLines)).toEqual({
      fromDate: '2026-08-10',
      toDate: '2026-09-06',
    });
  });
});
