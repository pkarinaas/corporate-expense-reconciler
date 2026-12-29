import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  CreateExpenseInput,
  Expense,
  ExtractedReceiptData,
} from '../../core/models/expense.model';
import { ExpenseService } from '../../core/services/expense.service';
import { CapturePage } from './capture-page';
import {
  CompressedReceiptImage,
  ImageCompressionService,
} from './services/image-compression.service';

describe('CapturePage', () => {
  let fixture: ComponentFixture<CapturePage>;
  let component: CapturePage;

  let compressImageSpy: ReturnType<typeof vi.fn<(file: File) => Promise<CompressedReceiptImage>>>;
  let extractReceiptSpy: ReturnType<
    typeof vi.fn<(imageBase64: string, mimeType: string) => Promise<ExtractedReceiptData>>
  >;
  let createExpenseSpy: ReturnType<
    typeof vi.fn<(input: CreateExpenseInput, receiptBlob?: Blob) => Promise<Expense>>
  >;

  const sampleCompressed: CompressedReceiptImage = {
    blob: new Blob(['jpeg-content'], { type: 'image/jpeg' }),
    base64: btoa('jpeg-content'),
    mimeType: 'image/jpeg',
    sizeBytes: 2048,
  };

  beforeEach(async () => {
    compressImageSpy = vi
      .fn<(file: File) => Promise<CompressedReceiptImage>>()
      .mockResolvedValue(sampleCompressed);
    extractReceiptSpy = vi.fn<(imageBase64: string, mimeType: string) => Promise<ExtractedReceiptData>>();
    createExpenseSpy = vi
      .fn<(input: CreateExpenseInput, receiptBlob?: Blob) => Promise<Expense>>()
      .mockResolvedValue({
        id: 'expense-1',
        user_id: 'user-1',
        merchant: 'YPF S.A.',
        concept: 'Combustible',
        purchase_date: '2026-11-22',
        receipt_number: '0004-00012345',
        total_amount: 15000,
        currency: 'ARS',
        payment_method: 'credit_card',
        receipt_storage_path: 'user-1/2026/11/expense-1.jpg',
        status: 'pending',
        metadata: {},
        created_at: '2026-11-22T12:00:00Z',
      });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview-url');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const compressionMock: Pick<ImageCompressionService, 'compressImage'> = {
      compressImage: compressImageSpy,
    };

    const expenseServiceMock: Pick<ExpenseService, 'extractReceipt' | 'createExpense'> = {
      extractReceipt: extractReceiptSpy,
      createExpense: createExpenseSpy,
    };

    await TestBed.configureTestingModule({
      imports: [CapturePage],
      providers: [
        { provide: ImageCompressionService, useValue: compressionMock },
        { provide: ExpenseService, useValue: expenseServiceMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CapturePage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function selectReceiptFile(): void {
    const element = fixture.nativeElement as HTMLElement;
    const fileInput = element.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['photo'], 'receipt.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', {
      value: [file],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event('change'));
  }

  it('defaults payment method to credit_card and displays Spanish validation errors when empty', async () => {
    expect(component.expenseForm.controls.payment_method.value).toBe('credit_card');

    const element = fixture.nativeElement as HTMLElement;
    const form = element.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createExpenseSpy).not.toHaveBeenCalled();
    expect(element.textContent).toContain('La razón social es obligatoria.');
    expect(element.textContent).toContain('El concepto es obligatorio.');
    expect(element.textContent).toContain('El importe es obligatorio.');
  });

  it('compresses selected photo, calls AI extraction, and pre-fills form fields', async () => {
    extractReceiptSpy.mockResolvedValue({
      merchant: 'YPF S.A.',
      purchase_date: '2026-11-20',
      receipt_number: '0004-00012345',
      total_amount: 87018.64,
      currency: 'ARS',
      suggested_concept: 'Combustible',
    });

    selectReceiptFile();
    await fixture.whenStable();

    expect(compressImageSpy).toHaveBeenCalledTimes(1);
    expect(extractReceiptSpy).toHaveBeenCalledWith(sampleCompressed.base64, 'image/jpeg');
    expect(component.expenseForm.getRawValue()).toEqual({
      payment_method: 'credit_card',
      merchant: 'YPF S.A.',
      concept: 'Combustible',
      purchase_date: '2026-11-20',
      total_amount: 87018.64,
      receipt_number: '0004-00012345',
    });
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('JPEG · 2 KB');
  });

  it('keeps photo ready and shows manual fallback alert when AI extraction fails', async () => {
    extractReceiptSpy.mockRejectedValue(new Error('AI timeout'));

    selectReceiptFile();
    await fixture.whenStable();

    const element = fixture.nativeElement as HTMLElement;
    const warningBanner = element.querySelector('.alert-warning');
    expect(warningBanner?.textContent).toContain('Completá el formulario manualmente');
    expect(element.textContent).toContain('JPEG · 2 KB');

    component.expenseForm.patchValue({
      merchant: 'Café Martínez',
      concept: 'Desayuno',
      purchase_date: '2026-11-22',
      total_amount: 4500,
    });

    const form = element.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createExpenseSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        merchant: 'Café Martínez',
        concept: 'Desayuno',
        total_amount: 4500,
        payment_method: 'credit_card',
      }),
      sampleCompressed.blob,
    );
    expect(element.querySelector('.alert-success')?.textContent).toContain(
      'Gasto guardado correctamente.',
    );
  });

  it('allows switching payment method to cash and saving an expense without a photo', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const cashButton = element.querySelectorAll('.segment-btn')[1] as HTMLButtonElement;
    cashButton.click();
    await fixture.whenStable();

    component.expenseForm.patchValue({
      merchant: 'Peaje Autopistas',
      concept: 'Peaje',
      purchase_date: '2026-11-22',
      total_amount: 1200.5,
      receipt_number: '0001-00009999',
    });

    const form = element.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createExpenseSpy).toHaveBeenCalledWith(
      {
        payment_method: 'cash',
        merchant: 'Peaje Autopistas',
        concept: 'Peaje',
        purchase_date: '2026-11-22',
        total_amount: 1200.5,
        currency: 'ARS',
        receipt_number: '0001-00009999',
      },
      undefined,
    );
    expect(component.expenseForm.controls.merchant.value).toBe('');
    expect(component.expenseForm.controls.payment_method.value).toBe('credit_card');
  });

  it('accepts a PDF receipt without calling compression, extracts with application/pdf, and saves original PDF', async () => {
    extractReceiptSpy.mockResolvedValue({
      merchant: 'Edesur S.A.',
      purchase_date: '2026-12-05',
      receipt_number: '0012-00008888',
      total_amount: 42300.5,
      currency: 'ARS',
      suggested_concept: 'Electricidad',
    });

    const element = fixture.nativeElement as HTMLElement;
    const galleryInput = element.querySelectorAll('input[type="file"]')[1] as HTMLInputElement;
    expect(galleryInput.getAttribute('accept')).toBe('image/*,application/pdf');
    expect(element.textContent).toContain('JPG, PNG, WebP o PDF (máx. 5 MB)');

    const pdfFile = new File(['%PDF-1.7 invoice'], 'factura-edesur.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(galleryInput, 'files', {
      value: [pdfFile],
      configurable: true,
    });
    galleryInput.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 25));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compressImageSpy).not.toHaveBeenCalled();
    expect(extractReceiptSpy).toHaveBeenCalledWith(expect.any(String), 'application/pdf');
    expect(element.querySelector('.pdf-preview-card')?.textContent).toContain('factura-edesur.pdf');
    expect(component.expenseForm.controls.merchant.value).toBe('Edesur S.A.');

    const form = element.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createExpenseSpy).toHaveBeenCalledTimes(1);
    const savedBlob = createExpenseSpy.mock.calls[0]?.[1];
    expect(savedBlob?.type).toBe('application/pdf');
  });

  it('keeps PDF attached with manual fallback alert on extraction failure and rejects oversized/invalid files', async () => {
    extractReceiptSpy.mockRejectedValue(new Error('PDF unreadable'));

    const element = fixture.nativeElement as HTMLElement;
    const galleryInput = element.querySelectorAll('input[type="file"]')[1] as HTMLInputElement;

    const oversizedPdf = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    Object.defineProperty(galleryInput, 'files', { value: [oversizedPdf], configurable: true });
    galleryInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(element.querySelector('.alert-error')?.textContent).toContain('5 MB');
    expect(element.querySelector('.pdf-preview-card')).toBeNull();

    const unsupported = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(galleryInput, 'files', { value: [unsupported], configurable: true });
    galleryInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(element.querySelector('.alert-error')?.textContent).toContain('Formato no admitido');

    const validPdf = new File(['%PDF-1.7 locked'], 'locked.pdf', { type: 'application/pdf' });
    Object.defineProperty(galleryInput, 'files', { value: [validPdf], configurable: true });
    galleryInput.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 25));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compressImageSpy).not.toHaveBeenCalled();
    expect(element.querySelector('.pdf-preview-card')?.textContent).toContain('locked.pdf');
    expect(element.querySelector('.alert-warning')?.textContent).toContain(
      'No se pudo leer automáticamente el PDF. Podés completar los datos manualmente y guardar el comprobante.',
    );
  });
});
