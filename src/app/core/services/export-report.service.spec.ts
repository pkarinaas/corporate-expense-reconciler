import { TestBed } from '@angular/core/testing';
import { Expense } from '../models/expense.model';
import { ExpenseService } from './expense.service';
import { ExportReportService } from './export-report.service';
import { PettyCashService } from './petty-cash.service';

describe('ExportReportService', () => {
  const sampleJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).buffer;

  function makeExpense(overrides: Partial<Expense> = {}): Expense {
    return {
      id: 'exp-1',
      user_id: 'user-1',
      merchant: 'Shell',
      concept: 'Combustible',
      purchase_date: '2026-10-15',
      receipt_number: '0004-00012345',
      total_amount: 45200,
      currency: 'ARS',
      payment_method: 'credit_card',
      receipt_storage_path: 'user-1/2026/10/exp-1.jpg',
      status: 'matched',
      metadata: {},
      created_at: '2026-10-15T12:00:00Z',
      ...overrides,
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('downloads receipt images in order (cash before credit_card), tolerates failed/missing images, and reports counts', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({
        width: 800,
        height: 600,
        close: vi.fn(),
      }),
    );
    const signedUrlSpy = vi.fn((path: string) => {
      if (path.includes('cash-1')) {
        return Promise.resolve('https://storage.local/cash-1.jpg');
      }
      if (path.includes('tc-fail')) {
        return Promise.resolve('https://storage.local/tc-fail.jpg');
      }
      return Promise.reject(new Error('unexpected path'));
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('cash-1')) {
        return Promise.resolve(
          new Response(sampleJpegBytes, {
            status: 200,
            headers: { 'Content-Type': 'image/jpeg' },
          }),
        );
      }
      return Promise.resolve(new Response(null, { status: 500 }));
    });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:excel-mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [
        ExportReportService,
        {
          provide: ExpenseService,
          useValue: {
            getExpensesByDateRange: vi.fn().mockResolvedValue([]),
            getReceiptSignedUrl: signedUrlSpy,
          },
        },
        {
          provide: PettyCashService,
          useValue: {
            getAdjustmentsByDateRange: vi.fn().mockResolvedValue([]),
          },
        },
      ],
    });

    const service = TestBed.inject(ExportReportService);

    const result = await service.downloadExcelReport({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      sector: 'OPERACIONES',
      collaborator: 'Juan Perez',
      expenses: [
        makeExpense({
          id: 'tc-fail',
          payment_method: 'credit_card',
          receipt_storage_path: 'user-1/2026/10/tc-fail.jpg',
        }),
        makeExpense({
          id: 'tc-no-photo',
          payment_method: 'credit_card',
          receipt_storage_path: null,
        }),
        makeExpense({
          id: 'cash-1',
          payment_method: 'cash',
          receipt_storage_path: 'user-1/2026/10/cash-1.jpg',
        }),
      ],
      pettyCashAdjustments: [],
    });

    // Cash expense is requested first even though it appeared last in the input array
    expect(signedUrlSpy.mock.calls.map((call) => call[0])).toEqual([
      'user-1/2026/10/cash-1.jpg',
      'user-1/2026/10/tc-fail.jpg',
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      fileName: 'rendicion_gastos_2026-10-01_a_2026-10-31.xlsx',
      embeddedCount: 1,
      pdfCount: 0,
      missingCount: 1,
      failedCount: 1,
      pdfAttachments: [],
    });
  });

  it('preserves PDF receipts as application/pdf attachments without treating them as images', async () => {
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const samplePdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]).buffer;
    const signedUrlSpy = vi.fn((path: string) =>
      Promise.resolve(`https://storage.local/${path}?token=abc`),
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(samplePdfBytes.slice(0), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        }),
      ),
    );

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [
        ExportReportService,
        {
          provide: ExpenseService,
          useValue: {
            getExpensesByDateRange: vi.fn().mockResolvedValue([]),
            getReceiptSignedUrl: signedUrlSpy,
          },
        },
        {
          provide: PettyCashService,
          useValue: {
            getAdjustmentsByDateRange: vi.fn().mockResolvedValue([]),
          },
        },
      ],
    });

    const service = TestBed.inject(ExportReportService);
    const result = await service.downloadExcelReport({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      expenses: [
        makeExpense({
          id: 'pdf-tc',
          merchant: 'Edesur S.A.',
          payment_method: 'credit_card',
          receipt_storage_path: 'user-1/2026/10/pdf-tc.pdf',
        }),
        makeExpense({
          id: 'pdf-cash',
          merchant: 'Ferreteria Norte',
          payment_method: 'cash',
          receipt_storage_path: 'user-1/2026/10/pdf-cash.PDF',
        }),
      ],
      pettyCashAdjustments: [],
    });

    expect(createBitmapSpy).not.toHaveBeenCalled();
    expect(result.embeddedCount).toBe(0);
    expect(result.pdfCount).toBe(2);
    expect(result.failedCount).toBe(0);
    expect(result.pdfAttachments[0]?.fileName).toMatch(/^01_efectivo_2026-10-15_.*\.pdf$/);
    expect(result.pdfAttachments[0]?.mimeType).toBe('application/pdf');
    expect(result.pdfAttachments[0]?.blob.type).toBe('application/pdf');
    expect(result.pdfAttachments[1]?.fileName).toMatch(/^02_tarjeta_2026-10-15_.*\.pdf$/);
    // 1 Excel download + 2 PDF downloads
    expect(clickSpy).toHaveBeenCalledTimes(3);
  });
});
