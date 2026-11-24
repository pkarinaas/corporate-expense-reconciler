import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CreditCardStatement } from '../../../../core/models/statement.model';
import { formatStatementTitle } from '../../utils/statement-formatters';

/**
 * Confirmation modal before deleting an imported credit card statement and its lines.
 */
@Component({
  selector: 'app-statement-delete-modal',
  templateUrl: './statement-delete-modal.html',
  styleUrl: './statement-delete-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class StatementDeleteModal {
  readonly statement = input.required<CreditCardStatement>();
  readonly summaryLabel = input.required<string>();
  readonly isDeleting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly closed = output<void>();

  protected statementTitle(): string {
    return formatStatementTitle(this.statement());
  }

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
