import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Expense,
  ExpenseStatus,
  PaymentMethod,
  UpdateExpenseInput,
} from '../../core/models/expense.model';
import { ExpenseService } from '../../core/services/expense.service';
import { isPdfReceiptPath } from '../../core/utils/receipt-file';
import { ExpenseDeleteModal } from '../../shared/components/expense-delete-modal/expense-delete-modal';
import { ExpenseEditModal } from '../../shared/components/expense-edit-modal/expense-edit-modal';
import { PettyCashSection } from './components/petty-cash-section/petty-cash-section';
import { ReceiptViewerModalComponent } from '../../shared/components/receipt-viewer-modal/receipt-viewer-modal.component';
import {
  formatArsCurrency,
  formatDisplayDate,
  getCurrentMonthDateRange,
  getExpenseStatusLabel,
  getPaymentMethodLabel,
} from './utils/expense-formatters';

export type PaymentFilter = 'all' | PaymentMethod;
export type ExpensesViewTab = 'expenses' | 'petty_cash';

export interface ExpenseListItemView {
  readonly expense: Expense;
  readonly formattedAmount: string;
  readonly formattedDate: string;
  readonly paymentLabel: string;
  readonly statusLabel: string;
  readonly statusClass: string;
  readonly hasReceipt: boolean;
  readonly isPdfReceipt: boolean;
}

