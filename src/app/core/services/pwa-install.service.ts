import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

/** Storage key persisting manual dismissal of the iOS Safari install guide. */
export const PWA_IOS_INSTALL_DISMISSED_KEY = 'pwa_ios_install_dismissed';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: readonly string[];
  readonly userChoice: Promise<{
    readonly outcome: 'accepted' | 'dismissed';
    readonly platform: string;
  }>;
  prompt(): Promise<void>;
}

type IosNavigator = Navigator & { readonly standalone?: boolean };

function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return (
    'prompt' in event &&
    typeof (event as Partial<BeforeInstallPromptEvent>).prompt === 'function' &&
    'userChoice' in event
  );
}

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const displayModeStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  const navigatorStandalone =
    typeof navigator !== 'undefined' && (navigator as IosNavigator).standalone === true;

  return displayModeStandalone || navigatorStandalone;
}

function detectIosSafari(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const userAgent = navigator.userAgent;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);

  if (!isIosDevice) {
    return false;
  }

  const isSafari = /Safari/i.test(userAgent);
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(userAgent);

  return isSafari && !isOtherBrowser;
}

function readIosDismissed(): boolean {
  if (typeof localStorage === 'undefined') {
    return false;
  }

  try {
    return localStorage.getItem(PWA_IOS_INSTALL_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeIosDismissed(): void {
  if (typeof localStorage === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(PWA_IOS_INSTALL_DISMISSED_KEY, 'true');
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

/**
 * Manages PWA installation state across browsers supporting beforeinstallprompt
 * and Safari on iOS/iPadOS.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly destroyRef = inject(DestroyRef);

  private readonly deferredPrompt = signal<BeforeInstallPromptEvent | null>(null);
  private readonly standaloneState = signal<boolean>(detectStandaloneMode());
  private readonly isInstalledState = signal<boolean>(false);
  private readonly isIosSafariState = signal<boolean>(detectIosSafari());
  private readonly iosDismissedState = signal<boolean>(readIosDismissed());

  /** Whether the application is running in installed/standalone mode. */
  readonly isStandalone = computed<boolean>(
    () => this.standaloneState() || this.isInstalledState(),
  );

  /** Whether a deferred native install prompt can be triggered. */
  readonly canPromptNative = computed<boolean>(
    () => !this.isStandalone() && this.deferredPrompt() !== null,
  );

  /** Whether the manual iOS Safari installation guide trigger should be shown. */
  readonly showIosGuideTrigger = computed<boolean>(
    () =>
      !this.isStandalone() &&
      this.deferredPrompt() === null &&
      this.isIosSafariState() &&
      !this.iosDismissedState(),
  );

  /** Whether any install action should be offered to the user. */
  readonly canInstall = computed<boolean>(
    () => this.canPromptNative() || this.showIosGuideTrigger(),
  );

  constructor() {
    if (typeof window === 'undefined') {
      return;
    }

    const handleBeforeInstallPrompt = (event: Event): void => {
      if (!isBeforeInstallPromptEvent(event) || this.isStandalone()) {
        return;
      }

      event.preventDefault();
      this.deferredPrompt.set(event);
    };

    const handleAppInstalled = (): void => {
      this.isInstalledState.set(true);
      this.deferredPrompt.set(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const handleDisplayModeChange = (event: MediaQueryListEvent): void => {
      this.standaloneState.set(event.matches || detectStandaloneMode());
    };

    if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleDisplayModeChange);
    }

    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleDisplayModeChange);
      }
    });
  }

  /**
   * Triggers the deferred native browser installation prompt and clears it after use.
   */
  async promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const promptEvent = this.deferredPrompt();
    if (!promptEvent || this.isStandalone()) {
      return 'unavailable';
    }

    this.deferredPrompt.set(null);

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        this.isInstalledState.set(true);
      }
      return outcome;
    } catch {
      return 'dismissed';
    }
  }

  /**
   * Persists manual dismissal of the iOS Safari install guide button.
   */
  dismissIosGuide(): void {
    this.iosDismissedState.set(true);
    writeIosDismissed();
  }
}
