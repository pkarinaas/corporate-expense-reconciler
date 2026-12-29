import { TestBed } from '@angular/core/testing';
import { Expense } from '../models/expense.model';
import { ExpenseService } from './expense.service';
import { ReconciliationService } from './reconciliation.service';
import { SupabaseService } from './supabase.service';

describe('ReconciliationService', () => {
  const sampleExpense: Expense = {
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
  };

  function createServiceWithMocks(overrides?: {
    expensesSelectResult?: { data: unknown; error: unknown };
    lineUpdateResult?: { data: unknown; error: unknown };
    expenseUpdateResult?: { data: unknown; error: unknown };
    expenseCreateResult?: Promise<Expense>;
  }) {
    const orderSecondSpy = vi.fn().mockResolvedValue(
      overrides?.expensesSelectResult ?? { data: [sampleExpense], error: null },
    );
    const orderFirstSpy = vi.fn().mockReturnValue({ order: orderSecondSpy });
    const lteSpy = vi.fn().mockReturnValue({ order: orderFirstSpy });
    const gteSpy = vi.fn().mockReturnValue({ lte: lteSpy });
    const eqSelectSpy = vi.fn().mockReturnValue({ gte: gteSpy });
    const inSelectSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const selectExpensesSpy = vi.fn().mockReturnValue({ eq: eqSelectSpy, in: inSelectSpy });

    const singleLineUpdateSpy = vi
      .fn()
      .mockResolvedValue(overrides?.lineUpdateResult ?? { data: { id: 'line-1' }, error: null });
    const selectLineUpdateSpy = vi.fn().mockReturnValue({ single: singleLineUpdateSpy });
    const eqStatementLineUpdateSpy = vi.fn().mockReturnValue({ select: selectLineUpdateSpy });
    const eqLineUpdateSpy = vi.fn().mockReturnValue({
      select: selectLineUpdateSpy,
      eq: eqStatementLineUpdateSpy,
    });
    const lineUpdateSpy = vi.fn().mockReturnValue({ eq: eqLineUpdateSpy });

    const singleExpenseUpdateSpy = vi
      .fn()
      .mockResolvedValue(overrides?.expenseUpdateResult ?? { data: { id: 'exp-1' }, error: null });
    const selectExpenseUpdateSpy = vi.fn().mockReturnValue({ single: singleExpenseUpdateSpy });
    const eqExpenseUpdateSpy = vi.fn().mockReturnValue({ select: selectExpenseUpdateSpy });
    const expenseUpdateSpy = vi.fn().mockReturnValue({ eq: eqExpenseUpdateSpy });

    const deleteExpenseEqSpy = vi.fn().mockResolvedValue({ error: null });
    const deleteExpenseSpy = vi.fn().mockReturnValue({ eq: deleteExpenseEqSpy });

    const fromSpy = vi.fn((table: string) => {
      if (table === 'statement_lines') {
        return { update: lineUpdateSpy };
      }
      if (table === 'expenses') {
        return {
          select: selectExpensesSpy,
          update: expenseUpdateSpy,
          delete: deleteExpenseSpy,
        };
      }
      return {
        update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
      };
    });

    const createExpenseSpy = vi.fn(
      () => overrides?.expenseCreateResult ?? Promise.resolve(sampleExpense),
    );

    const supabaseMock = {
      isConfigured: true,
      client: {
        from: fromSpy,
      },
    };

    const expenseServiceMock: Pick<ExpenseService, 'createExpense'> = {
      createExpense: createExpenseSpy,
    };

    TestBed.configureTestingModule({
      providers: [
        ReconciliationService,
        { provide: SupabaseService, useValue: supabaseMock },
        { provide: ExpenseService, useValue: expenseServiceMock },
      ],
    });

    return {
      service: TestBed.inject(ReconciliationService),
      spies: {
        eqSelectSpy,
        gteSpy,
        lteSpy,
        lineUpdateSpy,
        eqLineUpdateSpy,
        eqStatementLineUpdateSpy,
        expenseUpdateSpy,
        eqExpenseUpdateSpy,
        createExpenseSpy,
        deleteExpenseEqSpy,
      },
    };
  }

  it('queries candidate credit_card expenses in the inclusive date window', async () => {
    const { service, spies } = createServiceWithMocks({
      expensesSelectResult: {
        data: [{ ...sampleExpense, total_amount: '45200.00' as unknown as number }],
        error: null,
      },
    });

    const result = await service.getCandidateCreditCardExpenses('2026-08-10', '2026-09-05');

    expect(spies.eqSelectSpy).toHaveBeenCalledWith('payment_method', 'credit_card');
    expect(spies.gteSpy).toHaveBeenCalledWith('purchase_date', '2026-08-10');
    expect(spies.lteSpy).toHaveBeenCalledWith('purchase_date', '2026-09-05');
    expect(result[0]?.total_amount).toBe(45200);
  });

  it('links statement line and expense, and rolls back line if updating expense fails', async () => {
    const ok = createServiceWithMocks();
    await ok.service.linkLineToExpense('line-1', 'exp-1');
    expect(ok.spies.lineUpdateSpy).toHaveBeenCalledWith({
      matched_expense_id: 'exp-1',
      match_confidence: 'matched',
    });
    expect(ok.spies.expenseUpdateSpy).toHaveBeenCalledWith({ status: 'matched' });

    TestBed.resetTestingModule();

    const failing = createServiceWithMocks({
      expenseUpdateResult: { data: null, error: { message: 'update failed' } },
    });
    await expect(failing.service.linkLineToExpense('line-1', 'exp-1')).rejects.toThrow(
      'No se pudo vincular el consumo con el gasto. Intentá nuevamente.',
    );
    expect(failing.spies.lineUpdateSpy).toHaveBeenNthCalledWith(2, {
      matched_expense_id: null,
      match_confidence: 'unmatched',
    });
  });

  it('unlinks statement line and resets expense status, rolling back if expense update fails', async () => {
    const ok = createServiceWithMocks();
    await ok.service.unlinkLineFromExpense('line-1', 'exp-1');
    expect(ok.spies.lineUpdateSpy).toHaveBeenCalledWith({
      matched_expense_id: null,
      match_confidence: 'unmatched',
    });
    expect(ok.spies.expenseUpdateSpy).toHaveBeenCalledWith({ status: 'pending' });

    TestBed.resetTestingModule();

    const failing = createServiceWithMocks({
      expenseUpdateResult: { data: null, error: { message: 'update failed' } },
    });
    await expect(failing.service.unlinkLineFromExpense('line-1', 'exp-1')).rejects.toThrow(
      'No se pudo desvincular el consumo del gasto. Intentá nuevamente.',
    );
    expect(failing.spies.lineUpdateSpy).toHaveBeenNthCalledWith(2, {
      matched_expense_id: 'exp-1',
      match_confidence: 'matched',
    });
  });

  it('creates an expense from a statement line and cleans up if linking fails', async () => {
    const failing = createServiceWithMocks({
      lineUpdateResult: { data: null, error: { message: 'link error' } },
    });

    await expect(
      failing.service.createExpenseFromStatementLine('line-1', {
        merchant: 'Shell',
        concept: 'Combustible',
        purchase_date: '2026-08-20',
        receipt_number: null,
        total_amount: 45200,
        currency: 'ARS',
        payment_method: 'credit_card',
      }),
    ).rejects.toThrow('No se pudo vincular el gasto recién creado. Intentá nuevamente.');

    expect(failing.spies.createExpenseSpy).toHaveBeenCalledTimes(1);
    expect(failing.spies.deleteExpenseEqSpy).toHaveBeenCalledWith('id', 'exp-1');
  });

  it('bulk unlinks statement lines scoped by statement_id and reports partial failures', async () => {
    const { service, spies } = createServiceWithMocks();

    const result = await service.unlinkStatementLines('stmt-1', [
      { statementLineId: 'line-1', expenseId: 'exp-1' },
      { statementLineId: 'line-2', expenseId: 'exp-2' },
      { statementLineId: 'line-1', expenseId: 'exp-1' },
    ]);

    expect(spies.eqLineUpdateSpy).toHaveBeenCalledTimes(2);
    expect(spies.eqStatementLineUpdateSpy).toHaveBeenNthCalledWith(1, 'statement_id', 'stmt-1');
    expect(spies.eqStatementLineUpdateSpy).toHaveBeenNthCalledWith(2, 'statement_id', 'stmt-1');
    expect(result.unlinkedPairs).toEqual([
      { statementLineId: 'line-1', expenseId: 'exp-1' },
      { statementLineId: 'line-2', expenseId: 'exp-2' },
    ]);
    expect(result.failedPairs).toEqual([]);

    TestBed.resetTestingModule();

    const failing = createServiceWithMocks({
      expenseUpdateResult: { data: null, error: { message: 'expense update failed' } },
    });
    const partial = await failing.service.unlinkStatementLines('stmt-1', [
      { statementLineId: 'line-1', expenseId: 'exp-1' },
    ]);

    expect(partial.unlinkedPairs).toEqual([]);
    expect(partial.failedPairs).toEqual([{ statementLineId: 'line-1', expenseId: 'exp-1' }]);
  });
});
