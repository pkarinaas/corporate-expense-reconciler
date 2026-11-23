import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Modal dialog displaying a receipt photo loaded via short-lived Signed URL.
 */
@Component({
  selector: 'app-receipt-preview-modal',
  templateUrl: './receipt-preview-modal.html',
  styleUrl: './receipt-preview-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ReceiptPreviewModal {
  readonly merchant = input.required<string>();
  readonly imageUrl = input<string | null>(null);
  readonly isLoading = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly closed = output<void>();

  protected onClose(): void {
    this.closed.emit();
  }
}
