import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';

/**
 * Reusable modal dialog for displaying a full-size receipt image with metadata,
 * loading/error states, retry support, and body scroll locking.
 */
@Component({
  selector: 'app-receipt-viewer-modal',
  templateUrl: './receipt-viewer-modal.component.html',
  styleUrl: './receipt-viewer-modal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ReceiptViewerModalComponent {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly amount = input<string | null>(null);
  readonly imageUrl = input<string | null>(null);
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly closed = output<void>();
  readonly retry = output<void>();

  protected readonly imageLoadError = linkedSignal<string | null, string | null>({
    source: () => this.imageUrl(),
    computation: () => null,
  });

  protected readonly activeError = computed<string | null>(
    () => this.error() ?? this.imageLoadError(),
  );

  constructor() {
    const body = this.document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    this.destroyRef.onDestroy(() => {
      body.style.overflow = previousOverflow;
    });
  }

  protected onClose(): void {
    this.closed.emit();
  }

  protected onRetry(): void {
    this.imageLoadError.set(null);
    this.retry.emit();
  }

  protected onImageError(): void {
    this.imageLoadError.set('No se pudo cargar la imagen del comprobante.');
  }
}
