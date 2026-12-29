import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { Expense } from '../../core/models/expense.model';
import { PettyCashAdjustment } from '../../core/models/petty-cash.model';
import { ExportReportService } from '../../core/services/export-report.service';
import {
  calculatePeriodReportMetrics,
  formatArsCurrency,
  getCurrentMonthDateRange,
} from '../../core/utils/excel-report-builder';
import { ExportPreviewSection } from './components/export-preview-section/export-preview-section';
import { ExportPrintReport } from './components/export-print-report/export-print-report';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STORAGE_KEY_SECTOR = 'cer_export_sector';
const STORAGE_KEY_COLLABORATOR = 'cer_export_collaborator';

function readStorageValue(key: string): string {
  try {
    return globalThis.localStorage?.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorageValue(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted-environment errors gracefully.
  }
}

/**
 * Mobile-first page for reviewing consolidated period totals and exporting multi-sheet Excel reports.
 */
@Component({
  selector: 'app-export-page',
  imports: [ExportPreviewSection, ExportPrintReport],
  templateUrl: './export-page.html',
  styleUrl: './export-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportPage implements OnInit {
  private readonly exportReportService = inject(ExportReportService);

  private loadSequence = 0;
  private readonly initialRange = getCurrentMonthDateRange();

  protected readonly fromDate = signal<string>(this.initialRange.fromDate);
  protected readonly toDate = signal<string>(this.initialRange.toDate);
  protected readonly sector = signal<string>(readStorageValue(STORAGE_KEY_SECTOR));
  protected readonly collaborator = signal<string>(readStorageValue(STORAGE_KEY_COLLABORATOR));
  protected readonly expenses = signal<Expense[]>([]);
  protected readonly pettyCashAdjustments = signal<PettyCashAdjustment[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isExporting = signal<boolean>(false);
  protected readonly exportError = signal<string | null>(null);
  protected readonly exportSuccessMessage = signal<string | null>(null);
  protected readonly exportNoticeMessage = signal<string | null>(null);

  protected readonly dateRangeError = computed<string | null>(() => {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to)) {
      return null;
    }
    return from > to ? "La fecha 'Desde' no puede ser posterior a 'Hasta'." : null;
  });

  protected readonly metrics = computed(() =>
    calculatePeriodReportMetrics(this.expenses(), this.pettyCashAdjustments()),
  );

  protected readonly canExport = computed(
    () =>
      !this.isLoading() &&
      !this.isExporting() &&
      this.dateRangeError() === null &&
      this.metrics().hasAnyData,
  );

  protected readonly formattedGrandTotal = computed(() =>
    formatArsCurrency(this.metrics().grandTotalExpenses),
  );

  protected readonly formattedCreditCardTotal = computed(() =>
    formatArsCurrency(this.metrics().creditCardTotal),
  );

  protected readonly formattedCashTotal = computed(() =>
    formatArsCurrency(this.metrics().cashTotal),
  );

  protected readonly formattedAdjustmentsTotal = computed(() =>
    formatArsCurrency(this.metrics().pettyCashAdjustmentsTotal),
  );

  protected readonly formattedBalance = computed(() =>
    formatArsCurrency(this.metrics().pettyCashBalance),
  );

  protected readonly creditCardSubtitle = computed(() => {
    const m = this.metrics();
    return `${m.creditCardMatchedCount}/${m.creditCardCount} conciliados`;
  });

  protected readonly cashSubtitle = computed(() => {
    const count = this.metrics().cashCount;
    return count === 1 ? '1 comprobante' : `${count} comprobantes`;
  });

  protected readonly pendingWarningMessage = computed<string | null>(() => {
    if (this.isLoading() || this.loadError() !== null) {
      return null;
    }
    const pending = this.metrics().creditCardPendingCount;
    if (pending === 0) {
      return null;
    }
    return pending === 1
      ? 'Hay 1 gasto de tarjeta sin conciliar en este período.'
      : `Hay ${pending} gastos de tarjeta sin conciliar en este período.`;
  });

  ngOnInit(): void {
    void this.loadPeriod(this.fromDate(), this.toDate());
  }

  protected onFromDateChange(event: Event): void {
    this.fromDate.set((event.target as HTMLInputElement).value.trim());
    this.clearExportFeedback();
    this.handleDateRangeChange();
  }

  protected onToDateChange(event: Event): void {
    this.toDate.set((event.target as HTMLInputElement).value.trim());
    this.clearExportFeedback();
    this.handleDateRangeChange();
  }

  protected onSectorInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.sector.set(value);
    writeStorageValue(STORAGE_KEY_SECTOR, value);
    this.clearExportFeedback();
  }

  protected onCollaboratorInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.collaborator.set(value);
    writeStorageValue(STORAGE_KEY_COLLABORATOR, value);
    this.clearExportFeedback();
  }

  protected retryLoad(): void {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to) || from > to) {
      return;
    }
    void this.loadPeriod(from, to);
  }

  protected async onDownloadExcel(): Promise<void> {
    if (!this.canExport()) {
      return;
    }

    this.clearExportFeedback();
    this.isExporting.set(true);

    try {
      const result = await this.exportReportService.downloadExcelReport({
        fromDate: this.fromDate(),
        toDate: this.toDate(),
        sector: this.sector(),
        collaborator: this.collaborator(),
        expenses: this.expenses(),
        pettyCashAdjustments: this.pettyCashAdjustments(),
      });
      this.exportSuccessMessage.set(`Archivo generado: ${result.fileName}`);
      this.exportNoticeMessage.set(
        this.buildDownloadNotice(
          result.embeddedCount,
          result.pdfCount,
          result.missingCount,
          result.failedCount,
        ),
      );
    } catch (error: unknown) {
      this.exportError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo generar el archivo Excel. Intentá nuevamente.',
      );
    } finally {
      this.isExporting.set(false);
    }
  }

  protected onPrint(): void {
    if (!this.canExport()) {
      return;
    }
    globalThis.window?.print();
  }

  private buildDownloadNotice(
    embeddedCount: number,
    pdfCount: number,
    missingCount: number,
    failedCount: number,
  ): string | null {
    if (pdfCount === 0 && missingCount === 0 && failedCount === 0) {
      return null;
    }

    const parts: string[] = [];
    parts.push(
      embeddedCount === 1
        ? 'Excel descargado con 1 comprobante.'
        : `Excel descargado con ${embeddedCount} comprobantes.`,
    );

    if (pdfCount > 0) {
      parts.push(
        pdfCount === 1
          ? '1 comprobante PDF se descargó por separado.'
          : `${pdfCount} comprobantes PDF se descargaron por separado.`,
      );
    }

    if (missingCount > 0) {
      parts.push(
        missingCount === 1
          ? '1 gasto no tenía imagen adjunta.'
          : `${missingCount} gastos no tenían imagen adjunta.`,
      );
    }

    if (failedCount > 0) {
      parts.push(
        failedCount === 1
          ? '1 comprobante no pudo descargarse.'
          : `${failedCount} comprobantes no pudieron descargarse.`,
      );
    }

    return parts.join(' ');
  }

  private clearExportFeedback(): void {
    this.exportError.set(null);
    this.exportSuccessMessage.set(null);
    this.exportNoticeMessage.set(null);
  }

  private handleDateRangeChange(): void {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to)) {
      return;
    }

    if (from > to) {
      this.loadSequence++;
      this.isLoading.set(false);
      return;
    }

    void this.loadPeriod(from, to);
  }

  private async loadPeriod(fromDate: string, toDate: string): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const data = await this.exportReportService.loadPeriodData(fromDate, toDate);
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set(data.expenses);
      this.pettyCashAdjustments.set(data.pettyCashAdjustments);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set([]);
      this.pettyCashAdjustments.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los datos del período seleccionado.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
