import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';

/** Minimum interval between foreground Service Worker update checks (60 seconds). */
export const PWA_UPDATE_CHECK_COOLDOWN_MS = 60_000;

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

  private lastUpdateCheckAt: number | null = null;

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

      if (typeof document !== 'undefined') {
        const handleVisibilityChange = (): void => {
          this.checkForUpdateOnForeground();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);

        this.destroyRef.onDestroy(() => {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        });
      }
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

  private checkForUpdateOnForeground(): void {
    if (
      !this.swUpdate?.isEnabled ||
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible' ||
      !this.onlineState()
    ) {
      return;
    }

    const now = Date.now();
    if (
      this.lastUpdateCheckAt !== null &&
      now - this.lastUpdateCheckAt < PWA_UPDATE_CHECK_COOLDOWN_MS
    ) {
      return;
    }

    this.lastUpdateCheckAt = now;
    void this.swUpdate.checkForUpdate().catch(() => {
      // Silently ignore transient network or Service Worker check errors.
    });
  }
}
