import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Expense, ExpenseStatus, UpdateExpenseInput } from '../../core/models/expense.model';
import { ExpenseService } from '../../core/services/expense.service';
import { TicketsService } from '../../core/services/tickets.service';
import { isPdfReceiptPath } from '../../core/utils/receipt-file';
import { ExpenseDeleteModal } from '../../shared/components/expense-delete-modal/expense-delete-modal';
import { ExpenseEditModal } from '../../shared/components/expense-edit-modal/expense-edit-modal';
import { ReceiptViewerModalComponent } from '../../shared/components/receipt-viewer-modal/receipt-viewer-modal.component';
import {
  formatTicketArsCurrency,
  formatTicketCountLabel,
  formatTicketDisplayDate,
  getMonthCalendarMetadata,
  getTicketPaymentMethodLabel,
  getTicketStatusLabel,
} from './utils/ticket-grouping';

export interface TicketGalleryItem {
  readonly expense: Expense;
  readonly storagePath: string;
  readonly isPdf: boolean;
  readonly formattedDate: string;
  readonly formattedAmount: string;
  readonly paymentLabel: string;
  readonly statusLabel: string;
  readonly statusClass: string;
  readonly signedUrl: string | null;
  readonly imageError: string | null;
  readonly isRetrying: boolean;
}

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

