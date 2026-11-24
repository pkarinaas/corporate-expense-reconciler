import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CreditCardStatement, StatementLine } from '../../../../core/models/statement.model';
import {
  calculateStatementTotals,
  formatDisplayDate,
  formatStatementAmount,
  formatStatementDateSummary,
  formatStatementTitle,
  getLineCurrency,
  getLineInstallment,
  isLineFeeOrTax,
} from '../../utils/statement-formatters';

interface SavedStatementLineView {
  readonly line: StatementLine;
  readonly formattedDate: string;
  readonly formattedAmount: string;
  readonly installment: string | null;
  readonly isFeeOrTax: boolean;
  readonly isNegative: boolean;
}

interface SavedStatementCardView {
  readonly statement: CreditCardStatement;
  readonly title: string;
  readonly dateSummary: string;
  readonly countLabel: string;
  readonly progressLabel: string;
  readonly isReconciled: boolean;
  readonly formattedTotalArs: string;
  readonly formattedTotalUsd: string | null;
  readonly isExpanded: boolean;
  readonly lines: readonly SavedStatementLineView[];
}

/**
 * Presentational section displaying imported credit card statements with expand/collapse and delete actions.
 */
@Component({
  selector: 'app-saved-statements-section',
  templateUrl: './saved-statements-section.html',
  styleUrl: './saved-statements-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedStatementsSection {
  readonly statements = input.required<readonly CreditCardStatement[]>();
  readonly isLoading = input<boolean>(false);
  readonly loadError = input<string | null>(null);

  readonly retryRequested = output<void>();
  readonly reconcileRequested = output<CreditCardStatement>();
  readonly deleteRequested = output<CreditCardStatement>();

  private readonly expandedStatementIds = signal<ReadonlySet<string>>(new Set());

  protected readonly statementViews = computed<readonly SavedStatementCardView[]>(() => {
    const expanded = this.expandedStatementIds();
    return this.statements().map((statement) => {
      const totals = calculateStatementTotals(statement.lines);
      const reconcilableLines = statement.lines.filter((line) => !isLineFeeOrTax(line));
      const matchedCount = reconcilableLines.filter(
        (line) => line.matched_expense_id !== null,
      ).length;
      const lineViews: SavedStatementLineView[] = statement.lines.map((line) => {
        const currency = getLineCurrency(line);
        return {
          line,
          formattedDate: formatDisplayDate(line.transaction_date),
          formattedAmount: formatStatementAmount(line.amount, currency),
          installment: getLineInstallment(line),
          isFeeOrTax: isLineFeeOrTax(line),
          isNegative: line.amount < 0,
        };
      });

      return {
        statement,
        title: formatStatementTitle(statement),
        dateSummary: formatStatementDateSummary(statement),
        countLabel: totals.countLabel,
        progressLabel: `${matchedCount}/${reconcilableLines.length} conciliados`,
        isReconciled:
          reconcilableLines.length > 0 && matchedCount === reconcilableLines.length,
        formattedTotalArs: totals.formattedTotalArs,
        formattedTotalUsd: totals.hasUsd ? totals.formattedTotalUsd : null,
        isExpanded: expanded.has(statement.id),
        lines: lineViews,
      };
    });
  });

  protected toggleExpanded(statementId: string): void {
    this.expandedStatementIds.update((current) => {
      const next = new Set(current);
      if (next.has(statementId)) {
        next.delete(statementId);
      } else {
        next.add(statementId);
      }
      return next;
    });
  }

  protected onRetry(): void {
    this.retryRequested.emit();
  }

  protected onReconcile(statement: CreditCardStatement): void {
    this.reconcileRequested.emit(statement);
  }

  protected onDelete(statement: CreditCardStatement): void {
    this.deleteRequested.emit(statement);
  }
}
