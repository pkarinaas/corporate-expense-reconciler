import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Expense } from '../../../../core/models/expense.model';

/**
 * Confirmation modal before deleting an expense record and its receipt photo.
 */
@Component({
  selector: 'app-expense-delete-modal',
  templateUrl: './expense-delete-modal.html',
  styleUrl: './expense-delete-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ExpenseDeleteModal {
  readonly expense = input.required<Expense>();
  readonly formattedAmount = input.required<string>();
  readonly isDeleting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly closed = output<void>();

  protected onClose(): void {
    if (!this.isDeleting()) {
      this.closed.emit();
    }
  }

  protected onConfirm(): void {
    if (!this.isDeleting()) {
      this.confirmed.emit();
    }
  }
}
