import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, output } from '@angular/core';

/**
 * Modal dialog displaying concise manual PWA installation instructions for Safari on iOS/iPadOS.
 */
@Component({
  selector: 'app-ios-install-modal',
  templateUrl: './ios-install-modal.component.html',
  styleUrl: './ios-install-modal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class IosInstallModalComponent {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly closed = output<void>();
  readonly dismissed = output<void>();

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

  protected onDismiss(): void {
    this.dismissed.emit();
  }
}
