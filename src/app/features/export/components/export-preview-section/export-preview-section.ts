import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Expense } from '../../../../core/models/expense.model';
import {
  PettyCashAdjustment,
  toCashFundImpact,
} from '../../../../core/models/petty-cash.model';
import {
  formatArsCurrency,
  formatIsoDateArg,
  formatSignedArsCurrency,
  getAdjustmentTypeLabel,
} from '../../../../core/utils/excel-report-builder';

export type ExportPreviewTab = 'credit_card' | 'cash' | 'petty_cash';

interface PreviewExpenseRow {
  readonly id: string;
  readonly dateLabel: string;
  readonly merchant: string;
  readonly concept: string;
  readonly receiptNumber: string;
  readonly isMatched: boolean;
  readonly statusLabel: 'Conciliado' | 'Pendiente';
  readonly formattedAmount: string;
}

interface PreviewAdjustmentRow {
  readonly id: string;
  readonly dateLabel: string;
  readonly concept: string;
  readonly typeLabel: string;
  readonly isPositiveOrZero: boolean;
  readonly formattedImpact: string;
}

/**
 * Presentational preview section displaying credit card, cash, and petty cash records before export.
 */
@Component({
  selector: 'app-export-preview-section',
  templateUrl: './export-preview-section.html',
  styleUrl: './export-preview-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportPreviewSection {
  readonly creditCardExpenses = input.required<readonly Expense[]>();
  readonly cashExpenses = input.required<readonly Expense[]>();
  readonly pettyCashAdjustments = input.required<readonly PettyCashAdjustment[]>();
  readonly isLoading = input<boolean>(false);
  readonly loadError = input<string | null>(null);

  readonly retryRequested = output<void>();

  protected readonly activeTab = signal<ExportPreviewTab>('credit_card');

  protected readonly creditCardRows = computed<readonly PreviewExpenseRow[]>(() =>
    this.creditCardExpenses().map((expense) => ({
      id: expense.id,
      dateLabel: formatIsoDateArg(expense.purchase_date),
      merchant: expense.merchant,
      concept: expense.concept,
      receiptNumber: expense.receipt_number ?? '-',
      isMatched: expense.status === 'matched',
      statusLabel: expense.status === 'matched' ? 'Conciliado' : 'Pendiente',
      formattedAmount: formatArsCurrency(expense.total_amount),
    })),
  );

  protected readonly cashRows = computed<readonly PreviewExpenseRow[]>(() =>
    this.cashExpenses().map((expense) => ({
      id: expense.id,
      dateLabel: formatIsoDateArg(expense.purchase_date),
      merchant: expense.merchant,
      concept: expense.concept,
      receiptNumber: expense.receipt_number ?? '-',
      isMatched: false,
      statusLabel: 'Pendiente',
      formattedAmount: formatArsCurrency(expense.total_amount),
    })),
  );

  protected readonly adjustmentRows = computed<readonly PreviewAdjustmentRow[]>(() =>
    this.pettyCashAdjustments().map((adjustment) => {
      const impact = toCashFundImpact(adjustment.amount);
      return {
        id: adjustment.id,
        dateLabel: formatIsoDateArg(adjustment.adjustment_date),
        concept: adjustment.concept,
        typeLabel: getAdjustmentTypeLabel(adjustment.adjustment_type),
        isPositiveOrZero: impact >= 0,
        formattedImpact: formatSignedArsCurrency(impact),
      };
    }),
  );

  protected selectTab(tab: ExportPreviewTab): void {
    this.activeTab.set(tab);
  }

  protected onRetry(): void {
    this.retryRequested.emit();
  }
}
