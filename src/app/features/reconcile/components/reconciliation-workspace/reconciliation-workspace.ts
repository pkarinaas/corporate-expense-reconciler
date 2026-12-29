import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CreateExpenseInput, Expense } from '../../../../core/models/expense.model';
import {
  CreditCardStatement,
  StatementLine,
  StatementStatus,
} from '../../../../core/models/statement.model';
import {
  MatchLinkPair,
  ReconciliationService,
} from '../../../../core/services/reconciliation.service';
import {
  calculateReconciliationDateWindow,
  findStatementMatches,
  MatchReasonCode,
  MatchSuggestion,
} from '../../../../core/utils/reconciliation-matcher';
import {
  formatDisplayDate,
  formatStatementAmount,
  formatStatementDateSummary,
  formatStatementTitle,
  getLineCurrency,
  getLineInstallment,
  isLineFeeOrTax,
} from '../../utils/statement-formatters';
import { BulkUnlinkModal } from '../bulk-unlink-modal/bulk-unlink-modal';
import { CreateExpenseFromLineModal } from '../create-expense-from-line-modal/create-expense-from-line-modal';
import { ManualLinkModal } from '../manual-link-modal/manual-link-modal';

export type ReconciliationTab = 'unmatched' | 'matched' | 'pending_expenses' | 'fees';

interface SuggestionView {
  readonly suggestion: MatchSuggestion;
  readonly key: string;
  readonly line: StatementLine;
  readonly expense: Expense;
  readonly formattedLineDate: string;
  readonly formattedLineAmount: string;
  readonly formattedExpenseDate: string;
  readonly formattedExpenseAmount: string;
  readonly confidenceLabel: string;
  readonly reasonLabel: string;
}

interface StatementLineCardView {
  readonly line: StatementLine;
  readonly formattedDate: string;
  readonly formattedAmount: string;
  readonly installment: string | null;
  readonly isNegative: boolean;
}

interface MatchedPairView {
  readonly line: StatementLine;
  readonly formattedLineDate: string;
  readonly formattedLineAmount: string;
  readonly expense: Expense | null;
  readonly formattedExpenseDate: string;
  readonly formattedExpenseAmount: string;
}

interface PendingExpenseView {
  readonly expense: Expense;
  readonly formattedDate: string;
  readonly formattedAmount: string;
}

const REASON_LABELS: Readonly<Record<MatchReasonCode, string>> = {
  exact_amount_and_date: 'Importe y fecha exactos',
  exact_amount_and_merchant: 'Importe exacto y comercio similar',
  exact_amount_close_date: 'Importe exacto y fecha cercana',
  close_amount_and_date: 'Importe y fecha cercanos',
};

function makeSuggestionKey(statementLineId: string, expenseId: string): string {
  return `${statementLineId}:${expenseId}`;
}

function mapReasonLabel(suggestion: MatchSuggestion): string {
  if (suggestion.reasonCode === 'exact_amount_and_date') {
    return REASON_LABELS.exact_amount_and_date;
  }
  const base = REASON_LABELS[suggestion.reasonCode];
  return suggestion.dateDiffDays === 0 ? base : `${base} (${suggestion.dateDiffDays}d)`;
}

function deriveStatementStatus(lines: readonly StatementLine[]): StatementStatus {
  const reconcilable = lines.filter((line) => !isLineFeeOrTax(line));
  if (reconcilable.length === 0) {
    return 'pending';
  }
  const matchedCount = reconcilable.filter((line) => line.matched_expense_id !== null).length;
  if (matchedCount === 0) {
    return 'pending';
  }
  return matchedCount === reconcilable.length ? 'reconciled' : 'in_progress';
}

/**
 * Interactive workspace for reconciling a saved credit card statement against credit card expenses.
 */
