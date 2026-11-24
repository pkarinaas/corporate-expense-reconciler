import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  CreditCardStatement,
  EditableStatementLine,
  ExtractedStatementResponse,
} from '../../core/models/statement.model';
import { StatementService } from '../../core/services/statement.service';
import { ImageCompressionService } from '../capture/services/image-compression.service';
import { ReconciliationWorkspace } from './components/reconciliation-workspace/reconciliation-workspace';
import { SavedStatementsSection } from './components/saved-statements-section/saved-statements-section';
import { StatementDeleteModal } from './components/statement-delete-modal/statement-delete-modal';
import {
  StatementLineDraftPayload,
  StatementLineModal,
} from './components/statement-line-modal/statement-line-modal';
import {
  calculateStatementTotals,
  formatDisplayDate,
  formatStatementAmount,
  formatStatementDateSummary,
  getTodayLocalIsoDate,
  MAX_STATEMENT_FILE_BYTES,
  readFileAsRawBase64,
  resolveStatementFileMimeType,
} from './utils/statement-formatters';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface DraftStatementLineView {
  readonly line: EditableStatementLine;
  readonly formattedDate: string;
  readonly formattedAmount: string;
  readonly isNegative: boolean;
  readonly hasMissingDate: boolean;
}

/**
 * Smart container page for uploading, reviewing, editing, persisting, and managing credit card statements.
 */
