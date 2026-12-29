import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Confirmation modal before unlinking all matched items within the currently open statement.
 */
@Component({
  selector: 'app-bulk-unlink-modal',
  templateUrl: './bulk-unlink-modal.html',
  styleUrl: './bulk-unlink-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class BulkUnlinkModal {
  readonly count = input.required<number>();
  readonly isUnlinking = input<boolean>(false);

  readonly confirmed = output<void>();
  readonly closed = output<void>();

  protected onClose(): void {
    if (!this.isUnlinking()) {
      this.closed.emit();
    }
  }

  protected onConfirm(): void {
    if (!this.isUnlinking()) {
      this.confirmed.emit();
    }
  }
}