@Component({
  selector: 'app-reconciliation-workspace',
  imports: [BulkUnlinkModal, ManualLinkModal, CreateExpenseFromLineModal],
  templateUrl: './reconciliation-workspace.html',
  styleUrl: './reconciliation-workspace.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReconciliationWorkspace {
  private readonly reconciliationService = inject(ReconciliationService);

  readonly statement = input.required<CreditCardStatement>();

  readonly closed = output<void>();
  readonly statementUpdated = output<CreditCardStatement>();

  private loadedStatementId: string | null = null;
  private loadSequence = 0;

  protected readonly lines = signal<StatementLine[]>([]);
  protected readonly expenses = signal<Expense[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly isBusyAction = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly successMessage = signal<string | null>(null);

  protected readonly activeTab = signal<ReconciliationTab>('unmatched');
  protected readonly ignoredSuggestionKeys = signal<ReadonlySet<string>>(new Set());

  protected readonly linkingLine = signal<StatementLine | null>(null);
  protected readonly linkingExpense = signal<Expense | null>(null);
  protected readonly creatingExpenseForLine = signal<StatementLine | null>(null);
  protected readonly showBulkUnlinkModal = signal(false);
  protected readonly modalError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const current = this.statement();
      if (current.id !== this.loadedStatementId) {
        this.loadedStatementId = current.id;
        untracked(() => {
          this.lines.set([...current.lines]);
          this.ignoredSuggestionKeys.set(new Set());
          this.activeTab.set('unmatched');
          this.showBulkUnlinkModal.set(false);
          this.actionError.set(null);
          this.successMessage.set(null);
          void this.loadCandidateExpenses(current);
        });
      }
    });
  }

  protected readonly statementTitle = computed(() => formatStatementTitle(this.statement()));
  protected readonly statementDateSummary = computed(() =>
    formatStatementDateSummary(this.statement()),
  );

  protected readonly expenseMap = computed(() => {
    const map = new Map<string, Expense>();
    for (const exp of this.expenses()) {
      map.set(exp.id, exp);
    }
    return map;
  });

  protected readonly reconcilableLines = computed(() =>
    this.lines().filter((line) => !isLineFeeOrTax(line)),
  );

  protected readonly feeLines = computed(() => this.lines().filter((line) => isLineFeeOrTax(line)));

  protected readonly matchedLines = computed(() =>
    this.reconcilableLines().filter((line) => line.matched_expense_id !== null),
  );

  protected readonly unmatchedLines = computed(() =>
    this.reconcilableLines().filter((line) => line.matched_expense_id === null),
  );

  protected readonly pendingExpenses = computed(() => {
    const linkedIds = new Set<string>();
    for (const line of this.lines()) {
      if (line.matched_expense_id) {
        linkedIds.add(line.matched_expense_id);
      }
    }
    return this.expenses().filter(
      (exp) =>
        exp.payment_method === 'credit_card' && exp.status !== 'matched' && !linkedIds.has(exp.id),
    );
  });

  protected readonly visibleSuggestions = computed<readonly SuggestionView[]>(() => {
    const ignored = this.ignoredSuggestionKeys();
    const rawSuggestions = findStatementMatches(this.lines(), this.expenses());
    const lineById = new Map(this.lines().map((line) => [line.id, line]));
    const expMap = this.expenseMap();
    const views: SuggestionView[] = [];

    for (const suggestion of rawSuggestions) {
      const key = makeSuggestionKey(suggestion.statementLineId, suggestion.expenseId);
      if (ignored.has(key)) {
        continue;
      }
      const line = lineById.get(suggestion.statementLineId);
      const expense = expMap.get(suggestion.expenseId);
      if (!line || !expense) {
        continue;
      }

      views.push({
        suggestion,
        key,
        line,
        expense,
        formattedLineDate: formatDisplayDate(line.transaction_date),
        formattedLineAmount: formatStatementAmount(line.amount, getLineCurrency(line)),
        formattedExpenseDate: formatDisplayDate(expense.purchase_date),
        formattedExpenseAmount: formatStatementAmount(expense.total_amount, expense.currency),
        confidenceLabel: suggestion.confidence === 'high' ? 'Alta' : 'Media',
        reasonLabel: mapReasonLabel(suggestion),
      });
    }

    return views;
  });

  protected readonly highConfidenceSuggestions = computed(() =>
    this.visibleSuggestions().filter((item) => item.suggestion.confidence === 'high'),
  );

  protected readonly progress = computed(() => {
    const total = this.reconcilableLines().length;
    const matched = this.matchedLines().length;
    const percent = total === 0 ? 0 : Math.round((matched / total) * 100);
    return {
      matchedCount: matched,
      totalCount: total,
      percent,
      label: `${matched}/${total} conciliados (${percent}%)`,
    };
  });

  protected readonly unmatchedLineViews = computed<readonly StatementLineCardView[]>(() =>
    this.unmatchedLines().map((line) => ({
      line,
      formattedDate: formatDisplayDate(line.transaction_date),
      formattedAmount: formatStatementAmount(line.amount, getLineCurrency(line)),
      installment: getLineInstallment(line),
      isNegative: line.amount < 0,
    })),
  );

  protected readonly feeLineViews = computed<readonly StatementLineCardView[]>(() =>
    this.feeLines().map((line) => ({
      line,
      formattedDate: formatDisplayDate(line.transaction_date),
      formattedAmount: formatStatementAmount(line.amount, getLineCurrency(line)),
      installment: getLineInstallment(line),
      isNegative: line.amount < 0,
    })),
  );

  protected readonly matchedPairViews = computed<readonly MatchedPairView[]>(() => {
    const expMap = this.expenseMap();
    return this.matchedLines().map((line) => {
      const expense = line.matched_expense_id ? (expMap.get(line.matched_expense_id) ?? null) : null;
      return {
        line,
        formattedLineDate: formatDisplayDate(line.transaction_date),
        formattedLineAmount: formatStatementAmount(line.amount, getLineCurrency(line)),
        expense,
        formattedExpenseDate: expense ? formatDisplayDate(expense.purchase_date) : '',
        formattedExpenseAmount: expense
          ? formatStatementAmount(expense.total_amount, expense.currency)
          : '',
      };
    });
  });

  protected readonly pendingExpenseViews = computed<readonly PendingExpenseView[]>(() =>
    this.pendingExpenses().map((expense) => ({
      expense,
      formattedDate: formatDisplayDate(expense.purchase_date),
      formattedAmount: formatStatementAmount(expense.total_amount, expense.currency),
    })),
  );

  protected goBack(): void {
    this.closed.emit();
  }

  protected selectTab(tab: ReconciliationTab): void {
    this.activeTab.set(tab);
  }

  protected refreshSuggestions(): void {
    this.ignoredSuggestionKeys.set(new Set());
    this.successMessage.set(null);
    this.actionError.set(null);
    void this.loadCandidateExpenses({ ...this.statement(), lines: this.lines() });
  }

  protected ignoreSuggestion(key: string): void {
    this.ignoredSuggestionKeys.update((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });
  }

  protected async acceptSuggestion(pair: MatchLinkPair): Promise<void> {
    if (this.isBusyAction()) {
      return;
    }

    this.clearActionMessages();
    this.isBusyAction.set(true);

    try {
      await this.reconciliationService.linkLineToExpense(pair.statementLineId, pair.expenseId);
      this.applyLinksLocally([pair]);
      this.successMessage.set('Consumo conciliado correctamente.');
    } catch (error: unknown) {
      this.actionError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo vincular el consumo con el gasto.',
      );
    } finally {
      this.isBusyAction.set(false);
    }
  }

  protected async confirmHighConfidenceSuggestions(): Promise<void> {
    const highConfidence = this.highConfidenceSuggestions();
    if (highConfidence.length === 0 || this.isBusyAction()) {
      return;
    }

    const pairs: MatchLinkPair[] = highConfidence.map((item) => ({
      statementLineId: item.suggestion.statementLineId,
      expenseId: item.suggestion.expenseId,
    }));

    this.clearActionMessages();
    this.isBusyAction.set(true);

    try {
      await this.reconciliationService.applyMatches(pairs);
      this.applyLinksLocally(pairs);
      this.successMessage.set(
        pairs.length === 1
          ? 'Se confirmó 1 coincidencia automáticamente.'
          : `Se confirmaron ${pairs.length} coincidencias automáticamente.`,
      );
    } catch (error: unknown) {
      this.actionError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron confirmar todas las coincidencias. Intentá nuevamente.',
      );
      void this.loadCandidateExpenses({ ...this.statement(), lines: this.lines() });
    } finally {
      this.isBusyAction.set(false);
    }
  }

  protected openLinkModalForLine(line: StatementLine): void {
    this.modalError.set(null);
    this.linkingExpense.set(null);
    this.linkingLine.set(line);
  }

  protected openLinkModalForExpense(expense: Expense): void {
    this.modalError.set(null);
    this.linkingLine.set(null);
    this.linkingExpense.set(expense);
  }

  protected closeLinkModal(): void {
    this.linkingLine.set(null);
    this.linkingExpense.set(null);
    this.modalError.set(null);
  }

  protected async onManualLinked(pair: MatchLinkPair): Promise<void> {
    if (this.isBusyAction()) {
      return;
    }

    this.clearActionMessages();
    this.modalError.set(null);
    this.isBusyAction.set(true);

    try {
      await this.reconciliationService.linkLineToExpense(pair.statementLineId, pair.expenseId);
      this.applyLinksLocally([pair]);
      this.closeLinkModal();
      this.successMessage.set('Consumo conciliado manualmente.');
    } catch (error: unknown) {
      this.modalError.set(
        error instanceof Error ? error.message : 'No se pudo completar la vinculación.',
      );
    } finally {
      this.isBusyAction.set(false);
    }
  }

  protected openCreateExpenseModal(line: StatementLine): void {
    this.modalError.set(null);
    this.creatingExpenseForLine.set(line);
  }

  protected closeCreateExpenseModal(): void {
    this.creatingExpenseForLine.set(null);
    this.modalError.set(null);
  }

  protected async onCreateExpenseSubmitted(input: CreateExpenseInput): Promise<void> {
    const targetLine = this.creatingExpenseForLine();
    if (!targetLine || this.isBusyAction()) {
      return;
    }

    this.clearActionMessages();
    this.modalError.set(null);
    this.isBusyAction.set(true);

    try {
      const created = await this.reconciliationService.createExpenseFromStatementLine(
        targetLine.id,
        input,
      );
      this.expenses.update((items) => [created, ...items]);
      this.applyLinksLocally([{ statementLineId: targetLine.id, expenseId: created.id }]);
      this.closeCreateExpenseModal();
      this.successMessage.set('Gasto cargado y conciliado correctamente.');
    } catch (error: unknown) {
      this.modalError.set(
        error instanceof Error ? error.message : 'No se pudo crear el gasto faltante.',
      );
    } finally {
      this.isBusyAction.set(false);
    }
  }

  protected openBulkUnlinkModal(): void {
    if (this.matchedLines().length === 0 || this.isBusyAction()) {
      return;
    }
    this.showBulkUnlinkModal.set(true);
  }

  protected closeBulkUnlinkModal(): void {
    if (!this.isBusyAction()) {
      this.showBulkUnlinkModal.set(false);
    }
  }

  protected async confirmBulkUnlink(): Promise<void> {
    if (this.isBusyAction()) {
      return;
    }

    const statementId = this.statement().id;
    const pairs: MatchLinkPair[] = this.matchedLines()
      .filter((line) => line.statement_id === statementId && line.matched_expense_id !== null)
      .map((line) => ({
        statementLineId: line.id,
        expenseId: line.matched_expense_id as string,
      }));

    if (pairs.length === 0) {
      this.showBulkUnlinkModal.set(false);
      return;
    }

    this.clearActionMessages();
    this.isBusyAction.set(true);

    try {
      const result = await this.reconciliationService.unlinkStatementLines(statementId, pairs);
      const unlinkedLineIds = new Set(result.unlinkedPairs.map((pair) => pair.statementLineId));
      const unlinkedExpenseIds = new Set(result.unlinkedPairs.map((pair) => pair.expenseId));

      if (result.unlinkedPairs.length > 0) {
        this.lines.update((items) =>
          items.map((item) =>
            unlinkedLineIds.has(item.id)
              ? { ...item, matched_expense_id: null, match_confidence: 'unmatched' }
              : item,
          ),
        );
        this.expenses.update((items) =>
          items.map((exp) =>
            unlinkedExpenseIds.has(exp.id) ? { ...exp, status: 'pending' } : exp,
          ),
        );
        this.ignoredSuggestionKeys.set(new Set());
        this.syncStatementUpdate();
      }

      this.showBulkUnlinkModal.set(false);

      if (result.failedPairs.length === 0) {
        this.successMessage.set(
          result.unlinkedPairs.length === 1
            ? 'Se desvinculó 1 movimiento.'
            : `Se desvincularon ${result.unlinkedPairs.length} movimientos.`,
        );
      } else if (result.unlinkedPairs.length > 0) {
        const unlinkedLabel =
          result.unlinkedPairs.length === 1
            ? 'Se desvinculó 1 movimiento'
            : `Se desvincularon ${result.unlinkedPairs.length} movimientos`;
        this.actionError.set(
          `${unlinkedLabel}, pero no se pudieron desvincular ${result.failedPairs.length}. Intentá nuevamente.`,
        );
      } else {
        this.actionError.set('No se pudieron desvincular los movimientos. Intentá nuevamente.');
      }
    } catch (error: unknown) {
      this.showBulkUnlinkModal.set(false);
      this.actionError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron desvincular los movimientos. Intentá nuevamente.',
      );
    } finally {
      this.isBusyAction.set(false);
    }
  }

  protected async unlinkMatchedLine(line: StatementLine): Promise<void> {
    const expenseId = line.matched_expense_id;
    if (!expenseId || this.isBusyAction()) {
      return;
    }

    this.clearActionMessages();
    this.isBusyAction.set(true);

    try {
      await this.reconciliationService.unlinkLineFromExpense(line.id, expenseId);
      this.lines.update((items) =>
        items.map((item) =>
          item.id === line.id
            ? { ...item, matched_expense_id: null, match_confidence: 'unmatched' }
            : item,
        ),
      );
      this.expenses.update((items) =>
        items.map((exp) => (exp.id === expenseId ? { ...exp, status: 'pending' } : exp)),
      );
      this.syncStatementUpdate();
      this.successMessage.set('Vínculo eliminado correctamente.');
    } catch (error: unknown) {
      this.actionError.set(
        error instanceof Error ? error.message : 'No se pudo desvincular el consumo.',
      );
    } finally {
      this.isBusyAction.set(false);
    }
  }

  private applyLinksLocally(pairs: readonly MatchLinkPair[]): void {
    const lineToExpense = new Map(pairs.map((p) => [p.statementLineId, p.expenseId]));
    const matchedExpenseIds = new Set(pairs.map((p) => p.expenseId));

    this.lines.update((items) =>
      items.map((line) => {
        const matchedId = lineToExpense.get(line.id);
        return matchedId
          ? { ...line, matched_expense_id: matchedId, match_confidence: 'matched' }
          : line;
      }),
    );

    this.expenses.update((items) =>
      items.map((exp) => (matchedExpenseIds.has(exp.id) ? { ...exp, status: 'matched' } : exp)),
    );

    this.syncStatementUpdate();
  }

  private syncStatementUpdate(): void {
    const currentLines = this.lines();
    const nextStatus = deriveStatementStatus(currentLines);
    const updatedStatement: CreditCardStatement = {
      ...this.statement(),
      status: nextStatus,
      lines: currentLines,
    };

    this.statementUpdated.emit(updatedStatement);
    void this.reconciliationService.updateStatementStatus(updatedStatement.id, nextStatus);
  }

  private clearActionMessages(): void {
    this.actionError.set(null);
    this.successMessage.set(null);
  }

  private async loadCandidateExpenses(statement: CreditCardStatement): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const window = calculateReconciliationDateWindow(statement);
      const candidates = await this.reconciliationService.getCandidateCreditCardExpenses(
        window.fromDate,
        window.toDate,
      );

      const candidateIds = new Set(candidates.map((exp) => exp.id));
      const missingLinkedIds = statement.lines
        .map((line) => line.matched_expense_id)
        .filter((id): id is string => typeof id === 'string' && !candidateIds.has(id));

      const linkedExtras =
        missingLinkedIds.length > 0
          ? await this.reconciliationService.getExpensesByIds(missingLinkedIds)
          : [];

      if (sequence !== this.loadSequence) {
        return;
      }

      this.expenses.set([...candidates, ...linkedExtras]);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los gastos para conciliar.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
