import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';

/**
 * Injection token providing a page reload callback so service worker
 * updates can be tested cleanly without mutating global window.location.
 */
export const PWA_PAGE_RELOAD = new InjectionToken<() => void>('PWA_PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  },
});

/**
 * Tracks browser connectivity and Angular Service Worker update availability
 * using readonly signals.
 */
@Injectable({ providedIn: 'root' })
export class PwaStatusService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloadPage = inject(PWA_PAGE_RELOAD);

  private readonly onlineState = signal<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  private readonly updateAvailableState = signal<boolean>(false);

  /** Whether the browser currently reports network connectivity. */
  readonly isOnline = this.onlineState.asReadonly();

  /** Whether a new Service Worker application version is ready to activate. */
  readonly updateAvailable = this.updateAvailableState.asReadonly();

  constructor() {
    if (typeof window !== 'undefined') {
      const handleOnline = (): void => {
        this.onlineState.set(true);
      };
      const handleOffline = (): void => {
        this.onlineState.set(false);
      };

      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);

      this.destroyRef.onDestroy(() => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      });
    }

    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((event) => {
          if (event.type === 'VERSION_READY') {
            this.updateAvailableState.set(true);
          }
        });
    }
  }

  /**
   * Activates the pending Service Worker update and reloads the application.
   */
  async applyUpdate(): Promise<void> {
    if (!this.swUpdate?.isEnabled) {
      return;
    }

    await this.swUpdate.activateUpdate();
    this.reloadPage();
  }
}
