import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Expense, UpdateExpenseInput } from '../../core/models/expense.model';
import { PettyCashAdjustment } from '../../core/models/petty-cash.model';
import { ExpenseService } from '../../core/services/expense.service';
import { PettyCashService } from '../../core/services/petty-cash.service';
import { ExpensesPage } from './expenses-page';
import { getCurrentMonthDateRange } from './utils/expense-formatters';

describe('ExpensesPage', () => {
  let fixture: ComponentFixture<ExpensesPage>;

  let getExpensesByDateRangeSpy: ReturnType<
    typeof vi.fn<(fromDate: string, toDate: string) => Promise<Expense[]>>
  >;
  let updateExpenseSpy: ReturnType<
    typeof vi.fn<(id: string, input: UpdateExpenseInput) => Promise<Expense>>
  >;
  let deleteExpenseSpy: ReturnType<typeof vi.fn<(expense: Expense) => Promise<void>>>;
  let getReceiptSignedUrlSpy: ReturnType<
    typeof vi.fn<(storagePath: string, expiresInSeconds?: number) => Promise<string>>
  >;

  const sampleExpenses: Expense[] = [
    {
      id: 'exp-card',
      user_id: 'user-1',
      merchant: 'YPF S.A.',
      concept: 'Combustible',
      purchase_date: '2026-11-20',
      receipt_number: '0004-00012345',
      total_amount: 100000,
      currency: 'ARS',
      payment_method: 'credit_card',
      receipt_storage_path: 'user-1/2026/11/exp-card.jpg',
      status: 'pending',
      metadata: {},
      created_at: '2026-11-20T15:00:00Z',
    },
    {
      id: 'exp-cash',
      user_id: 'user-1',
      merchant: 'Café Martínez',
      concept: 'Desayuno',
      purchase_date: '2026-11-18',
      receipt_number: null,
      total_amount: 25430.5,
      currency: 'ARS',
      payment_method: 'cash',
      receipt_storage_path: null,
      status: 'matched',
      metadata: {},
      created_at: '2026-11-18T10:00:00Z',
    },
  ];

  beforeEach(async () => {
    getExpensesByDateRangeSpy = vi
      .fn<(fromDate: string, toDate: string) => Promise<Expense[]>>()
      .mockResolvedValue(sampleExpenses);
    updateExpenseSpy = vi.fn<(id: string, input: UpdateExpenseInput) => Promise<Expense>>();
    deleteExpenseSpy = vi
      .fn<(expense: Expense) => Promise<void>>()
      .mockResolvedValue(undefined);
    getReceiptSignedUrlSpy = vi
      .fn<(storagePath: string, expiresInSeconds?: number) => Promise<string>>()
      .mockResolvedValue('https://example.supabase.co/signed-receipt.jpg');

    const expenseServiceMock: Pick<
      ExpenseService,
      'getExpensesByDateRange' | 'updateExpense' | 'deleteExpense' | 'getReceiptSignedUrl'
    > = {
      getExpensesByDateRange: getExpensesByDateRangeSpy,
      updateExpense: updateExpenseSpy,
      deleteExpense: deleteExpenseSpy,
      getReceiptSignedUrl: getReceiptSignedUrlSpy,
    };

    const pettyCashServiceMock: Pick<PettyCashService, 'getAdjustmentsByDateRange'> = {
      getAdjustmentsByDateRange: vi
        .fn<(fromDate: string, toDate: string) => Promise<PettyCashAdjustment[]>>()
        .mockResolvedValue([]),
    };

    await TestBed.configureTestingModule({
      imports: [ExpensesPage],
      providers: [
        provideRouter([]),
        { provide: ExpenseService, useValue: expenseServiceMock },
        { provide: PettyCashService, useValue: pettyCashServiceMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ExpensesPage);
    await fixture.whenStable();
  });

  it('loads current month full date range by default and computes summary totals', () => {
    const element = fixture.nativeElement as HTMLElement;
    const expectedRange = getCurrentMonthDateRange();

    expect(getExpensesByDateRangeSpy).toHaveBeenCalledTimes(1);
    expect(getExpensesByDateRangeSpy).toHaveBeenCalledWith(
      expectedRange.fromDate,
      expectedRange.toDate,
    );
    expect(element.textContent).toContain('$ 125.430,50');
    expect(element.textContent).toContain('$ 100.000,00');
    expect(element.textContent).toContain('$ 25.430,50');
    expect(element.textContent).toContain('2 comprobantes');

    const previewButtons = Array.from(element.querySelectorAll('.action-btn')).filter((btn) =>
      btn.textContent?.includes('Ver ticket'),
    );
    expect(previewButtons.length).toBe(1);
  });

  it('shows Ver PDF label for expenses whose receipt_storage_path ends with .pdf', async () => {
    getExpensesByDateRangeSpy.mockResolvedValueOnce([
      {
        ...sampleExpenses[0],
        id: 'exp-pdf',
        merchant: 'Edesur S.A.',
        receipt_storage_path: 'user-1/2026/11/exp-pdf.pdf',
      },
      sampleExpenses[0],
    ]);

    fixture.destroy();
    fixture = TestBed.createComponent(ExpensesPage);
    await fixture.whenStable();

    const element = fixture.nativeElement as HTMLElement;
    const actionLabels = Array.from(element.querySelectorAll('.action-btn-ticket')).map((btn) =>
      btn.textContent?.trim(),
    );

    expect(actionLabels).toEqual(['Ver PDF', 'Ver ticket']);
  });

  it('queries a custom cross-month date range when Desde and Hasta change', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const fromInput = element.querySelector('#expenses-from-date') as HTMLInputElement;
    const toInput = element.querySelector('#expenses-to-date') as HTMLInputElement;

    fromInput.value = '2026-10-25';
    fromInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    toInput.value = '2026-11-24';
    toInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(getExpensesByDateRangeSpy).toHaveBeenLastCalledWith('2026-10-25', '2026-11-24');
    expect(element.querySelector('.date-range-error')).toBeNull();
  });

  it('skips querying and shows inline validation error when fromDate is after toDate', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const fromInput = element.querySelector('#expenses-from-date') as HTMLInputElement;
    const toInput = element.querySelector('#expenses-to-date') as HTMLInputElement;

    toInput.value = '2026-11-05';
    toInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    const callsBeforeInvalid = getExpensesByDateRangeSpy.mock.calls.length;

    fromInput.value = '2026-11-20';
    fromInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(getExpensesByDateRangeSpy).toHaveBeenCalledTimes(callsBeforeInvalid);
    expect(element.querySelector('.date-range-error')?.textContent).toContain(
      "La fecha 'Desde' no puede ser posterior a 'Hasta'.",
    );
  });

  it('filters expenses by payment method and search text and recalculates totals', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const chips = element.querySelectorAll('.filter-chips .chip-btn');

    (chips[2] as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(element.querySelectorAll('.expense-card').length).toBe(1);
    expect(element.textContent).toContain('Café Martínez');
    expect(element.textContent).toContain('1 comprobante');
    expect(element.querySelector('.summary-amount-primary')?.textContent).toContain('$ 25.430,50');

    (chips[0] as HTMLButtonElement).click();
    await fixture.whenStable();

    const searchInput = element.querySelector('#expenses-search-filter') as HTMLInputElement;
    searchInput.value = '00012345';
    searchInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(element.querySelectorAll('.expense-card').length).toBe(1);
    expect(element.textContent).toContain('YPF S.A.');
    expect(element.querySelector('.summary-amount-primary')?.textContent).toContain('$ 100.000,00');
  });

  it('opens signed URL receipt viewer modal on Ver ticket, caches URL, and retries on failure', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const viewTicketBtn = Array.from(element.querySelectorAll('.action-btn-ticket')).find((btn) =>
      btn.textContent?.includes('Ver ticket'),
    ) as HTMLButtonElement;

    expect(viewTicketBtn).toBeTruthy();

    getReceiptSignedUrlSpy.mockRejectedValueOnce(new Error('Storage temporalmente no disponible.'));

    viewTicketBtn.click();
    await fixture.whenStable();

    expect(getReceiptSignedUrlSpy).toHaveBeenCalledTimes(1);
    expect(getReceiptSignedUrlSpy).toHaveBeenCalledWith('user-1/2026/11/exp-card.jpg');
    expect(element.querySelector('.modal-title')?.textContent?.trim()).toBe('YPF S.A.');
    expect(element.querySelector('.header-details')?.textContent).toContain(
      '20/11/2026 · Combustible · Tarjeta',
    );
    expect(element.querySelector('.header-amount')?.textContent?.trim()).toBe('$ 100.000,00');
    expect(element.querySelector('.error-text')?.textContent?.trim()).toBe(
      'Storage temporalmente no disponible.',
    );

    const retryBtn = element.querySelector('.error-state .btn-primary') as HTMLButtonElement;
    retryBtn.click();
    await fixture.whenStable();

    expect(getReceiptSignedUrlSpy).toHaveBeenCalledTimes(2);
    const modalImage = element.querySelector('.receipt-image') as HTMLImageElement;
    expect(modalImage).toBeTruthy();
    expect(modalImage.src).toContain('signed-receipt.jpg');

    const closeBtn = element.querySelector('.close-btn') as HTMLButtonElement;
    closeBtn.click();
    await fixture.whenStable();

    expect(element.querySelector('app-receipt-viewer-modal')).toBeNull();

    viewTicketBtn.click();
    await fixture.whenStable();

    expect(getReceiptSignedUrlSpy).toHaveBeenCalledTimes(2);
    expect((element.querySelector('.receipt-image') as HTMLImageElement).src).toContain(
      'signed-receipt.jpg',
    );
  });

  it('opens delete confirmation modal, deletes expense, and updates local list', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const deleteButtons = element.querySelectorAll('.action-btn-danger');
    (deleteButtons[0] as HTMLButtonElement).click();
    await fixture.whenStable();

    const modalDescription = element.querySelector('.delete-description');
    expect(modalDescription?.textContent).toContain('YPF S.A.');
    expect(modalDescription?.textContent).toContain('$ 100.000,00');

    const confirmBtn = element.querySelector('.btn-danger') as HTMLButtonElement;
    confirmBtn.click();
    await fixture.whenStable();

    expect(deleteExpenseSpy).toHaveBeenCalledWith(sampleExpenses[0]);
    expect(element.querySelectorAll('.expense-card').length).toBe(1);
    expect(element.textContent).not.toContain('YPF S.A.');
    expect(element.textContent).toContain('Gasto eliminado correctamente.');
  });

  it('updates local list when edited expense stays in range and removes it if moved outside', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const activeFromDate = (element.querySelector('#expenses-from-date') as HTMLInputElement).value;
    const updatedInRangeDate = `${activeFromDate.slice(0, 8)}21`;

    updateExpenseSpy.mockResolvedValueOnce({
      ...sampleExpenses[0],
      merchant: 'Axion Energy',
      purchase_date: updatedInRangeDate,
      total_amount: 110000,
    });

    const editButtons = Array.from(element.querySelectorAll('.action-btn')).filter(
      (btn) => btn.textContent?.trim() === 'Editar',
    );
    (editButtons[0] as HTMLButtonElement).click();
    await fixture.whenStable();

    const merchantInput = element.querySelector('#edit-merchant') as HTMLInputElement;
    merchantInput.value = 'Axion Energy';
    merchantInput.dispatchEvent(new Event('input'));

    const dateInput = element.querySelector('#edit-date') as HTMLInputElement;
    dateInput.value = updatedInRangeDate;
    dateInput.dispatchEvent(new Event('input'));

    const amountInput = element.querySelector('#edit-amount') as HTMLInputElement;
    amountInput.value = '110000';
    amountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    (element.querySelector('.edit-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(updateExpenseSpy).toHaveBeenCalledWith(
      'exp-card',
      expect.objectContaining({
        merchant: 'Axion Energy',
        purchase_date: updatedInRangeDate,
        total_amount: 110000,
      }),
    );
    expect(getExpensesByDateRangeSpy).toHaveBeenCalledTimes(1);
    expect(element.textContent).toContain('Axion Energy');
    expect(element.textContent).toContain('$ 135.430,50');

    updateExpenseSpy.mockResolvedValueOnce({
      ...sampleExpenses[1],
      purchase_date: '2025-01-10',
    });

    const secondEditBtn = Array.from(element.querySelectorAll('.action-btn')).filter(
      (btn) => btn.textContent?.trim() === 'Editar',
    )[1] as HTMLButtonElement;
    secondEditBtn.click();
    await fixture.whenStable();

    const editDateOutOfRange = element.querySelector('#edit-date') as HTMLInputElement;
    editDateOutOfRange.value = '2025-01-10';
    editDateOutOfRange.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    (element.querySelector('.edit-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(element.querySelectorAll('.expense-card').length).toBe(1);
    expect(element.textContent).not.toContain('Café Martínez');
  });

  it('switches to Caja chica tab and passes cash expenses total in active range', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const tabs = element.querySelectorAll('[role="tab"]');
    (tabs[1] as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(element.querySelector('app-petty-cash-section')).toBeTruthy();
    expect(element.textContent).toContain('Movimientos de caja chica');
    expect(element.textContent).toContain('$ 25.430,50');
  });
});
