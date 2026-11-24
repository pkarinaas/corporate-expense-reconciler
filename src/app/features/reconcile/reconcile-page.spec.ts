import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  CreateStatementInput,
  CreditCardStatement,
  ExtractedStatementResponse,
} from '../../core/models/statement.model';
import { StatementService } from '../../core/services/statement.service';
import {
  CompressedReceiptImage,
  ImageCompressionService,
} from '../capture/services/image-compression.service';
import { ReconcilePage } from './reconcile-page';

describe('ReconcilePage', () => {
  let fixture: ComponentFixture<ReconcilePage>;

  let compressImageSpy: ReturnType<typeof vi.fn<(file: File) => Promise<CompressedReceiptImage>>>;
  let extractStatementSpy: ReturnType<
    typeof vi.fn<(fileBase64: string, mimeType: string) => Promise<ExtractedStatementResponse>>
  >;
  let saveStatementSpy: ReturnType<
    typeof vi.fn<(input: CreateStatementInput) => Promise<CreditCardStatement>>
  >;
  let getStatementsSpy: ReturnType<typeof vi.fn<() => Promise<CreditCardStatement[]>>>;
  let deleteStatementSpy: ReturnType<typeof vi.fn<(statementId: string) => Promise<void>>>;

  const sampleSavedStatement: CreditCardStatement = {
    id: 'stmt-1',
    user_id: 'user-1',
    billing_period: '2026-10',
    uploaded_at: '2026-10-25T10:00:00Z',
    status: 'pending',
    metadata: {
      statement_period_start: '2026-09-25',
      statement_period_end: '2026-10-24',
      closing_date: '2026-10-24',
      card_brand: 'Visa',
    },
    created_at: '2026-10-25T10:00:00Z',
    lines: [
      {
        id: 'line-1',
        user_id: 'user-1',
        statement_id: 'stmt-1',
        transaction_date: '2026-10-02',
        coupon_number: null,
        merchant_raw: 'YPF FULL',
        amount: 87018.64,
        matched_expense_id: null,
        match_confidence: 'unmatched',
        line_order: 0,
        metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
        created_at: '2026-10-25T10:00:00Z',
      },
    ],
  };

  const sampleCompressedImage: CompressedReceiptImage = {
    blob: new Blob(['jpeg-content'], { type: 'image/jpeg' }),
    base64: btoa('jpeg-content'),
    mimeType: 'image/jpeg',
    sizeBytes: 2048,
  };

  beforeEach(async () => {
    compressImageSpy = vi
      .fn<(file: File) => Promise<CompressedReceiptImage>>()
      .mockResolvedValue(sampleCompressedImage);

    extractStatementSpy = vi.fn<
      (fileBase64: string, mimeType: string) => Promise<ExtractedStatementResponse>
    >();

    saveStatementSpy = vi
      .fn<(input: CreateStatementInput) => Promise<CreditCardStatement>>()
      .mockResolvedValue(sampleSavedStatement);

    getStatementsSpy = vi.fn<() => Promise<CreditCardStatement[]>>().mockResolvedValue([]);

    deleteStatementSpy = vi
      .fn<(statementId: string) => Promise<void>>()
      .mockResolvedValue(undefined);

    const compressionMock: Pick<ImageCompressionService, 'compressImage'> = {
      compressImage: compressImageSpy,
    };

    const statementServiceMock: Pick<
      StatementService,
      'extractStatement' | 'saveStatement' | 'getStatements' | 'deleteStatement'
    > = {
      extractStatement: extractStatementSpy,
      saveStatement: saveStatementSpy,
      getStatements: getStatementsSpy,
      deleteStatement: deleteStatementSpy,
    };

    await TestBed.configureTestingModule({
      imports: [ReconcilePage],
      providers: [
        { provide: ImageCompressionService, useValue: compressionMock },
        { provide: StatementService, useValue: statementServiceMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReconcilePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function dispatchFile(file: File): void {
    const element = fixture.nativeElement as HTMLElement;
    const fileInput = element.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', {
      value: [file],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event('change'));
  }

  function clickButtonByText(text: string): void {
    const element = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(element.querySelectorAll('button'));
    const target = buttons.find((button) => button.textContent?.trim() === text);
    if (!target) {
      throw new Error(`Button "${text}" not found.`);
    }
    target.click();
  }

  it('rejects unsupported file formats and oversized PDFs without invoking AI extraction', async () => {
    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    dispatchFile(textFile);
    fixture.detectChanges();

    expect(extractStatementSpy).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Formato no admitido');

    const hugePdf = new File(['%PDF-1.4'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(hugePdf, 'size', { value: 11 * 1024 * 1024 });
    dispatchFile(hugePdf);
    fixture.detectChanges();

    expect(extractStatementSpy).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'El archivo PDF supera el tamaño máximo permitido de 10 MB.',
    );
  });

  it('compresses images, calls extractStatement, allows editing/adding/removing lines, and computes totals', async () => {
    extractStatementSpy.mockResolvedValue({
      statement_period_start: '2026-09-25',
      statement_period_end: '2026-10-24',
      closing_date: '2026-10-24',
      card_brand: 'Visa',
      items: [
        {
          transaction_date: '2026-10-02',
          merchant: 'YPF FULL',
          amount: 10000,
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-10-05',
          merchant: 'BONIFICACION',
          amount: -2500,
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-10-10',
          merchant: 'AWS CLOUD',
          amount: 20,
          currency: 'USD',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-10-24',
          merchant: 'IMPUESTO DE SELLOS',
          amount: 500,
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: true,
        },
      ],
    });

    const imageFile = new File(['img-data'], 'resumen.png', { type: 'image/png' });
    dispatchFile(imageFile);

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('YPF FULL');
    });

    expect(compressImageSpy).toHaveBeenCalledWith(imageFile);
    expect(extractStatementSpy).toHaveBeenCalledWith(sampleCompressedImage.base64, 'image/jpeg');

    const element = fixture.nativeElement as HTMLElement;
    // Total ARS: 10000 - 2500 + 500 = 8000 -> "$ 8.000,00"
    expect(element.textContent).toContain('$ 8.000,00');
    // Total USD: 20 -> "US$ 20,00"
    expect(element.textContent).toContain('US$ 20,00');
    // Fees ARS: "$ 500,00", Count: "4 líneas"
    expect(element.textContent).toContain('$ 500,00');
    expect(element.textContent).toContain('4 líneas');

    // Add a new line via modal
    clickButtonByText('+ Agregar consumo');
    fixture.detectChanges();

    const dateInput = element.querySelector('#line-transaction-date') as HTMLInputElement;
    const merchantInput = element.querySelector('#line-merchant') as HTMLInputElement;
    const amountInput = element.querySelector('#line-amount') as HTMLInputElement;

    dateInput.value = '2026-10-15';
    dateInput.dispatchEvent(new Event('input'));
    merchantInput.value = 'FARMACITY';
    merchantInput.dispatchEvent(new Event('input'));
    amountInput.value = '1500';
    amountInput.dispatchEvent(new Event('input'));

    const modalForm = element.querySelector('.line-form') as HTMLFormElement;
    modalForm.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(element.textContent).toContain('FARMACITY');
    expect(element.textContent).toContain('$ 9.500,00');
    expect(element.textContent).toContain('5 líneas');

    // Edit the first line
    const editButtons = Array.from(element.querySelectorAll('.draft-line-actions button')).filter(
      (btn) => btn.textContent?.trim() === 'Editar',
    ) as HTMLButtonElement[];
    editButtons[0].click();
    fixture.detectChanges();

    const editMerchant = element.querySelector('#line-merchant') as HTMLInputElement;
    editMerchant.value = 'YPF ACA';
    editMerchant.dispatchEvent(new Event('input'));
    (element.querySelector('.line-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(element.textContent).toContain('YPF ACA');

    // Remove the added FARMACITY line (index 4 -> delete button index 4)
    const deleteButtons = Array.from(element.querySelectorAll('.draft-line-actions button')).filter(
      (btn) => btn.textContent?.trim() === 'Eliminar',
    ) as HTMLButtonElement[];
    deleteButtons[4].click();
    fixture.detectChanges();

    expect(element.textContent).not.toContain('FARMACITY');
    expect(element.textContent).toContain('4 líneas');
  });

  it('activates non-blocking manual fallback when AI extraction fails and persists manually added lines', async () => {
    extractStatementSpy.mockRejectedValue(
      new Error('No se pudo analizar el resumen automáticamente.'),
    );

    const pdfFile = new File(['%PDF-1.4'], 'resumen.pdf', { type: 'application/pdf' });
    dispatchFile(pdfFile);

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        'No se pudo analizar el resumen automáticamente.',
      );
    });

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Revisión del resumen');

    clickButtonByText('+ Agregar consumo');
    fixture.detectChanges();

    const dateInput = element.querySelector('#line-transaction-date') as HTMLInputElement;
    const merchantInput = element.querySelector('#line-merchant') as HTMLInputElement;
    const amountInput = element.querySelector('#line-amount') as HTMLInputElement;

    dateInput.value = '2026-10-18';
    dateInput.dispatchEvent(new Event('input'));
    merchantInput.value = 'CABIFY';
    merchantInput.dispatchEvent(new Event('input'));
    amountInput.value = '4200';
    amountInput.dispatchEvent(new Event('input'));

    (element.querySelector('.line-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    clickButtonByText('Guardar resumen');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(saveStatementSpy).toHaveBeenCalledTimes(1);
    expect(element.textContent).toContain('Resumen guardado correctamente.');
    expect(element.textContent).toContain('Resumen Visa');
  });

  it('allows opening manual entry without uploading a file and deletes a saved statement after modal confirmation', async () => {
    getStatementsSpy.mockResolvedValue([sampleSavedStatement]);

    const localFixture = TestBed.createComponent(ReconcilePage);
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    const element = localFixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Resumen Visa');

    // Open manual mode
    const buttons = Array.from(element.querySelectorAll('button'));
    buttons.find((btn) => btn.textContent?.trim() === 'Cargar manualmente')?.click();
    localFixture.detectChanges();
    expect(element.textContent).toContain('Revisión del resumen');

    // Request delete of saved statement
    buttons
      .find((btn) => btn.textContent?.trim() === 'Eliminar')
      ?.click();
    localFixture.detectChanges();
    expect(element.textContent).toContain('Eliminar resumen');

    // Confirm delete inside modal
    const confirmBtn = Array.from(element.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Eliminar resumen',
    );
    confirmBtn?.click();
    await localFixture.whenStable();
    localFixture.detectChanges();

    expect(deleteStatementSpy).toHaveBeenCalledWith('stmt-1');
    expect(element.textContent).toContain('Resumen eliminado correctamente.');
  });

  it('preserves extracted dates, flags null dates without substituting today, and blocks saving until completed', async () => {
    extractStatementSpy.mockResolvedValue({
      statement_period_start: '2026-08-20',
      statement_period_end: '2026-08-21',
      closing_date: null,
      card_brand: 'Visa',
      items: [
        {
          transaction_date: '2026-08-20',
          merchant: 'ESTACION DE SERVICIO',
          amount: 45200,
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: null,
          merchant: 'LIBRERIA COMERCIAL',
          amount: 12350.5,
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
      ],
    });

    const imageFile = new File(['img-data'], 'resumen.png', { type: 'image/png' });
    dispatchFile(imageFile);

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('ESTACION DE SERVICIO');
    });

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('20/08/2026');
    expect(element.textContent).toContain('Falta fecha');
    expect(element.textContent).toContain(
      'Hay 1 consumo sin fecha. Editá la línea marcada para completarla antes de guardar.',
    );

    const saveButton = Array.from(element.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Guardar resumen',
    ) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    saveButton.click();
    expect(saveStatementSpy).not.toHaveBeenCalled();

    // Complete missing date via Edit modal on the second row
    const editButtons = Array.from(element.querySelectorAll('.draft-line-actions button')).filter(
      (btn) => btn.textContent?.trim() === 'Editar',
    ) as HTMLButtonElement[];
    editButtons[1].click();
    fixture.detectChanges();

    const modalDateInput = element.querySelector('#line-transaction-date') as HTMLInputElement;
    expect(modalDateInput.value).toBe('');
    modalDateInput.value = '2026-08-21';
    modalDateInput.dispatchEvent(new Event('input'));
    (element.querySelector('.line-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(element.textContent).toContain('21/08/2026');
    expect(element.textContent).not.toContain('Falta fecha');
    expect(saveButton.disabled).toBe(false);

    saveButton.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(saveStatementSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        card_brand: 'Visa',
        statement_period_start: '2026-08-20',
        statement_period_end: '2026-08-21',
        closing_date: null,
        items: [
          expect.objectContaining({
            transaction_date: '2026-08-20',
            merchant: 'ESTACION DE SERVICIO',
          }),
          expect.objectContaining({
            transaction_date: '2026-08-21',
            merchant: 'LIBRERIA COMERCIAL',
          }),
        ],
      }),
    );
  });
});