@Component({
  selector: 'app-reconcile-page',
  imports: [
    ReactiveFormsModule,
    StatementLineModal,
    StatementDeleteModal,
    SavedStatementsSection,
    ReconciliationWorkspace,
  ],
  templateUrl: './reconcile-page.html',
  styleUrl: './reconcile-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReconcilePage implements OnInit {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly imageCompressionService = inject(ImageCompressionService);
  private readonly statementService = inject(StatementService);

  private processSequence = 0;
  private loadSequence = 0;

  readonly metadataForm = this.formBuilder.group({
    card_brand: ['', [Validators.maxLength(60)]],
    closing_date: [''],
    statement_period_start: [''],
    statement_period_end: [''],
  });

  protected readonly isReviewActive = signal(false);
  protected readonly isProcessingFile = signal(false);
  protected readonly processingStatusLabel = signal('Procesando resumen...');
  protected readonly selectedFileName = signal<string | null>(null);
  protected readonly draftLines = signal<EditableStatementLine[]>([]);
  protected readonly isSaving = signal(false);

  protected readonly successMessage = signal<string | null>(null);
  protected readonly warningMessage = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isLineModalOpen = signal(false);
  protected readonly editingLine = signal<EditableStatementLine | null>(null);

  protected readonly statements = signal<CreditCardStatement[]>([]);
  protected readonly isLoadingStatements = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly deletingStatement = signal<CreditCardStatement | null>(null);
  protected readonly isDeleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly activeReconcileStatementId = signal<string | null>(null);
  protected readonly activeReconcileStatement = computed<CreditCardStatement | null>(() => {
    const activeId = this.activeReconcileStatementId();
    if (!activeId) {
      return null;
    }
    return this.statements().find((statement) => statement.id === activeId) ?? null;
  });

  protected readonly reviewSummary = computed(() => calculateStatementTotals(this.draftLines()));

  protected readonly missingDateCount = computed(
    () =>
      this.draftLines().filter((line) => !ISO_DATE_PATTERN.test(line.transaction_date.trim()))
        .length,
  );

  protected readonly hasMissingDates = computed(() => this.missingDateCount() > 0);

  protected readonly draftLineViews = computed<readonly DraftStatementLineView[]>(() =>
    this.draftLines().map((line) => {
      const hasMissingDate = !ISO_DATE_PATTERN.test(line.transaction_date.trim());
      return {
        line,
        formattedDate: hasMissingDate ? '' : formatDisplayDate(line.transaction_date),
        formattedAmount: formatStatementAmount(line.amount, line.currency),
        isNegative: line.amount < 0,
        hasMissingDate,
      };
    }),
  );

  protected readonly canSave = computed(
    () =>
      !this.isProcessingFile() &&
      !this.isSaving() &&
      this.draftLines().length > 0 &&
      !this.hasMissingDates(),
  );

  protected readonly defaultLineDate = computed(
    () =>
      this.metadataForm.controls.closing_date.value.trim() ||
      this.metadataForm.controls.statement_period_end.value.trim() ||
      getTodayLocalIsoDate(),
  );

  protected readonly deletingSummaryLabel = computed(() => {
    const target = this.deletingStatement();
    return target ? formatStatementDateSummary(target) : '';
  });

  ngOnInit(): void {
    void this.loadSavedStatements();
  }

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }

    this.clearFeedback();

    if (file.size <= 0) {
      this.errorMessage.set('El archivo seleccionado está vacío.');
      return;
    }

    const mimeType = resolveStatementFileMimeType(file);
    if (!mimeType) {
      this.errorMessage.set(
        'Formato no admitido. Seleccioná un archivo PDF o imagen JPG, PNG o WebP.',
      );
      return;
    }

    if (mimeType === 'application/pdf' && file.size > MAX_STATEMENT_FILE_BYTES) {
      this.errorMessage.set('El archivo PDF supera el tamaño máximo permitido de 10 MB.');
      return;
    }

    const sequence = ++this.processSequence;
    this.selectedFileName.set(file.name);
    this.draftLines.set([]);
    this.resetMetadataForm();
    this.isReviewActive.set(true);
    this.isProcessingFile.set(true);

    try {
      let payloadBase64: string;
      let payloadMimeType: string;

      if (mimeType === 'application/pdf') {
        this.processingStatusLabel.set('Leyendo PDF y extrayendo consumos con IA...');
        payloadBase64 = await readFileAsRawBase64(file);
        payloadMimeType = 'application/pdf';
      } else {
        this.processingStatusLabel.set('Optimizando imagen...');
        const compressed = await this.imageCompressionService.compressImage(file);
        if (sequence !== this.processSequence) {
          return;
        }
        if (compressed.sizeBytes > MAX_STATEMENT_FILE_BYTES) {
          throw new Error('La imagen procesada supera el límite de 10 MB.');
        }
        payloadBase64 = compressed.base64;
        payloadMimeType = compressed.mimeType;
        this.processingStatusLabel.set('Extrayendo consumos del resumen con IA...');
      }

      const extracted = await this.statementService.extractStatement(
        payloadBase64,
        payloadMimeType,
      );

      if (sequence !== this.processSequence) {
        return;
      }

      this.applyExtractedStatement(extracted);
    } catch (error: unknown) {
      if (sequence !== this.processSequence) {
        return;
      }

      this.warningMessage.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron extraer los consumos automáticamente. Podés cargar los datos manualmente.',
      );
    } finally {
      if (sequence === this.processSequence) {
        this.isProcessingFile.set(false);
      }
    }
  }

  protected startManualEntry(): void {
    this.processSequence++;
    this.clearFeedback();
    this.selectedFileName.set(null);
    this.isProcessingFile.set(false);
    this.draftLines.set([]);
    this.resetMetadataForm();
    this.isReviewActive.set(true);
  }

  protected openAddLineModal(): void {
    this.editingLine.set(null);
    this.isLineModalOpen.set(true);
  }

  protected openEditLineModal(line: EditableStatementLine): void {
    this.editingLine.set(line);
    this.isLineModalOpen.set(true);
  }

  protected closeLineModal(): void {
    this.isLineModalOpen.set(false);
    this.editingLine.set(null);
  }

  protected onLineModalSaved(payload: StatementLineDraftPayload): void {
    const editingTarget = this.editingLine();
    if (editingTarget) {
      this.draftLines.update((items) =>
        items.map((item) =>
          item.localId === editingTarget.localId ? { ...payload, localId: item.localId } : item,
        ),
      );
    } else {
      const nextLine: EditableStatementLine = {
        ...payload,
        localId: crypto.randomUUID(),
      };
      this.draftLines.update((items) => [...items, nextLine]);
    }

    this.closeLineModal();
  }

  protected removeDraftLine(localId: string): void {
    this.draftLines.update((items) => items.filter((item) => item.localId !== localId));
  }

  protected discardReview(): void {
    this.processSequence++;
    this.isProcessingFile.set(false);
    this.isReviewActive.set(false);
    this.selectedFileName.set(null);
    this.draftLines.set([]);
    this.resetMetadataForm();
    this.warningMessage.set(null);
    this.errorMessage.set(null);
  }

  protected async saveStatement(): Promise<void> {
    if (!this.canSave()) {
      return;
    }

    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.isSaving.set(true);

    const metadata = this.metadataForm.getRawValue();

    try {
      const created = await this.statementService.saveStatement({
        card_brand: metadata.card_brand.trim() || null,
        closing_date: metadata.closing_date.trim() || null,
        statement_period_start: metadata.statement_period_start.trim() || null,
        statement_period_end: metadata.statement_period_end.trim() || null,
        items: this.draftLines().map((line) => ({
          transaction_date: line.transaction_date,
          merchant: line.merchant,
          amount: line.amount,
          currency: line.currency,
          installment: line.installment,
          is_fee_or_tax: line.is_fee_or_tax,
        })),
      });

      this.statements.update((items) => [created, ...items]);
      this.discardReview();
      this.successMessage.set('Resumen guardado correctamente.');
    } catch (error: unknown) {
      this.errorMessage.set(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar el resumen. Intentá nuevamente.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  protected retryLoadStatements(): void {
    void this.loadSavedStatements();
  }

  protected openReconciliationWorkspace(statement: CreditCardStatement): void {
    this.clearFeedback();
    this.activeReconcileStatementId.set(statement.id);
  }

  protected closeReconciliationWorkspace(): void {
    this.activeReconcileStatementId.set(null);
  }

  protected onStatementUpdated(updated: CreditCardStatement): void {
    this.statements.update((items) =>
      items.map((item) => (item.id === updated.id ? updated : item)),
    );
  }

  protected openDeleteModal(statement: CreditCardStatement): void {
    this.successMessage.set(null);
    this.deleteError.set(null);
    this.deletingStatement.set(statement);
  }

  protected closeDeleteModal(): void {
    this.deletingStatement.set(null);
    this.deleteError.set(null);
  }

  protected async confirmDeleteStatement(): Promise<void> {
    const target = this.deletingStatement();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.deleteError.set(null);

    try {
      await this.statementService.deleteStatement(target.id);
      this.statements.update((items) => items.filter((item) => item.id !== target.id));
      this.deletingStatement.set(null);
      this.successMessage.set('Resumen eliminado correctamente.');
    } catch (error: unknown) {
      this.deleteError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar el resumen. Intentá nuevamente.',
      );
    } finally {
      this.isDeleting.set(false);
    }
  }

  private applyExtractedStatement(extracted: ExtractedStatementResponse): void {
    this.metadataForm.reset({
      card_brand: extracted.card_brand ?? '',
      closing_date: extracted.closing_date ?? '',
      statement_period_start: extracted.statement_period_start ?? '',
      statement_period_end: extracted.statement_period_end ?? '',
    });

    const lines: EditableStatementLine[] = extracted.items.map((item) => {
      const rawDate = item.transaction_date?.trim() ?? '';
      return {
        localId: crypto.randomUUID(),
        transaction_date: ISO_DATE_PATTERN.test(rawDate) ? rawDate : '',
        merchant: item.merchant,
        amount: item.amount,
        currency: item.currency || 'ARS',
        installment: item.installment,
        is_fee_or_tax: item.is_fee_or_tax,
      };
    });

    this.draftLines.set(lines);

    if (lines.length === 0) {
      this.warningMessage.set(
        'No se detectaron consumos en el archivo. Podés revisar los datos y agregar líneas manualmente.',
      );
    }
  }

  private resetMetadataForm(): void {
    this.metadataForm.reset({
      card_brand: '',
      closing_date: '',
      statement_period_start: '',
      statement_period_end: '',
    });
  }

  private clearFeedback(): void {
    this.successMessage.set(null);
    this.warningMessage.set(null);
    this.errorMessage.set(null);
  }

  private async loadSavedStatements(): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoadingStatements.set(true);
    this.loadError.set(null);

    try {
      const items = await this.statementService.getStatements();
      if (sequence !== this.loadSequence) {
        return;
      }
      this.statements.set(items);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.statements.set([]);
      this.loadError.set(
        error instanceof Error ? error.message : 'No se pudieron cargar los resúmenes importados.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoadingStatements.set(false);
      }
    }
  }
}
