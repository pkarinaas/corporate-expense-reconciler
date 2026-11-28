import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PwaStatusService } from './core/services/pwa-status.service';

/**
 * Root application outlet host component with non-blocking PWA status banners.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly pwaStatus = inject(PwaStatusService);

  protected readonly isOnline = this.pwaStatus.isOnline;
  protected readonly updateAvailable = this.pwaStatus.updateAvailable;
  protected readonly isApplyingUpdate = signal(false);

  /**
   * Activates the newly cached Service Worker version and reloads the page.
   */
  protected async onApplyUpdate(): Promise<void> {
    if (this.isApplyingUpdate()) {
      return;
    }

    this.isApplyingUpdate.set(true);
    try {
      await this.pwaStatus.applyUpdate();
    } finally {
      this.isApplyingUpdate.set(false);
    }
  }
}