export interface ExpensesSummary {
  readonly totalAmount: number;
  readonly creditCardAmount: number;
  readonly cashAmount: number;
  readonly count: number;
  readonly formattedTotal: string;
  readonly formattedCreditCard: string;
  readonly formattedCash: string;
  readonly countLabel: string;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SIGNED_URL_CACHE_TTL_MS = 240_000;

function getStatusBadgeClass(status: ExpenseStatus): string {
  switch (status) {
    case 'matched':
      return 'badge-status-matched';
    case 'unmatched':
      return 'badge-status-unmatched';
    case 'review_required':
    case 'pending':
    default:
      return 'badge-status-pending';
  }
}

function sortExpensesDescending(items: readonly Expense[]): Expense[] {
  return [...items].sort((a, b) => {
    const dateDiff = b.purchase_date.localeCompare(a.purchase_date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Smart container page for listing, filtering, previewing, editing, and deleting expenses by date range.
 */
@Component({
  selector: 'app-expenses-page',
  imports: [
    RouterLink,
    ReceiptViewerModalComponent,
    ExpenseEditModal,
    ExpenseDeleteModal,
    PettyCashSection,
  ],
  templateUrl: './expenses-page.html',
  styleUrl: './expenses-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpensesPage implements OnInit {
  private readonly expenseService = inject(ExpenseService);

  private loadSequence = 0;
  private previewSequence = 0;
  private readonly signedUrlCache = new Map<
    string,
    { readonly url: string; readonly expiresAt: number }
  >();

  private readonly initialRange = getCurrentMonthDateRange();

  protected readonly activeTab = signal<ExpensesViewTab>('expenses');
  protected readonly fromDate = signal<string>(this.initialRange.fromDate);
  protected readonly toDate = signal<string>(this.initialRange.toDate);
  protected readonly selectedPaymentFilter = signal<PaymentFilter>('all');
  protected readonly searchQuery = signal<string>('');
  protected readonly expenses = signal<Expense[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly successMessage = signal<string | null>(null);

  protected readonly previewExpense = signal<Expense | null>(null);
  protected readonly previewUrl = signal<string | null>(null);
  protected readonly isLoadingPreview = signal<boolean>(false);
  protected readonly previewError = signal<string | null>(null);

  protected readonly editingExpense = signal<Expense | null>(null);
  protected readonly isUpdating = signal<boolean>(false);
  protected readonly editError = signal<string | null>(null);

  protected readonly deletingExpense = signal<Expense | null>(null);
  protected readonly isDeleting = signal<boolean>(false);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly dateRangeError = computed<string | null>(() => {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to)) {
      return null;
    }
    return from > to ? "La fecha 'Desde' no puede ser posterior a 'Hasta'." : null;
  });

  protected readonly filteredExpenses = computed<Expense[]>(() => {
    const methodFilter = this.selectedPaymentFilter();
    const query = this.searchQuery().trim().toLowerCase();

    return this.expenses().filter((expense) => {
      if (methodFilter !== 'all' && expense.payment_method !== methodFilter) {
        return false;
      }

      if (!query) {
        return true;
      }

      const merchantMatch = expense.merchant.toLowerCase().includes(query);
      const conceptMatch = expense.concept.toLowerCase().includes(query);
      const receiptMatch = (expense.receipt_number ?? '').toLowerCase().includes(query);
      return merchantMatch || conceptMatch || receiptMatch;
    });
  });

  protected readonly filteredItems = computed<ExpenseListItemView[]>(() =>
    this.filteredExpenses().map((expense) => ({
      expense,
      formattedAmount: formatArsCurrency(expense.total_amount),
      formattedDate: formatDisplayDate(expense.purchase_date),
      paymentLabel: getPaymentMethodLabel(expense.payment_method),
      statusLabel: getExpenseStatusLabel(expense.status),
      statusClass: getStatusBadgeClass(expense.status),
      hasReceipt: Boolean(expense.receipt_storage_path?.trim()),
      isPdfReceipt: isPdfReceiptPath(expense.receipt_storage_path),
    })),
  );

  protected readonly previewSubtitle = computed<string | null>(() => {
    const target = this.previewExpense();
    if (!target) {
      return null;
    }

    const parts = [
      formatDisplayDate(target.purchase_date),
      target.concept.trim(),
      getPaymentMethodLabel(target.payment_method),
    ].filter((part) => part.length > 0);

    return parts.join(' · ') || null;
  });

  protected readonly previewAmount = computed<string | null>(() => {
    const target = this.previewExpense();
    return target ? formatArsCurrency(target.total_amount) : null;
  });

  protected readonly summary = computed<ExpensesSummary>(() => {
    let totalAmount = 0;
    let creditCardAmount = 0;
    let cashAmount = 0;
    const filtered = this.filteredExpenses();

    for (const expense of filtered) {
      totalAmount += expense.total_amount;
      if (expense.payment_method === 'credit_card') {
        creditCardAmount += expense.total_amount;
      } else {
        cashAmount += expense.total_amount;
      }
    }

    const count = filtered.length;
    return {
      totalAmount,
      creditCardAmount,
      cashAmount,
      count,
      formattedTotal: formatArsCurrency(totalAmount),
      formattedCreditCard: formatArsCurrency(creditCardAmount),
      formattedCash: formatArsCurrency(cashAmount),
      countLabel: count === 1 ? '1 comprobante' : `${count} comprobantes`,
    };
  });

  protected readonly hasActiveFilters = computed(
    () => this.selectedPaymentFilter() !== 'all' || this.searchQuery().trim().length > 0,
  );

  protected readonly deletingFormattedAmount = computed(() => {
    const target = this.deletingExpense();
    return target ? formatArsCurrency(target.total_amount) : '';
  });

  protected readonly totalCashExpensesInRange = computed(() => {
    let total = 0;
    for (const expense of this.expenses()) {
      if (expense.payment_method === 'cash') {
        total += expense.total_amount;
      }
    }
    return Math.round(total * 100) / 100;
  });

  ngOnInit(): void {
    void this.loadExpensesForRange(this.fromDate(), this.toDate());
  }

  protected selectTab(tab: ExpensesViewTab): void {
    this.activeTab.set(tab);
  }

  protected onFromDateChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value.trim();
    this.fromDate.set(value);
    this.successMessage.set(null);
    this.handleDateRangeChange();
  }

  protected onToDateChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value.trim();
    this.toDate.set(value);
    this.successMessage.set(null);
    this.handleDateRangeChange();
  }

  protected onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  protected selectPaymentFilter(filter: PaymentFilter): void {
    this.selectedPaymentFilter.set(filter);
  }

  protected clearFilters(): void {
    this.selectedPaymentFilter.set('all');
    this.searchQuery.set('');
  }

  protected retryLoad(): void {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to) || from > to) {
      return;
    }
    void this.loadExpensesForRange(from, to);
  }

  protected async openReceiptPreview(expense: Expense, forceRefresh = false): Promise<void> {
    const storagePath = expense.receipt_storage_path?.trim();
    if (!storagePath) {
      return;
    }

    const sequence = ++this.previewSequence;
    this.previewExpense.set(expense);
    this.previewUrl.set(null);
    this.previewError.set(null);

    if (!forceRefresh) {
      const cached = this.signedUrlCache.get(storagePath);
      if (cached && cached.expiresAt > Date.now()) {
        this.isLoadingPreview.set(false);
        this.previewUrl.set(cached.url);
        return;
      }
    }

    this.isLoadingPreview.set(true);

    try {
      const signedUrl = await this.expenseService.getReceiptSignedUrl(storagePath);
      if (sequence !== this.previewSequence) {
        return;
      }
      this.signedUrlCache.set(storagePath, {
        url: signedUrl,
        expiresAt: Date.now() + SIGNED_URL_CACHE_TTL_MS,
      });
      this.previewUrl.set(signedUrl);
    } catch (error: unknown) {
      if (sequence !== this.previewSequence) {
        return;
      }
      this.previewError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo obtener la imagen del comprobante.',
      );
    } finally {
      if (sequence === this.previewSequence) {
        this.isLoadingPreview.set(false);
      }
    }
  }

