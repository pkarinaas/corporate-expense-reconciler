import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Expense, ExpenseStatus } from '../../core/models/expense.model';
import { TicketsService } from '../../core/services/tickets.service';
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

/**
 * Container page displaying a responsive gallery of receipt thumbnails for a single YYYY-MM month.
 */
@Component({
  selector: 'app-tickets-month-gallery-page',
  imports: [RouterLink, ReceiptViewerModalComponent],
  templateUrl: './tickets-month-gallery-page.html',
  styleUrl: './tickets-month-gallery-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketsMonthGalleryPage {
  private readonly route = inject(ActivatedRoute);
  private readonly ticketsService = inject(TicketsService);

  private loadSequence = 0;

  protected readonly yearMonth = signal<string>('');
  protected readonly items = signal<TicketGalleryItem[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly selectedTicketId = signal<string | null>(null);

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

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const monthParam = params.get('yearMonth') ?? '';
      this.yearMonth.set(monthParam);
      this.selectedTicketId.set(null);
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
