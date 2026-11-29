import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Expense } from '../../core/models/expense.model';
import { TicketsService } from '../../core/services/tickets.service';
import { TicketsMonthsPage } from './tickets-months-page';

describe('TicketsMonthsPage', () => {
  let fixture: ComponentFixture<TicketsMonthsPage>;
  let getExpensesWithReceiptsSpy: ReturnType<typeof vi.fn<() => Promise<Expense[]>>>;
  let createSignedUrlsBatchSpy: ReturnType<typeof vi.fn>;

  const sampleExpenses: Expense[] = [
    {
      id: 'exp-nov-1',
      user_id: 'user-1',
      merchant: 'YPF S.A.',
      concept: 'Combustible',
      purchase_date: '2026-11-20',
      receipt_number: null,
      total_amount: 50000,
      currency: 'ARS',
      payment_method: 'credit_card',
      receipt_storage_path: 'user-1/2026/11/exp-nov-1.jpg',
      status: 'pending',
      metadata: {},
      created_at: '2026-11-20T12:00:00Z',
    },
    {
      id: 'exp-oct-1',
      user_id: 'user-1',
      merchant: 'Shell',
      concept: 'Nafta',
      purchase_date: '2026-10-10',
      receipt_number: null,
      total_amount: 32000,
      currency: 'ARS',
      payment_method: 'cash',
      receipt_storage_path: 'user-1/2026/10/exp-oct-1.jpg',
      status: 'matched',
      metadata: {},
      created_at: '2026-10-10T10:00:00Z',
    },
  ];

  async function createPage(expensesImpl?: () => Promise<Expense[]>): Promise<void> {
    getExpensesWithReceiptsSpy = vi
      .fn<() => Promise<Expense[]>>()
      .mockImplementation(expensesImpl ?? (() => Promise.resolve(sampleExpenses)));
    createSignedUrlsBatchSpy = vi.fn();

    await TestBed.configureTestingModule({
      imports: [TicketsMonthsPage],
      providers: [
        provideRouter([]),
        {
          provide: TicketsService,
          useValue: {
            getExpensesWithReceipts: getExpensesWithReceiptsSpy,
            createSignedUrlsBatch: createSignedUrlsBatchSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TicketsMonthsPage);
    await fixture.whenStable();
  }

  it('renders monthly cards newest-first without requesting Storage Signed URLs', async () => {
    await createPage();

    const host = fixture.nativeElement as HTMLElement;
    const cards = Array.from(host.querySelectorAll('.month-card')) as HTMLAnchorElement[];

    expect(cards.length).toBe(2);
    expect(cards[0]?.textContent).toContain('Noviembre 2026');
    expect(cards[0]?.textContent).toContain('1 ticket');
    expect(cards[0]?.textContent).toContain('01/11/2026 - 30/11/2026');
    expect(cards[0]?.getAttribute('href')).toBe('/tickets/2026-11');

    expect(cards[1]?.textContent).toContain('Octubre 2026');
    expect(cards[1]?.getAttribute('href')).toBe('/tickets/2026-10');
    expect(createSignedUrlsBatchSpy).not.toHaveBeenCalled();
  });

  it('renders empty state with capture link when there are no receipt-backed expenses', async () => {
    await createPage(() => Promise.resolve([]));

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.empty-title')?.textContent).toContain(
      'Todavía no subiste comprobantes con imagen.',
    );
    expect(host.querySelector('.empty-state a')?.getAttribute('href')).toBe('/capture');
  });

  it('renders error alert and retries loading when clicking Reintentar', async () => {
    await createPage(() => Promise.reject(new Error('Error de red al consultar tickets.')));

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.alert-error')?.textContent).toContain(
      'Error de red al consultar tickets.',
    );

    getExpensesWithReceiptsSpy.mockResolvedValueOnce(sampleExpenses);
    (host.querySelector('.alert-error .btn-outline') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(host.querySelectorAll('.month-card').length).toBe(2);
  });
});
