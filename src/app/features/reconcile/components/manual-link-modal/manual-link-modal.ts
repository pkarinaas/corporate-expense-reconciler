import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Expense } from '../../../../core/models/expense.model';
import { StatementLine } from '../../../../core/models/statement.model';
import { MatchLinkPair } from '../../../../core/services/reconciliation.service';
import {
  calculateDateDiffDays,
  computeMerchantSimilarity,
} from '../../../../core/utils/reconciliation-matcher';
import {
  formatDisplayDate,
  formatStatementAmount,
  getLineCurrency,
} from '../../utils/statement-formatters';

interface CandidateView {
  readonly pair: MatchLinkPair;
  readonly merchant: string;
  readonly secondaryLabel: string;
  readonly formattedDate: string;
  readonly formattedAmount: string;
  readonly diffHint: string;
  readonly amountDiff: number;
  readonly dateDiff: number;
  readonly merchantScore: number;
}

function formatDiffHint(amountDiff: number, dateDiff: number): string {
  const amountLabel =
    amountDiff <= 0.01 ? 'Importe exacto' : `Dif. ${formatStatementAmount(amountDiff, 'ARS')}`;
  if (!Number.isFinite(dateDiff)) {
    return amountLabel;
  }
  const dateLabel =
    dateDiff === 0 ? 'mismo día' : dateDiff === 1 ? 'dif. 1 día' : `dif. ${dateDiff} días`;
  return `${amountLabel} · ${dateLabel}`;
}

/**
 * Modal dialog allowing manual 1-to-1 linking from a statement line or from a pending credit card expense.
 */
@Component({
  selector: 'app-manual-link-modal',
  templateUrl: './manual-link-modal.html',
  styleUrl: './manual-link-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ManualLinkModal {
  readonly statementLine = input<StatementLine | null>(null);
  readonly candidateExpenses = input<readonly Expense[]>([]);
  readonly expense = input<Expense | null>(null);
  readonly candidateLines = input<readonly StatementLine[]>([]);
  readonly isSubmitting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly linked = output<MatchLinkPair>();
  readonly closed = output<void>();

  protected readonly searchQuery = signal('');

  protected readonly targetSummary = computed(() => {
    const line = this.statementLine();
    if (line) {
      return {
        heading: 'Vincular consumo del resumen',
        title: line.merchant_raw,
        meta: `${formatDisplayDate(line.transaction_date)} · ${formatStatementAmount(
          line.amount,
          getLineCurrency(line),
        )}`,
      };
    }

    const exp = this.expense();
    if (exp) {
      return {
        heading: 'Vincular comprobante pendiente',
        title: exp.merchant,
        meta: `${exp.concept} · ${formatDisplayDate(exp.purchase_date)} · ${formatStatementAmount(
          exp.total_amount,
          exp.currency,
        )}`,
      };
    }

    return { heading: 'Vincular manualmente', title: '', meta: '' };
  });

  protected readonly sortedCandidates = computed<readonly CandidateView[]>(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const line = this.statementLine();
    const exp = this.expense();

    let views: CandidateView[] = [];

    if (line) {
      views = this.candidateExpenses()
        .filter((candidate) => {
          if (!query) {
            return true;
          }
          return (
            candidate.merchant.toLowerCase().includes(query) ||
            candidate.concept.toLowerCase().includes(query) ||
            (candidate.receipt_number ?? '').toLowerCase().includes(query)
          );
        })
        .map((candidate) => {
          const amountDiff = Math.round(Math.abs(line.amount - candidate.total_amount) * 100) / 100;
          const dateDiff =
            calculateDateDiffDays(line.transaction_date, candidate.purchase_date) ?? 9999;
          const merchantScore = computeMerchantSimilarity(line.merchant_raw, candidate.merchant);
          return {
            pair: { statementLineId: line.id, expenseId: candidate.id },
            merchant: candidate.merchant,
            secondaryLabel: candidate.concept,
            formattedDate: formatDisplayDate(candidate.purchase_date),
            formattedAmount: formatStatementAmount(candidate.total_amount, candidate.currency),
            diffHint: formatDiffHint(amountDiff, dateDiff),
            amountDiff,
            dateDiff,
            merchantScore,
          };
        });
    } else if (exp) {
      views = this.candidateLines()
        .filter((candidate) => {
          if (!query) {
            return true;
          }
          return candidate.merchant_raw.toLowerCase().includes(query);
        })
        .map((candidate) => {
          const amountDiff = Math.round(Math.abs(candidate.amount - exp.total_amount) * 100) / 100;
          const dateDiff =
            calculateDateDiffDays(candidate.transaction_date, exp.purchase_date) ?? 9999;
          const merchantScore = computeMerchantSimilarity(candidate.merchant_raw, exp.merchant);
          return {
            pair: { statementLineId: candidate.id, expenseId: exp.id },
            merchant: candidate.merchant_raw,
            secondaryLabel: 'Línea del resumen',
            formattedDate: formatDisplayDate(candidate.transaction_date),
            formattedAmount: formatStatementAmount(candidate.amount, getLineCurrency(candidate)),
            diffHint: formatDiffHint(amountDiff, dateDiff),
            amountDiff,
            dateDiff,
            merchantScore,
          };
        });
    }

    return views.sort((a, b) => {
      if (a.amountDiff !== b.amountDiff) {
        return a.amountDiff - b.amountDiff;
      }
      if (a.dateDiff !== b.dateDiff) {
        return a.dateDiff - b.dateDiff;
      }
      return b.merchantScore - a.merchantScore;
    });
  });

  protected onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  protected onSelectCandidate(pair: MatchLinkPair): void {
    if (!this.isSubmitting()) {
      this.linked.emit(pair);
    }
  }

  protected onClose(): void {
    if (!this.isSubmitting()) {
      this.closed.emit();
    }
  }
}
