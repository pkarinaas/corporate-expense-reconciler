import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Expense } from '../../core/models/expense.model';
import { TicketsService } from '../../core/services/tickets.service';
import { groupTicketsByMonth, TicketMonthGroup } from './utils/ticket-grouping';

/**
 * Container page displaying uploaded receipt tickets grouped into monthly cards.
 */
@Component({
  selector: 'app-tickets-months-page',
  imports: [RouterLink],
  templateUrl: './tickets-months-page.html',
  styleUrl: './tickets-months-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketsMonthsPage implements OnInit {
  private readonly ticketsService = inject(TicketsService);

  private loadSequence = 0;

  protected readonly expenses = signal<Expense[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly monthGroups = computed<TicketMonthGroup[]>(() =>
    groupTicketsByMonth(this.expenses()),
  );

  ngOnInit(): void {
    void this.loadTicketMonths();
  }

  protected retryLoad(): void {
    void this.loadTicketMonths();
  }

  private async loadTicketMonths(): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const rows = await this.ticketsService.getExpensesWithReceipts();
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set(rows);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.expenses.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los comprobantes registrados.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
