import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { toCashFundImpact } from '../../../../core/models/petty-cash.model';
import {
  formatArsCurrency,
  formatIsoDateArg,
  formatSignedArsCurrency,
  getAdjustmentTypeLabel,
  PeriodReportMetrics,
} from '../../../../core/utils/excel-report-builder';

/**
 * Print-only A4 corporate summary view hidden on screen and displayed via @media print.
 */
@Component({
  selector: 'app-export-print-report',
  templateUrl: './export-print-report.html',
  styleUrl: './export-print-report.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportPrintReport {
  readonly fromDate = input.required<string>();
  readonly toDate = input.required<string>();
  readonly sector = input<string>('');
  readonly collaborator = input<string>('');
  readonly metrics = input.required<PeriodReportMetrics>();

  protected readonly formattedPeriod = computed(
    () => `${formatIsoDateArg(this.fromDate())} al ${formatIsoDateArg(this.toDate())}`,
  );

  protected readonly formattedGeneratedAt = computed(() => {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}`;
  });

  protected readonly displaySector = computed(() => this.sector().trim().toUpperCase() || '-');
  protected readonly displayCollaborator = computed(
    () => this.collaborator().trim() || 'Nombre y Apellido',
  );

  protected readonly creditRows = computed(() =>
    this.metrics().creditCardExpenses.map((item) => ({
      id: item.id,
      date: formatIsoDateArg(item.purchase_date),
      merchant: item.merchant,
      concept: item.concept,
      receipt: item.receipt_number ?? '-',
      status: item.status === 'matched' ? 'Conciliado' : 'Pendiente',
      amount: formatArsCurrency(item.total_amount),
    })),
  );

  protected readonly cashRows = computed(() =>
    this.metrics().cashExpenses.map((item) => ({
      id: item.id,
      date: formatIsoDateArg(item.purchase_date),
      merchant: item.merchant,
      concept: item.concept,
      receipt: item.receipt_number ?? '-',
      amount: formatArsCurrency(item.total_amount),
    })),
  );

  protected readonly adjustmentRows = computed(() =>
    this.metrics().sortedAdjustments.map((item) => ({
      id: item.id,
      date: formatIsoDateArg(item.adjustment_date),
      concept: item.concept,
      type: getAdjustmentTypeLabel(item.adjustment_type),
      amount: formatSignedArsCurrency(toCashFundImpact(item.amount)),
    })),
  );

  protected formatAmount(amount: number): string {
    return formatArsCurrency(amount);
  }
}
