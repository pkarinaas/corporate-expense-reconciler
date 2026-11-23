import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { PettyCashAdjustment } from '../../../../core/models/petty-cash.model';

/**
 * Confirmation modal before deleting a petty cash adjustment.
 */
@Component({
  selector: 'app-petty-cash-delete-modal',
  templateUrl: './petty-cash-delete-modal.html',
  styleUrl: './petty-cash-delete-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class PettyCashDeleteModal {
  readonly adjustment = input.required<PettyCashAdjustment>();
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
