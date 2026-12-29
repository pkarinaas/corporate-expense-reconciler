import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { Expense, UpdateExpenseInput } from '../../core/models/expense.model';
import { ExpenseService } from '../../core/services/expense.service';
import { SignedUrlBatchEntry, TicketsService } from '../../core/services/tickets.service';
import { TicketsMonthGalleryPage } from './tickets-month-gallery-page';

describe('TicketsMonthGalleryPage', () => {
  let fixture: ComponentFixture<TicketsMonthGalleryPage>;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let getMonthExpensesWithReceiptsSpy: ReturnType<
    typeof vi.fn<(yearMonth: string) => Promise<Expense[]>>
  >;
  let createSignedUrlsBatchSpy: ReturnType<
    typeof vi.fn<(paths: readonly string[]) => Promise<ReadonlyMap<string, SignedUrlBatchEntry>>>
  >;
  let getSingleReceiptSignedUrlSpy: ReturnType<
    typeof vi.fn<(storagePath: string) => Promise<string>>
  >;
  let updateExpenseSpy: ReturnType<
    typeof vi.fn<(id: string, input: UpdateExpenseInput) => Promise<Expense>>
  >;
  let deleteExpenseSpy: ReturnType<typeof vi.fn<(expense: Expense) => Promise<void>>>;

  const monthExpenses: Expense[] = [
    {
      id: 'exp-1',
      user_id: 'user-1',
      merchant: 'YPF S.A.',
      concept: 'Combustible',
      purchase_date: '2026-11-25',
      receipt_number: '0001-00001000',
      total_amount: 120500.5,
      currency: 'ARS',
      payment_method: 'credit_card',
      receipt_storage_path: 'user-1/2026/11/exp-1.jpg',
      status: 'pending',
      metadata: {},
      created_at: '2026-11-25T14:00:00Z',
    },
    {
      id: 'exp-2',
      user_id: 'user-1',
      merchant: 'Café Martínez',
      concept: 'Desayuno',
      purchase_date: '2026-11-10',
      receipt_number: null,
      total_amount: 18500,
      currency: 'ARS',
      payment_method: 'cash',
      receipt_storage_path: 'user-1/2026/11/exp-2.jpg',
      status: 'matched',
      metadata: {},
      created_at: '2026-11-10T09:00:00Z',
    },
  ];

  async function setupGallery(yearMonth = '2026-11'): Promise<void> {
    paramMap$ = new BehaviorSubject(convertToParamMap({ yearMonth }));

    getMonthExpensesWithReceiptsSpy = vi
      .fn<(yearMonth: string) => Promise<Expense[]>>()
      .mockResolvedValue(monthExpenses);
    createSignedUrlsBatchSpy = vi
      .fn<(paths: readonly string[]) => Promise<ReadonlyMap<string, SignedUrlBatchEntry>>>()
      .mockResolvedValue(
        new Map<string, SignedUrlBatchEntry>([
          [
            'user-1/2026/11/exp-1.jpg',
            { signedUrl: 'https://example.supabase.co/exp-1.jpg', error: null },
          ],
          [
            'user-1/2026/11/exp-2.jpg',
            { signedUrl: null, error: 'No se pudo cargar el comprobante.' },
          ],
        ]),
      );
    getSingleReceiptSignedUrlSpy = vi
      .fn<(storagePath: string) => Promise<string>>()
      .mockResolvedValue('https://example.supabase.co/exp-2-retried.jpg');
    updateExpenseSpy = vi.fn<(id: string, input: UpdateExpenseInput) => Promise<Expense>>();
    deleteExpenseSpy = vi
      .fn<(expense: Expense) => Promise<void>>()
      .mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [TicketsMonthGalleryPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$.asObservable() },
        },
        {
          provide: TicketsService,
          useValue: {
            getMonthExpensesWithReceipts: getMonthExpensesWithReceiptsSpy,
            createSignedUrlsBatch: createSignedUrlsBatchSpy,
            getSingleReceiptSignedUrl: getSingleReceiptSignedUrlSpy,
          },
        },
        {
          provide: ExpenseService,
          useValue: {
            updateExpense: updateExpenseSpy,
            deleteExpense: deleteExpenseSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TicketsMonthGalleryPage);
    await fixture.whenStable();
  }

  afterEach(() => {
    document.body.style.overflow = '';
  });

  it('loads month expenses and batch signed URLs, renders gallery and handles per-item fallback', async () => {
    await setupGallery('2026-11');

    expect(getMonthExpensesWithReceiptsSpy).toHaveBeenCalledWith('2026-11');
    expect(createSignedUrlsBatchSpy).toHaveBeenCalledWith([
      'user-1/2026/11/exp-1.jpg',
      'user-1/2026/11/exp-2.jpg',
    ]);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.page-title')?.textContent?.trim()).toBe('Noviembre 2026');
    expect(host.querySelector('.page-subtitle')?.textContent).toContain(
      '01/11/2026 - 30/11/2026 · 2 tickets',
    );
    expect(host.querySelector('.back-link')?.getAttribute('href')).toBe('/tickets');

    const cards = host.querySelectorAll('.ticket-card');
    expect(cards.length).toBe(2);
    expect((cards[0].querySelector('.ticket-thumb') as HTMLImageElement).src).toContain('exp-1.jpg');
    expect(cards[0].querySelector('.ticket-media .badge')).toBeNull();
    expect(cards[0].querySelector('.ticket-footer .badge-card')?.textContent?.trim()).toBe('Tarjeta');
    expect(cards[0].querySelector('.ticket-footer .badge-status-pending')?.textContent?.trim()).toBe(
      'Pendiente',
    );
    expect(cards[1].querySelector('.ticket-footer .badge-cash')?.textContent?.trim()).toBe(
      'Efectivo',
    );
    expect(cards[1].querySelector('.ticket-footer .badge-status-matched')?.textContent?.trim()).toBe(
      'Conciliado',
    );
    expect(cards[0].querySelectorAll('.ticket-actions .action-btn').length).toBe(2);
    expect(cards[1].querySelector('.placeholder-error')?.textContent).toContain('No se pudo cargar');

    (cards[1].querySelector('.btn-retry-thumb') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(getSingleReceiptSignedUrlSpy).toHaveBeenCalledWith('user-1/2026/11/exp-2.jpg');
    expect((cards[1].querySelector('.ticket-thumb') as HTMLImageElement).src).toContain(
      'exp-2-retried.jpg',
    );
  });

  it('opens ReceiptViewerModalComponent when clicking a ticket card and supports retry', async () => {
    await setupGallery('2026-11');

    const host = fixture.nativeElement as HTMLElement;
    (host.querySelector('.ticket-media-btn') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(host.querySelector('app-receipt-viewer-modal')).toBeTruthy();
    expect(host.querySelector('.modal-title')?.textContent?.trim()).toBe('YPF S.A.');
    expect(host.querySelector('.header-details')?.textContent).toContain(
      '25/11/2026 · Combustible · Tarjeta',
    );
    expect(host.querySelector('.header-amount')?.textContent?.trim()).toBe('$ 120.500,50');
    expect((host.querySelector('.receipt-image') as HTMLImageElement).src).toContain('exp-1.jpg');

    const img = host.querySelector('.receipt-image') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    await fixture.whenStable();

    getSingleReceiptSignedUrlSpy.mockResolvedValueOnce('https://example.supabase.co/exp-1-new.jpg');
    (host.querySelector('.error-state .btn-primary') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(getSingleReceiptSignedUrlSpy).toHaveBeenCalledWith('user-1/2026/11/exp-1.jpg');
    expect((host.querySelector('.receipt-image') as HTMLImageElement).src).toContain(
      'exp-1-new.jpg',
    );
  });

  it('edits ticket without opening viewer modal, updates card in place, and removes it when moved to another month', async () => {
    await setupGallery('2026-11');
    const host = fixture.nativeElement as HTMLElement;

    const firstEditBtn = host.querySelector('.ticket-actions .action-btn') as HTMLButtonElement;
    firstEditBtn.click();
    fixture.detectChanges();

    expect(host.querySelector('app-receipt-viewer-modal')).toBeNull();
    expect(host.querySelector('app-expense-edit-modal')).toBeTruthy();

    updateExpenseSpy.mockResolvedValueOnce({
      ...monthExpenses[0],
      merchant: 'Shell Argentina',
      total_amount: 135000,
    });

    const merchantInput = host.querySelector('#edit-merchant') as HTMLInputElement;
    merchantInput.value = 'Shell Argentina';
    merchantInput.dispatchEvent(new Event('input'));

    const amountInput = host.querySelector('#edit-amount') as HTMLInputElement;
    amountInput.value = '135000';
    amountInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (host.querySelector('.edit-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateExpenseSpy).toHaveBeenCalledWith(
      'exp-1',
      expect.objectContaining({ merchant: 'Shell Argentina', total_amount: 135000 }),
    );
    expect(host.textContent).toContain('Shell Argentina');
    expect(host.textContent).toContain('$ 135.000,00');
    expect(host.querySelector('.page-subtitle')?.textContent).toContain('2 tickets');

    // Moving ticket to a different month removes it from current gallery and updates counter
    updateExpenseSpy.mockResolvedValueOnce({
      ...monthExpenses[0],
      merchant: 'Shell Argentina',
      purchase_date: '2026-10-15',
    });

    (host.querySelector('.ticket-actions .action-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dateInput = host.querySelector('#edit-date') as HTMLInputElement;
    dateInput.value = '2026-10-15';
    dateInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (host.querySelector('.edit-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelectorAll('.ticket-card').length).toBe(1);
    expect(host.querySelector('.page-subtitle')?.textContent).toContain('1 ticket');
    expect(host.textContent).not.toContain('Shell Argentina');
  });

  it('deletes tickets via confirmation modal without opening viewer modal and shows empty state after last ticket', async () => {
    await setupGallery('2026-11');
    const host = fixture.nativeElement as HTMLElement;

    const firstDeleteBtn = host.querySelector(
      '.ticket-actions .action-btn-danger',
    ) as HTMLButtonElement;
    firstDeleteBtn.click();
    fixture.detectChanges();

    expect(host.querySelector('app-receipt-viewer-modal')).toBeNull();
    expect(host.querySelector('app-expense-delete-modal')).toBeTruthy();

    (host.querySelector('.btn-danger') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteExpenseSpy).toHaveBeenCalledWith(monthExpenses[0]);
    expect(host.querySelectorAll('.ticket-card').length).toBe(1);
    expect(host.querySelector('.page-subtitle')?.textContent).toContain('1 ticket');

    // Delete remaining ticket to trigger empty state
    (host.querySelector('.ticket-actions .action-btn-danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    (host.querySelector('.btn-danger') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteExpenseSpy).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll('.ticket-card').length).toBe(0);
    expect(host.querySelector('.empty-state')?.textContent).toContain(
      'No hay comprobantes con imagen registrados en este mes.',
    );
    expect(host.querySelector('.empty-state a[href="/tickets"]')?.textContent?.trim()).toBe(
      'Volver a meses',
    );
  });

  it('shows Spanish error for invalid yearMonth parameter', async () => {
    await setupGallery('2026-99');

    const host = fixture.nativeElement as HTMLElement;
    expect(getMonthExpensesWithReceiptsSpy).not.toHaveBeenCalled();
    expect(host.querySelector('.alert-error')?.textContent).toContain(
      'El período seleccionado no es válido.',
    );
  });

  it('renders PDF document card instead of img while keeping Editar and Eliminar working without opening viewer', async () => {
    await setupGallery('2026-11');
    const host = fixture.nativeElement as HTMLElement;

    const pdfExpense: Expense = {
      ...monthExpenses[0],
      id: 'exp-pdf',
      merchant: 'Edesur S.A.',
      receipt_storage_path: 'user-1/2026/11/exp-pdf.pdf',
    };
    getMonthExpensesWithReceiptsSpy.mockResolvedValueOnce([pdfExpense]);
    createSignedUrlsBatchSpy.mockResolvedValueOnce(
      new Map<string, SignedUrlBatchEntry>([
        [
          'user-1/2026/11/exp-pdf.pdf',
          { signedUrl: 'https://example.supabase.co/exp-pdf.pdf?token=abc', error: null },
        ],
      ]),
    );

    paramMap$.next(convertToParamMap({ yearMonth: '2026-11' }));
    await fixture.whenStable();
    fixture.detectChanges();

    const pdfPreviewBtn = host.querySelector('.ticket-pdf-preview') as HTMLButtonElement;
    expect(pdfPreviewBtn).toBeTruthy();
    expect(pdfPreviewBtn.getAttribute('aria-label')).toContain(
      'Abrir comprobante PDF de Edesur S.A.',
    );

    const pdfSheet = pdfPreviewBtn.querySelector('svg.pdf-sheet');
    expect(pdfSheet).toBeTruthy();
    expect(pdfSheet?.getAttribute('aria-hidden')).toBe('true');
    expect(pdfPreviewBtn.querySelector('.ticket-pdf-badge')?.textContent?.trim()).toBe('PDF');
    expect(pdfPreviewBtn.querySelector('.pdf-cta')?.textContent?.trim()).toBe('Ver PDF');
    expect(host.querySelector('img.ticket-thumb')).toBeNull();

    pdfPreviewBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('app-receipt-viewer-modal')).toBeTruthy();

    (host.querySelector('app-receipt-viewer-modal .close-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('app-receipt-viewer-modal')).toBeNull();

    (host.querySelector('.ticket-actions .action-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('app-receipt-viewer-modal')).toBeNull();
    expect(host.querySelector('app-expense-edit-modal')).toBeTruthy();

    (host.querySelector('app-expense-edit-modal .btn-close') as HTMLButtonElement)?.click();
    fixture.detectChanges();

    (host.querySelector('.ticket-actions .action-btn-danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('app-receipt-viewer-modal')).toBeNull();
    expect(host.querySelector('app-expense-delete-modal')).toBeTruthy();
  });
});
