import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { PaymentMethod } from '../../core/models/expense.model';
import { ExpenseService } from '../../core/services/expense.service';
import {
  formatReceiptFileSize,
  MAX_RECEIPT_FILE_BYTES,
  PDF_MIME_TYPE,
  readBlobAsRawBase64,
  validateReceiptFile,
} from '../../core/utils/receipt-file';
import {
  CompressedReceiptImage,
  ImageCompressionService,
} from './services/image-compression.service';

interface AttachedPdfReceipt {
  readonly file: Blob;
  readonly name: string;
  readonly sizeBytes: number;
}

function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Mobile-first receipt capture page supporting camera photos, gallery images,
 * and original PDF invoices with AI extraction and manual fallback.
 */
@Component({
  selector: 'app-capture-page',
  imports: [ReactiveFormsModule],
  templateUrl: './capture-page.html',
  styleUrl: './capture-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CapturePage {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly imageCompressionService = inject(ImageCompressionService);
  private readonly expenseService = inject(ExpenseService);

  private activePreviewObjectUrl: string | null = null;
  private captureSequence = 0;

  readonly expenseForm = this.formBuilder.group({
    payment_method: this.formBuilder.control<PaymentMethod>('credit_card', [Validators.required]),
    merchant: ['', [Validators.required, Validators.maxLength(160)]],
    concept: ['', [Validators.required, Validators.maxLength(120)]],
    purchase_date: [getTodayLocalIsoDate(), [Validators.required]],
    total_amount: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    receipt_number: ['', [Validators.maxLength(64)]],
  });

  private readonly formEvents = toSignal(this.expenseForm.events, { initialValue: null });

  protected readonly previewUrl = signal<string | null>(null);
  protected readonly compressedImage = signal<CompressedReceiptImage | null>(null);
  protected readonly attachedPdf = signal<AttachedPdfReceipt | null>(null);
  protected readonly isCompressing = signal(false);
  protected readonly isAnalyzing = signal(false);
  protected readonly isSaving = signal(false);

  protected readonly successMessage = signal<string | null>(null);
  protected readonly warningMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isBusy = computed(
    () => this.isCompressing() || this.isAnalyzing() || this.isSaving(),
  );

  protected readonly compressedSizeLabel = computed(() => {
    const compressed = this.compressedImage();
    if (!compressed) {
      return null;
    }
    return `JPEG · ${formatReceiptFileSize(compressed.sizeBytes)}`;
  });

  protected readonly attachedPdfSizeLabel = computed(() => {
    const pdf = this.attachedPdf();
    if (!pdf) {
      return null;
    }
    return `PDF · ${formatReceiptFileSize(pdf.sizeBytes)}`;
  });

  protected readonly selectedPaymentMethod = computed<PaymentMethod>(() => {
    this.formEvents();
    return this.expenseForm.controls.payment_method.value;
  });

  protected readonly merchantError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.merchant;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'La razón social es obligatoria.'
      : 'La razón social supera el largo máximo permitido.';
  });

  protected readonly conceptError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.concept;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El concepto es obligatorio.'
      : 'El concepto supera el largo máximo permitido.';
  });

  protected readonly purchaseDateError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.purchase_date;
    if (!control.touched || control.valid) {
      return null;
    }
    return 'La fecha es obligatoria.';
  });

  protected readonly totalAmountError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.total_amount;
    if (!control.touched || control.valid) {
      return null;
    }
    if (control.hasError('required')) {
      return 'El importe es obligatorio.';
    }
    return 'Ingresá un importe mayor a cero.';
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.revokePreviewObjectUrl();
    });
  }

  protected selectPaymentMethod(method: PaymentMethod): void {
    this.expenseForm.controls.payment_method.setValue(method);
    this.expenseForm.controls.payment_method.markAsDirty();
  }

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }

    this.clearFeedback();

    const validation = validateReceiptFile(file, MAX_RECEIPT_FILE_BYTES);
    if (!validation.ok) {
      this.errorMessage.set(validation.error);
      return;
    }

    const sequence = ++this.captureSequence;
    this.compressedImage.set(null);
    this.attachedPdf.set(null);

    if (validation.kind === 'pdf') {
      await this.handlePdfFileSelected(file, sequence);
      return;
    }

    await this.handleImageFileSelected(file, sequence);
  }

  protected onRemoveAttachment(): void {
    this.captureSequence++;
    this.isCompressing.set(false);
    this.isAnalyzing.set(false);
    this.compressedImage.set(null);
    this.attachedPdf.set(null);
    this.setPreviewUrl(null);
    this.warningMessage.set(null);
  }

  protected async onSubmit(): Promise<void> {
    this.successMessage.set(null);
    this.errorMessage.set(null);
    this.expenseForm.markAllAsTouched();

    if (this.expenseForm.invalid || this.isBusy()) {
      return;
    }

    const raw = this.expenseForm.getRawValue();
    const parsedAmount = raw.total_amount === null ? NaN : Number(raw.total_amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return;
    }

    this.isSaving.set(true);

    try {
      const attachmentBlob = this.compressedImage()?.blob ?? this.attachedPdf()?.file;

      await this.expenseService.createExpense(
        {
          payment_method: raw.payment_method,
          merchant: raw.merchant,
          concept: raw.concept,
          purchase_date: raw.purchase_date,
          total_amount: parsedAmount,
          currency: 'ARS',
          receipt_number: raw.receipt_number.trim() || null,
        },
        attachmentBlob,
      );

      this.resetAfterSave();
      this.successMessage.set('Gasto guardado correctamente.');
    } catch (error: unknown) {
      this.errorMessage.set(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar el gasto. Intentá nuevamente.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  private async handlePdfFileSelected(file: File, sequence: number): Promise<void> {
    const normalizedPdfBlob =
      file.type.trim().toLowerCase() === PDF_MIME_TYPE
        ? file
        : new Blob([file], { type: PDF_MIME_TYPE });

    this.setPreviewUrl(null);
    this.attachedPdf.set({
      file: normalizedPdfBlob,
      name: file.name || 'comprobante.pdf',
      sizeBytes: file.size,
    });

    this.isAnalyzing.set(true);
    try {
      const base64 = await readBlobAsRawBase64(normalizedPdfBlob);
      const extracted = await this.expenseService.extractReceipt(base64, PDF_MIME_TYPE);

      if (sequence !== this.captureSequence) {
        return;
      }

      this.applyExtractedFields(extracted, true);
    } catch {
      if (sequence !== this.captureSequence) {
        return;
      }
      this.warningMessage.set(
        'No se pudo leer automáticamente el PDF. Podés completar los datos manualmente y guardar el comprobante.',
      );
    } finally {
      if (sequence === this.captureSequence) {
        this.isAnalyzing.set(false);
      }
    }
  }

  private async handleImageFileSelected(file: File, sequence: number): Promise<void> {
    this.setPreviewUrl(URL.createObjectURL(file));
    this.isCompressing.set(true);

    let compressed: CompressedReceiptImage;
    try {
      compressed = await this.imageCompressionService.compressImage(file);
    } catch (error: unknown) {
      if (sequence !== this.captureSequence) {
        return;
      }
      this.isCompressing.set(false);
      this.setPreviewUrl(null);
      this.errorMessage.set(
        error instanceof Error ? error.message : 'No se pudo procesar la imagen seleccionada.',
      );
      return;
    }

    if (sequence !== this.captureSequence) {
      return;
    }

    this.isCompressing.set(false);
    this.compressedImage.set(compressed);
    this.setPreviewUrl(URL.createObjectURL(compressed.blob));

    this.isAnalyzing.set(true);
    try {
      const extracted = await this.expenseService.extractReceipt(
        compressed.base64,
        compressed.mimeType,
      );

      if (sequence !== this.captureSequence) {
        return;
      }

      this.applyExtractedFields(extracted, false);
    } catch {
      if (sequence !== this.captureSequence) {
        return;
      }
      this.warningMessage.set(
        'No se pudieron extraer los datos automáticamente. Completá el formulario manualmente; la foto quedó lista para guardar.',
      );
    } finally {
      if (sequence === this.captureSequence) {
        this.isAnalyzing.set(false);
      }
    }
  }

  private applyExtractedFields(
    extracted: {
      readonly merchant: string | null;
      readonly suggested_concept: string | null;
      readonly purchase_date: string | null;
      readonly receipt_number: string | null;
      readonly total_amount: number | null;
    },
    isPdf: boolean,
  ): void {
    this.expenseForm.patchValue({
      merchant: extracted.merchant ?? '',
      concept: extracted.suggested_concept ?? '',
      purchase_date: extracted.purchase_date ?? getTodayLocalIsoDate(),
      receipt_number: extracted.receipt_number ?? '',
      total_amount: extracted.total_amount,
    });

    const hasMissingCoreFields =
      !extracted.merchant ||
      !extracted.suggested_concept ||
      !extracted.purchase_date ||
      extracted.total_amount === null;

    if (hasMissingCoreFields) {
      this.warningMessage.set(
        isPdf
          ? 'Algunos datos del PDF no pudieron leerse con claridad. Revisá y completá los campos manualmente.'
          : 'Algunos datos del comprobante no pudieron leerse con claridad. Revisá y completá los campos manualmente.',
      );
    }
  }

  private resetAfterSave(): void {
    this.captureSequence++;
    this.compressedImage.set(null);
    this.attachedPdf.set(null);
    this.setPreviewUrl(null);
    this.warningMessage.set(null);
    this.errorMessage.set(null);

    this.expenseForm.reset({
      payment_method: 'credit_card',
      merchant: '',
      concept: '',
      purchase_date: getTodayLocalIsoDate(),
      total_amount: null,
      receipt_number: '',
    });
  }

  private clearFeedback(): void {
    this.successMessage.set(null);
    this.warningMessage.set(null);
    this.errorMessage.set(null);
  }

  private setPreviewUrl(url: string | null): void {
    this.revokePreviewObjectUrl();
    this.activePreviewObjectUrl = url;
    this.previewUrl.set(url);
  }

  private revokePreviewObjectUrl(): void {
    if (this.activePreviewObjectUrl) {
      URL.revokeObjectURL(this.activePreviewObjectUrl);
      this.activePreviewObjectUrl = null;
    }
  }
}