  protected retryReceiptPreview(): void {
    const target = this.previewExpense();
    const storagePath = target?.receipt_storage_path?.trim();
    if (!target || !storagePath) {
      return;
    }

    this.signedUrlCache.delete(storagePath);
    void this.openReceiptPreview(target, true);
  }

  protected closeReceiptPreview(): void {
    this.previewSequence++;
    this.previewExpense.set(null);
    this.previewUrl.set(null);
    this.previewError.set(null);
    this.isLoadingPreview.set(false);
  }

  protected openEditModal(expense: Expense): void {
    this.successMessage.set(null);
    this.editError.set(null);
    this.editingExpense.set(expense);
  }

  protected closeEditModal(): void {
    this.editingExpense.set(null);
    this.editError.set(null);
  }

  protected async saveExpenseEdit(input: UpdateExpenseInput): Promise<void> {
    const target = this.editingExpense();
    if (!target || this.isUpdating()) {
      return;
    }

    this.isUpdating.set(true);
    this.editError.set(null);

    try {
      const updated = await this.expenseService.updateExpense(target.id, input);
      const rangeStart = this.fromDate();
      const rangeEnd = this.toDate();
      const isWithinActiveRange =
        updated.purchase_date >= rangeStart && updated.purchase_date <= rangeEnd;

      this.expenses.update((items) => {
        const remaining = items.filter((item) => item.id !== updated.id);
        if (!isWithinActiveRange) {
          return remaining;
        }
        return sortExpensesDescending([...remaining, updated]);
      });

      this.editingExpense.set(null);
      this.successMessage.set('Gasto actualizado correctamente.');
    } catch (error: unknown) {
      this.editError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar el gasto. Intentá nuevamente.',
      );
    } finally {
      this.isUpdating.set(false);
    }
  }

  protected openDeleteModal(expense: Expense): void {
    this.successMessage.set(null);
    this.deleteError.set(null);
    this.deletingExpense.set(expense);
  }

  protected closeDeleteModal(): void {
    this.deletingExpense.set(null);
    this.deleteError.set(null);
  }

  protected async confirmDeleteExpense(): Promise<void> {
    const target = this.deletingExpense();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.deleteError.set(null);

    try {
      await this.expenseService.deleteExpense(target);
      const storagePath = target.receipt_storage_path?.trim();
      if (storagePath) {
        this.signedUrlCache.delete(storagePath);
      }
      this.expenses.update((items) => items.filter((item) => item.id !== target.id));
      this.deletingExpense.set(null);
      this.successMessage.set('Gasto eliminado correctamente.');
    } catch (error: unknown) {
      this.deleteError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar el gasto. Intentá nuevamente.',
      );
    } finally {
      this.isDeleting.set(false);
    }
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

    void this.loadExpensesForRange(from, to);
  }

  private async loadExpensesForRange(fromDate: string, toDate: string): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const items = await this.expenseService.getExpensesByDateRange(fromDate, toDate);
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set(items);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los gastos del rango seleccionado.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
