import { TestBed } from '@angular/core/testing';
import { Expense } from '../models/expense.model';
import { SupabaseService } from './supabase.service';
import { TicketsService } from './tickets.service';

describe('TicketsService', () => {
  const sampleExpense: Expense = {
    id: 'exp-1',
    user_id: 'user-1',
    merchant: 'YPF S.A.',
    concept: 'Combustible',
    purchase_date: '2026-11-20',
    receipt_number: '0004-00012345',
    total_amount: 87018.64,
    currency: 'ARS',
    payment_method: 'credit_card',
    receipt_storage_path: 'user-1/2026/11/exp-1.jpg',
    status: 'pending',
    metadata: {},
    created_at: '2026-11-20T14:00:00Z',
  };

  function setupService(overrides?: {
    listResult?: { data: unknown; error: unknown };
    createSignedUrlsResult?: { data: unknown; error: unknown };
    createSignedUrlResult?: { data: { signedUrl: string } | null; error: unknown };
  }) {
    const orderSecondSpy = vi.fn().mockResolvedValue(
      overrides?.listResult ?? { data: [sampleExpense], error: null },
    );
    const orderFirstSpy = vi.fn().mockReturnValue({ order: orderSecondSpy });
    const neqSpy = vi.fn().mockReturnValue({ order: orderFirstSpy });
    const notSpy = vi.fn().mockReturnValue({ neq: neqSpy });
    const lteSpy = vi.fn().mockReturnValue({ not: notSpy });
    const gteSpy = vi.fn().mockReturnValue({ lte: lteSpy });
    const selectSpy = vi.fn().mockReturnValue({
      not: notSpy,
      gte: gteSpy,
    });
    const fromSpy = vi.fn().mockReturnValue({ select: selectSpy });

    const createSignedUrlsSpy = vi.fn().mockResolvedValue(
      overrides?.createSignedUrlsResult ?? {
        data: [
          {
            path: 'user-1/2026/11/exp-1.jpg',
            signedUrl: 'https://example.supabase.co/signed-1.jpg',
            error: null,
          },
        ],
        error: null,
      },
    );
    const createSignedUrlSpy = vi.fn().mockResolvedValue(
      overrides?.createSignedUrlResult ?? {
        data: { signedUrl: 'https://example.supabase.co/signed-retry.jpg' },
        error: null,
      },
    );
    const storageFromSpy = vi.fn().mockReturnValue({
      createSignedUrls: createSignedUrlsSpy,
      createSignedUrl: createSignedUrlSpy,
    });

    TestBed.configureTestingModule({
      providers: [
        TicketsService,
        {
          provide: SupabaseService,
          useValue: {
            isConfigured: true,
            client: {
              from: fromSpy,
              storage: { from: storageFromSpy },
            },
          },
        },
      ],
    });

    return {
      service: TestBed.inject(TicketsService),
      spies: {
        fromSpy,
        selectSpy,
        gteSpy,
        lteSpy,
        notSpy,
        neqSpy,
        orderFirstSpy,
        orderSecondSpy,
        storageFromSpy,
        createSignedUrlsSpy,
        createSignedUrlSpy,
      },
    };
  }

  it('fetches receipt-backed expenses without invoking Storage', async () => {
    const { service, spies } = setupService({
      listResult: {
        data: [
          { ...sampleExpense, total_amount: '87018.64' as unknown as number },
          { ...sampleExpense, id: 'exp-empty', receipt_storage_path: '   ' },
        ],
        error: null,
      },
    });

    const rows = await service.getExpensesWithReceipts();

    expect(spies.fromSpy).toHaveBeenCalledWith('expenses');
    expect(spies.notSpy).toHaveBeenCalledWith('receipt_storage_path', 'is', null);
    expect(spies.neqSpy).toHaveBeenCalledWith('receipt_storage_path', '');
    expect(spies.orderFirstSpy).toHaveBeenCalledWith('purchase_date', { ascending: false });
    expect(spies.orderSecondSpy).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(spies.storageFromSpy).not.toHaveBeenCalled();
    expect(rows.length).toBe(1);
    expect(rows[0]?.total_amount).toBe(87018.64);
  });

  it('queries a single calendar month inclusive range and rejects invalid yearMonth', async () => {
    const { service, spies } = setupService();

    await service.getMonthExpensesWithReceipts('2024-02');

    expect(spies.gteSpy).toHaveBeenCalledWith('purchase_date', '2024-02-01');
    expect(spies.lteSpy).toHaveBeenCalledWith('purchase_date', '2024-02-29');

    await expect(service.getMonthExpensesWithReceipts('2026-13')).rejects.toThrow(
      'El período seleccionado no es válido.',
    );
  });

  it('signs paths in batches of up to 50 and tolerates partial item errors', async () => {
    const { service, spies } = setupService({
      createSignedUrlsResult: {
        data: [
          {
            path: 'user-1/2026/11/a.jpg',
            signedUrl: 'https://example.supabase.co/a.jpg',
            error: null,
          },
          {
            path: 'user-1/2026/11/b.jpg',
            signedUrl: '',
            error: 'Object not found',
          },
        ],
        error: null,
      },
    });

    const map = await service.createSignedUrlsBatch([
      'user-1/2026/11/a.jpg',
      'user-1/2026/11/b.jpg',
      'user-1/2026/11/a.jpg',
      '   ',
    ]);

    expect(spies.storageFromSpy).toHaveBeenCalledWith('receipts');
    expect(spies.createSignedUrlsSpy).toHaveBeenCalledTimes(1);
    expect(spies.createSignedUrlsSpy).toHaveBeenCalledWith(
      ['user-1/2026/11/a.jpg', 'user-1/2026/11/b.jpg'],
      3600,
    );
    expect(map.get('user-1/2026/11/a.jpg')).toEqual({
      signedUrl: 'https://example.supabase.co/a.jpg',
      error: null,
    });
    expect(map.get('user-1/2026/11/b.jpg')).toEqual({
      signedUrl: null,
      error: 'No se pudo cargar el comprobante.',
    });
  });

  it('splits large path arrays into multiple batches of 50', async () => {
    const { service, spies } = setupService();
    const paths = Array.from({ length: 55 }, (_, i) => `user-1/2026/11/exp-${i}.jpg`);

    spies.createSignedUrlsSpy.mockImplementation(async (chunk: string[]) => ({
      data: chunk.map((path) => ({
        path,
        signedUrl: `https://example.supabase.co/${path}`,
        error: null,
      })),
      error: null,
    }));

    const map = await service.createSignedUrlsBatch(paths);

    expect(spies.createSignedUrlsSpy).toHaveBeenCalledTimes(2);
    expect((spies.createSignedUrlsSpy.mock.calls[0]?.[0] as string[]).length).toBe(50);
    expect((spies.createSignedUrlsSpy.mock.calls[1]?.[0] as string[]).length).toBe(5);
    expect(map.size).toBe(55);
  });

  it('fetches a single Signed URL for retry flows and throws Spanish error on failure', async () => {
    const { service, spies } = setupService();

    const url = await service.getSingleReceiptSignedUrl('user-1/2026/11/exp-1.jpg');
    expect(spies.createSignedUrlSpy).toHaveBeenCalledWith('user-1/2026/11/exp-1.jpg', 3600);
    expect(url).toBe('https://example.supabase.co/signed-retry.jpg');

    spies.createSignedUrlSpy.mockResolvedValueOnce({
      data: null,
      error: { message: 'Failed' },
    });

    await expect(service.getSingleReceiptSignedUrl('user-1/2026/11/exp-1.jpg')).rejects.toThrow(
      'No se pudo cargar el comprobante.',
    );
  });
});