function sortItemsDescending(items: readonly TicketGalleryItem[]): TicketGalleryItem[] {
  return [...items].sort((a, b) => {
    const dateDiff = b.expense.purchase_date.localeCompare(a.expense.purchase_date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return b.expense.created_at.localeCompare(a.expense.created_at);
  });
}

/**
 * Container page displaying a responsive gallery of receipt thumbnails for a single YYYY-MM month.
 */
@Component({
  selector: 'app-tickets-month-gallery-page',
  imports: [RouterLink, ReceiptViewerModalComponent, ExpenseEditModal, ExpenseDeleteModal],
  templateUrl: './tickets-month-gallery-page.html',
  styleUrl: './tickets-month-gallery-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketsMonthGalleryPage {
  private readonly route = inject(ActivatedRoute);
  private readonly ticketsService = inject(TicketsService);
  private readonly expenseService = inject(ExpenseService);

  private loadSequence = 0;

  protected readonly yearMonth = signal<string>('');
  protected readonly items = signal<TicketGalleryItem[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly successMessage = signal<string | null>(null);
  protected readonly selectedTicketId = signal<string | null>(null);

  protected readonly editingExpense = signal<Expense | null>(null);
  protected readonly isUpdating = signal<boolean>(false);
  protected readonly editError = signal<string | null>(null);

  protected readonly deletingExpense = signal<Expense | null>(null);
  protected readonly isDeleting = signal<boolean>(false);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly monthMetadata = computed(() => getMonthCalendarMetadata(this.yearMonth()));

  protected readonly monthSummaryLabel = computed(() => {
    const metadata = this.monthMetadata();
    if (!metadata) {
      return '';
    }
    const countLabel = formatTicketCountLabel(this.items().length);
    return `${metadata.dateRangeLabel} · ${countLabel}`;
  });

  protected readonly selectedTicket = computed<TicketGalleryItem | null>(() => {
    const selectedId = this.selectedTicketId();
    if (!selectedId) {
      return null;
    }
    return this.items().find((item) => item.expense.id === selectedId) ?? null;
  });

  protected readonly selectedModalSubtitle = computed<string | null>(() => {
    const selected = this.selectedTicket();
    if (!selected) {
      return null;
    }

    const parts = [
      selected.formattedDate,
      selected.expense.concept.trim(),
      selected.paymentLabel,
    ].filter((part) => part.length > 0);

    return parts.join(' · ') || null;
  });

  protected readonly deletingFormattedAmount = computed(() => {
    const target = this.deletingExpense();
    return target ? formatTicketArsCurrency(target.total_amount) : '';
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const monthParam = params.get('yearMonth') ?? '';
      this.yearMonth.set(monthParam);
      this.selectedTicketId.set(null);
      this.editingExpense.set(null);
      this.editError.set(null);
      this.deletingExpense.set(null);
      this.deleteError.set(null);
      this.successMessage.set(null);
      void this.loadMonthGallery(monthParam);
    });
  }

  protected retryLoad(): void {
    void this.loadMonthGallery(this.yearMonth());
  }

  protected openTicketModal(expenseId: string): void {
    this.selectedTicketId.set(expenseId);
  }

  protected closeTicketModal(): void {
    this.selectedTicketId.set(null);
  }

  protected openEditModal(expense: Expense, event: Event): void {
    event.stopPropagation();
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
      const activeMonth = this.yearMonth().trim();
      const updatedMonth = updated.purchase_date.slice(0, 7);

      if (updatedMonth !== activeMonth) {
        this.items.update((list) => list.filter((item) => item.expense.id !== updated.id));
        if (this.selectedTicketId() === updated.id) {
          this.selectedTicketId.set(null);
        }
        this.editingExpense.set(null);
        this.successMessage.set('Gasto actualizado y movido a otro mes.');
        return;
      }

      this.items.update((list) =>
        sortItemsDescending(
          list.map((item) =>
            item.expense.id === updated.id
              ? {
                  ...item,
                  expense: updated,
                  formattedDate: formatTicketDisplayDate(updated.purchase_date),
                  formattedAmount: formatTicketArsCurrency(updated.total_amount),
                  paymentLabel: getTicketPaymentMethodLabel(updated.payment_method),
                  statusLabel: getTicketStatusLabel(updated.status),
                  statusClass: getStatusBadgeClass(updated.status),
                }
              : item,
          ),
        ),
      );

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

  protected openDeleteModal(expense: Expense, event: Event): void {
    event.stopPropagation();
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
      this.items.update((list) => list.filter((item) => item.expense.id !== target.id));
      if (this.selectedTicketId() === target.id) {
        this.selectedTicketId.set(null);
      }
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

  protected onThumbnailError(expenseId: string): void {
    this.items.update((list) =>
      list.map((item) =>
        item.expense.id === expenseId
          ? { ...item, signedUrl: null, imageError: 'No se pudo cargar el comprobante.' }
          : item,
      ),
    );
  }

  protected async retryTicketImage(expenseId: string): Promise<void> {
    const target = this.items().find((item) => item.expense.id === expenseId);
    if (!target || target.isRetrying) {
      return;
    }

    this.items.update((list) =>
      list.map((item) =>
        item.expense.id === expenseId ? { ...item, isRetrying: true, imageError: null } : item,
      ),
    );

    try {
      const signedUrl = await this.ticketsService.getSingleReceiptSignedUrl(target.storagePath);
      this.items.update((list) =>
        list.map((item) =>
          item.expense.id === expenseId
            ? { ...item, signedUrl, imageError: null, isRetrying: false }
            : item,
        ),
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'No se pudo cargar el comprobante.';
      this.items.update((list) =>
        list.map((item) =>
          item.expense.id === expenseId
            ? { ...item, signedUrl: null, imageError: message, isRetrying: false }
            : item,
        ),
      );
    }
  }

  private async loadMonthGallery(yearMonth: string): Promise<void> {
    const metadata = getMonthCalendarMetadata(yearMonth);
    if (!metadata) {
      this.loadSequence++;
      this.items.set([]);
      this.isLoading.set(false);
      this.loadError.set('El período seleccionado no es válido.');
      return;
    }

    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const expenses = await this.ticketsService.getMonthExpensesWithReceipts(metadata.yearMonth);
      if (sequence !== this.loadSequence) {
        return;
      }

      const paths = expenses
        .map((expense) => expense.receipt_storage_path?.trim() ?? '')
        .filter((path) => path.length > 0);

      const signedUrls = await this.ticketsService.createSignedUrlsBatch(paths);
      if (sequence !== this.loadSequence) {
        return;
      }

      const galleryItems: TicketGalleryItem[] = [];
      for (const expense of expenses) {
        const storagePath = expense.receipt_storage_path?.trim();
        if (!storagePath) {
          continue;
        }

        const batchEntry = signedUrls.get(storagePath);
        galleryItems.push({
          expense,
          storagePath,
          isPdf: isPdfReceiptPath(storagePath),
          formattedDate: formatTicketDisplayDate(expense.purchase_date),
          formattedAmount: formatTicketArsCurrency(expense.total_amount),
          paymentLabel: getTicketPaymentMethodLabel(expense.payment_method),
          statusLabel: getTicketStatusLabel(expense.status),
          statusClass: getStatusBadgeClass(expense.status),
          signedUrl: batchEntry?.signedUrl ?? null,
          imageError: batchEntry?.signedUrl
            ? null
            : (batchEntry?.error ?? 'No se pudo cargar el comprobante.'),
          isRetrying: false,
        });
      }

      this.items.set(galleryItems);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.items.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los tickets del mes seleccionado.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
