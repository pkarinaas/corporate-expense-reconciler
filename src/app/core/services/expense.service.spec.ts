import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Expense } from '../models/expense.model';
import { AuthService } from './auth.service';
import { ExpenseService } from './expense.service';
import { SupabaseService } from './supabase.service';

describe('ExpenseService', () => {
  const sampleExpense: Expense = {
    id: 'exp-1',
    user_id: 'user-1',
    merchant: 'YPF S.A.',
    concept: 'Combustible',
    purchase_date: '2024-02-15',
    receipt_number: '0004-00012345',
    total_amount: 87018.64,
    currency: 'ARS',
    payment_method: 'credit_card',
    receipt_storage_path: 'user-1/2024/02/exp-1.jpg',
    status: 'pending',
    metadata: {},
    created_at: '2024-02-15T14:00:00Z',
  };

  function createServiceWithMocks(overrides?: {
    selectResult?: { data: unknown; error: unknown };
    updateResult?: { data: unknown; error: unknown };
    deleteResult?: { error: unknown };
    storageRemoveImpl?: () => Promise<{ data: unknown; error: unknown }>;
    signedUrlResult?: { data: { signedUrl: string } | null; error: unknown };
  }) {
    const orderSecondSpy = vi.fn().mockResolvedValue(
      overrides?.selectResult ?? { data: [sampleExpense], error: null },
    );
    const orderFirstSpy = vi.fn().mockReturnValue({ order: orderSecondSpy });
    const lteSpy = vi.fn().mockReturnValue({ order: orderFirstSpy });
    const gteSpy = vi.fn().mockReturnValue({ lte: lteSpy });
    const selectListSpy = vi.fn().mockReturnValue({ gte: gteSpy });

    const singleUpdateSpy = vi.fn().mockResolvedValue(
      overrides?.updateResult ?? { data: sampleExpense, error: null },
    );
    const selectUpdateSpy = vi.fn().mockReturnValue({ single: singleUpdateSpy });
    const eqUpdateSpy = vi.fn().mockReturnValue({ select: selectUpdateSpy });
    const updateSpy = vi.fn().mockReturnValue({ eq: eqUpdateSpy });

    const eqDeleteSpy = vi
      .fn()
      .mockResolvedValue(overrides?.deleteResult ?? { error: null });
    const deleteSpy = vi.fn().mockReturnValue({ eq: eqDeleteSpy });

    const singleInsertSpy = vi.fn().mockResolvedValue({
      data: { ...sampleExpense, receipt_storage_path: 'user-1/2026/12/exp-pdf.pdf' },
      error: null,
    });
    const selectInsertSpy = vi.fn().mockReturnValue({ single: singleInsertSpy });
    const insertSpy = vi.fn().mockReturnValue({ select: selectInsertSpy });

    const fromSpy = vi.fn().mockReturnValue({
      select: selectListSpy,
      insert: insertSpy,
      update: updateSpy,
      delete: deleteSpy,
    });

    const uploadStorageSpy = vi.fn().mockResolvedValue({ data: { path: 'ok' }, error: null });
    const removeStorageSpy = vi.fn(
      overrides?.storageRemoveImpl ??
        (() => Promise.resolve({ data: [], error: null })),
    );
    const createSignedUrlSpy = vi.fn().mockResolvedValue(
      overrides?.signedUrlResult ?? {
        data: { signedUrl: 'https://example.supabase.co/storage/v1/object/sign/receipts/test' },
        error: null,
      },
    );
    const storageFromSpy = vi.fn().mockReturnValue({
      upload: uploadStorageSpy,
      remove: removeStorageSpy,
      createSignedUrl: createSignedUrlSpy,
    });

    const supabaseMock = {
      isConfigured: true,
      client: {
        from: fromSpy,
        storage: {
          from: storageFromSpy,
        },
      },
    };

    const authMock: Pick<AuthService, 'currentUser'> = {
      currentUser: signal({ id: 'user-1' } as never),
    };

    TestBed.configureTestingModule({
      providers: [
        ExpenseService,
        { provide: SupabaseService, useValue: supabaseMock },
        { provide: AuthService, useValue: authMock },
      ],
    });

    return {
      service: TestBed.inject(ExpenseService),
      spies: {
        fromSpy,
        gteSpy,
        lteSpy,
        orderFirstSpy,
        orderSecondSpy,
        updateSpy,
        eqUpdateSpy,
        deleteSpy,
        eqDeleteSpy,
        storageFromSpy,
        uploadStorageSpy,
        removeStorageSpy,
        createSignedUrlSpy,
      },
    };
  }

  it('fetches expenses across a custom billing date range with descending sort', async () => {
    const { service, spies } = createServiceWithMocks({
      selectResult: {
        data: [{ ...sampleExpense, total_amount: '87018.64' as unknown as number }],
        error: null,
      },
    });

    const expenses = await service.getExpensesByDateRange('2026-10-25', '2026-11-24');

    expect(spies.fromSpy).toHaveBeenCalledWith('expenses');
    expect(spies.gteSpy).toHaveBeenCalledWith('purchase_date', '2026-10-25');
    expect(spies.lteSpy).toHaveBeenCalledWith('purchase_date', '2026-11-24');
    expect(spies.orderFirstSpy).toHaveBeenCalledWith('purchase_date', { ascending: false });
    expect(spies.orderSecondSpy).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(expenses[0]?.total_amount).toBe(87018.64);
  });

  it('rejects invalid date ranges where fromDate is after toDate', async () => {
    const { service, spies } = createServiceWithMocks();

    await expect(service.getExpensesByDateRange('2026-11-25', '2026-11-01')).rejects.toThrow(
      "La fecha 'Desde' no puede ser posterior a 'Hasta'.",
    );
    expect(spies.fromSpy).not.toHaveBeenCalled();
  });

  it('updates editable fields and returns normalized expense record', async () => {
    const { service, spies } = createServiceWithMocks({
      updateResult: {
        data: { ...sampleExpense, merchant: 'Shell', total_amount: 1234.56 },
        error: null,
      },
    });

    const updated = await service.updateExpense('exp-1', {
      merchant: '  Shell ',
      concept: ' Nafta ',
      purchase_date: '2024-02-16',
      receipt_number: '   ',
      total_amount: 1234.559,
      payment_method: 'cash',
    });

    expect(spies.updateSpy).toHaveBeenCalledWith({
      merchant: 'Shell',
      concept: 'Nafta',
      purchase_date: '2024-02-16',
      receipt_number: null,
      total_amount: 1234.56,
      payment_method: 'cash',
    });
    expect(spies.eqUpdateSpy).toHaveBeenCalledWith('id', 'exp-1');
    expect(updated.merchant).toBe('Shell');
  });

  it('deletes expense row and cleans up receipt file in Storage safely', async () => {
    const { service, spies } = createServiceWithMocks({
      storageRemoveImpl: () => Promise.reject(new Error('Storage object missing')),
    });

    await expect(service.deleteExpense(sampleExpense)).resolves.toBeUndefined();
    expect(spies.eqDeleteSpy).toHaveBeenCalledWith('id', 'exp-1');
    expect(spies.storageFromSpy).toHaveBeenCalledWith('receipts');
    expect(spies.removeStorageSpy).toHaveBeenCalledWith(['user-1/2024/02/exp-1.jpg']);
  });

  it('skips Storage removal when deleting an expense without photo', async () => {
    const { service, spies } = createServiceWithMocks();

    await service.deleteExpense({ ...sampleExpense, receipt_storage_path: null });

    expect(spies.eqDeleteSpy).toHaveBeenCalledWith('id', 'exp-1');
    expect(spies.removeStorageSpy).not.toHaveBeenCalled();
  });

  it('creates and returns a temporary Signed URL for a private receipt', async () => {
    const { service, spies } = createServiceWithMocks();

    const url = await service.getReceiptSignedUrl('user-1/2024/02/exp-1.jpg', 300);

    expect(spies.storageFromSpy).toHaveBeenCalledWith('receipts');
    expect(spies.createSignedUrlSpy).toHaveBeenCalledWith('user-1/2024/02/exp-1.jpg', 300);
    expect(url).toContain('https://example.supabase.co/');
  });

  it('throws a Spanish error when Signed URL creation fails', async () => {
    const { service } = createServiceWithMocks({
      signedUrlResult: { data: null, error: { message: 'Not found' } },
    });

    await expect(
      service.getReceiptSignedUrl('user-1/2024/02/missing.jpg'),
    ).rejects.toThrow('No se pudo obtener la imagen del comprobante.');
  });

  it('uploads PDF receipt preserving .pdf extension and application/pdf contentType', async () => {
    const { service, spies } = createServiceWithMocks();
    const pdfBlob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });

    await service.createExpense(
      {
        merchant: 'Edesur',
        concept: 'Electricidad',
        purchase_date: '2026-12-10',
        receipt_number: '0002-00010000',
        total_amount: 25000,
        payment_method: 'credit_card',
      },
      pdfBlob,
    );

    expect(spies.storageFromSpy).toHaveBeenCalledWith('receipts');
    const [uploadedPath, uploadedBlob, uploadOptions] = spies.uploadStorageSpy.mock.calls[0] as [
      string,
      Blob,
      { contentType: string; upsert: boolean },
    ];
    expect(uploadedPath).toMatch(/^user-1\/2026\/12\/.+\.pdf$/);
    expect(uploadedBlob).toBe(pdfBlob);
    expect(uploadOptions).toEqual({ contentType: 'application/pdf', upsert: false });

    await service.deleteExpense({
      ...sampleExpense,
      receipt_storage_path: uploadedPath,
    });
    expect(spies.removeStorageSpy).toHaveBeenCalledWith([uploadedPath]);
  });
});
