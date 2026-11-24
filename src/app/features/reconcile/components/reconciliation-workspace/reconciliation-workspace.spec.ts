import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CreateExpenseInput, Expense } from '../../../../core/models/expense.model';
import { CreditCardStatement, StatementStatus } from '../../../../core/models/statement.model';
import {
  MatchLinkPair,
  ReconciliationService,
} from '../../../../core/services/reconciliation.service';
import { ReconciliationWorkspace } from './reconciliation-workspace';

describe('ReconciliationWorkspace', () => {
  let fixture: ComponentFixture<ReconciliationWorkspace>;

  let getCandidatesSpy: ReturnType<
    typeof vi.fn<(fromDate: string, toDate: string) => Promise<Expense[]>>
  >;
  let getByIdsSpy: ReturnType<typeof vi.fn<(ids: readonly string[]) => Promise<Expense[]>>>;
  let linkSpy: ReturnType<
    typeof vi.fn<(statementLineId: string, expenseId: string) => Promise<void>>
  >;
  let unlinkSpy: ReturnType<
    typeof vi.fn<(statementLineId: string, expenseId: string) => Promise<void>>
  >;
  let applyMatchesSpy: ReturnType<typeof vi.fn<(pairs: readonly MatchLinkPair[]) => Promise<void>>>;
  let createFromLineSpy: ReturnType<
    typeof vi.fn<(statementLineId: string, input: CreateExpenseInput) => Promise<Expense>>
  >;
  let updateStatusSpy: ReturnType<
    typeof vi.fn<(statementId: string, status: StatementStatus) => Promise<void>>
  >;

  const sampleStatement: CreditCardStatement = {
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
    lines: [
      {
        id: 'line-shell',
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
        created_at: '2026-08-31T10:00:00Z',
      },
      {
        id: 'line-cabify',
        user_id: 'user-1',
        statement_id: 'stmt-1',
        transaction_date: '2026-08-22',
        coupon_number: null,
        merchant_raw: 'CABIFY',
        amount: 5500,
        matched_expense_id: null,
        match_confidence: 'unmatched',
        line_order: 1,
        metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
        created_at: '2026-08-31T10:00:00Z',
      },
      {
        id: 'line-fee',
        user_id: 'user-1',
        statement_id: 'stmt-1',
        transaction_date: '2026-08-31',
        coupon_number: null,
        merchant_raw: 'IMPUESTO DE SELLOS',
        amount: 1200,
        matched_expense_id: null,
        match_confidence: 'unmatched',
        line_order: 2,
        metadata: { currency: 'ARS', installment: null, is_fee_or_tax: true },
        created_at: '2026-08-31T10:00:00Z',
      },
    ],
  };

  const sampleCandidates: Expense[] = [
    {
      id: 'exp-shell',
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
    },
    {
      id: 'exp-pending',
      user_id: 'user-1',
      merchant: 'Libreria Sur',
      concept: 'Insumos',
      purchase_date: '2026-08-18',
      receipt_number: null,
      total_amount: 8900,
      currency: 'ARS',
      payment_method: 'credit_card',
      receipt_storage_path: null,
      status: 'pending',
      metadata: {},
      created_at: '2026-08-18T12:00:00Z',
    },
  ];

  async function setupComponent(statement: CreditCardStatement = sampleStatement) {
    getCandidatesSpy = vi
      .fn<(fromDate: string, toDate: string) => Promise<Expense[]>>()
      .mockResolvedValue(sampleCandidates);
    getByIdsSpy = vi.fn<(ids: readonly string[]) => Promise<Expense[]>>().mockResolvedValue([]);
    linkSpy = vi.fn<(statementLineId: string, expenseId: string) => Promise<void>>().mockResolvedValue(undefined);
    unlinkSpy = vi.fn<(statementLineId: string, expenseId: string) => Promise<void>>().mockResolvedValue(undefined);
    applyMatchesSpy = vi.fn<(pairs: readonly MatchLinkPair[]) => Promise<void>>().mockResolvedValue(undefined);
    createFromLineSpy = vi
      .fn<(statementLineId: string, input: CreateExpenseInput) => Promise<Expense>>()
      .mockImplementation((_lineId, input) =>
        Promise.resolve({
          id: 'exp-created',
          user_id: 'user-1',
          merchant: input.merchant,
          concept: input.concept,
          purchase_date: input.purchase_date,
          receipt_number: input.receipt_number,
          total_amount: input.total_amount,
          currency: input.currency ?? 'ARS',
          payment_method: 'credit_card',
          receipt_storage_path: null,
          status: 'matched',
          metadata: {},
          created_at: '2026-08-22T12:00:00Z',
        }),
      );
    updateStatusSpy = vi
      .fn<(statementId: string, status: StatementStatus) => Promise<void>>()
      .mockResolvedValue(undefined);

    const mockService: Pick<
      ReconciliationService,
      | 'getCandidateCreditCardExpenses'
      | 'getExpensesByIds'
      | 'linkLineToExpense'
      | 'unlinkLineFromExpense'
      | 'applyMatches'
      | 'createExpenseFromStatementLine'
      | 'updateStatementStatus'
    > = {
      getCandidateCreditCardExpenses: getCandidatesSpy,
      getExpensesByIds: getByIdsSpy,
      linkLineToExpense: linkSpy,
      unlinkLineFromExpense: unlinkSpy,
      applyMatches: applyMatchesSpy,
      createExpenseFromStatementLine: createFromLineSpy,
      updateStatementStatus: updateStatusSpy,
    };

    await TestBed.configureTestingModule({
      imports: [ReconciliationWorkspace],
      providers: [{ provide: ReconciliationService, useValue: mockService }],
    }).compileComponents();

    fixture = TestBed.createComponent(ReconciliationWorkspace);
    fixture.componentRef.setInput('statement', statement);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function clickButtonContaining(text: string): void {
    const element = fixture.nativeElement as HTMLElement;
    const button = Array.from(element.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes(text),
    );
    if (!button) {
      throw new Error(`Button containing "${text}" not found.`);
    }
    button.click();
  }

  it('displays computed progress metrics, suggestions card, and conditional fees tab', async () => {
    await setupComponent();
    const element = fixture.nativeElement as HTMLElement;

    expect(getCandidatesSpy).toHaveBeenCalledWith('2026-07-25', '2026-09-07');
    expect(element.textContent).toContain('0/2 conciliados (0%)');
    expect(element.textContent).toContain('1 coincidencia detectada');
    expect(element.textContent).toContain('MERPAGO*SHELLBOX');
    expect(element.textContent).toContain('Cargos e impuestos (1)');

    clickButtonContaining('Cargos e impuestos (1)');
    fixture.detectChanges();
    expect(element.textContent).toContain('IMPUESTO DE SELLOS');
  });

  it('confirms high-confidence suggestions, allows unlinking in Conciliados tab, and creates missing expense', async () => {
    await setupComponent();
    const element = fixture.nativeElement as HTMLElement;

    // Confirm high-confidence suggestion
    clickButtonContaining('Confirmar todas (alta confianza)');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(applyMatchesSpy).toHaveBeenCalledWith([
      { statementLineId: 'line-shell', expenseId: 'exp-shell' },
    ]);
    expect(element.textContent).toContain('1/2 conciliados (50%)');
    expect(element.textContent).toContain('Conciliados (1)');

    // Create missing expense for CABIFY in Sin comprobante tab
    clickButtonContaining('Cargar gasto');
    fixture.detectChanges();

    const conceptInput = element.querySelector('#create-line-concept') as HTMLInputElement;
    conceptInput.value = 'Traslado';
    conceptInput.dispatchEvent(new Event('input'));
    (element.querySelector('.expense-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createFromLineSpy).toHaveBeenCalledWith(
      'line-cabify',
      expect.objectContaining({
        merchant: 'CABIFY',
        concept: 'Traslado',
        purchase_date: '2026-08-22',
        total_amount: 5500,
      }),
    );
    expect(element.textContent).toContain('2/2 conciliados (100%)');

    // Switch to Conciliados tab and unlink one pair
    clickButtonContaining('Conciliados (2)');
    fixture.detectChanges();
    clickButtonContaining('Desvincular');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(unlinkSpy).toHaveBeenCalledWith('line-shell', 'exp-shell');
    expect(element.textContent).toContain('1/2 conciliados (50%)');
  });

  it('supports manual linking from Sin comprobante tab via modal', async () => {
    await setupComponent();
    const element = fixture.nativeElement as HTMLElement;

    const linkButtons = Array.from(element.querySelectorAll('.item-actions button')).filter(
      (btn) => btn.textContent?.trim() === 'Vincular',
    ) as HTMLButtonElement[];
    linkButtons[1].click(); // line-cabify
    fixture.detectChanges();

    expect(element.textContent).toContain('Vincular consumo del resumen');
    clickButtonContaining('Vincular');
    const modalLinkBtn = Array.from(element.querySelectorAll('.candidates-list button')).find(
      (btn) => btn.textContent?.trim() === 'Vincular',
    ) as HTMLButtonElement;
    modalLinkBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(linkSpy).toHaveBeenCalledTimes(1);
    expect(element.textContent).toContain('1/2 conciliados (50%)');
  });
});
