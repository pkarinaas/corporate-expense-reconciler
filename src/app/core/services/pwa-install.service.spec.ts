import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import {
  BeforeInstallPromptEvent,
  PWA_IOS_INSTALL_DISMISSED_KEY,
  PwaInstallService,
} from './pwa-install.service';

describe('PwaInstallService', () => {
  const originalMatchMedia = window.matchMedia;
  const originalStandalone = Object.getOwnPropertyDescriptor(Navigator.prototype, 'standalone');
  const originalMaxTouchPoints = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'maxTouchPoints',
  );

  function mockMatchMedia(matches: boolean): {
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  } {
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches,
        media: '(display-mode: standalone)',
        onchange: null,
        addEventListener,
        removeEventListener,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });

    return { addEventListener, removeEventListener };
  }

  function mockNavigatorEnvironment(options: {
    userAgent?: string;
    standalone?: boolean;
    maxTouchPoints?: number;
  }): void {
    if (options.userAgent !== undefined) {
      vi.spyOn(Navigator.prototype, 'userAgent', 'get').mockReturnValue(options.userAgent);
    }

    if (options.standalone !== undefined) {
      Object.defineProperty(Navigator.prototype, 'standalone', {
        configurable: true,
        get: () => options.standalone,
      });
    }

    if (options.maxTouchPoints !== undefined) {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {
        configurable: true,
        get: () => options.maxTouchPoints,
      });
    }
  }

  function createBeforeInstallPromptEvent(outcome: 'accepted' | 'dismissed' = 'accepted'): {
    event: BeforeInstallPromptEvent;
    promptSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;
    preventDefaultSpy: ReturnType<typeof vi.fn<() => void>>;
  } {
    const promptSpy = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const preventDefaultSpy = vi.fn<() => void>();
    const event = new Event('beforeinstallprompt', {
      cancelable: true,
    }) as BeforeInstallPromptEvent;

    Object.defineProperty(event, 'preventDefault', { value: preventDefaultSpy });
    Object.defineProperty(event, 'prompt', { value: promptSpy });
    Object.defineProperty(event, 'userChoice', {
      value: Promise.resolve({ outcome, platform: 'web' }),
    });

    return { event, promptSpy, preventDefaultSpy };
  }

  beforeEach(() => {
    localStorage.clear();
    mockMatchMedia(false);
    mockNavigatorEnvironment({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      standalone: false,
      maxTouchPoints: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });

    if (originalStandalone) {
      Object.defineProperty(Navigator.prototype, 'standalone', originalStandalone);
    } else {
      Reflect.deleteProperty(Navigator.prototype, 'standalone');
    }

    if (originalMaxTouchPoints) {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', originalMaxTouchPoints);
    }
  });

  it('hides install action when running in display-mode standalone or navigator.standalone', () => {
    mockMatchMedia(true);
    TestBed.configureTestingModule({});
    const standaloneService = TestBed.inject(PwaInstallService);

    expect(standaloneService.isStandalone()).toBe(true);
    expect(standaloneService.canInstall()).toBe(false);

    TestBed.resetTestingModule();
    mockMatchMedia(false);
    mockNavigatorEnvironment({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      standalone: true,
    });

    TestBed.configureTestingModule({});
    const iosStandaloneService = TestBed.inject(PwaInstallService);

    expect(iosStandaloneService.isStandalone()).toBe(true);
    expect(iosStandaloneService.showIosGuideTrigger()).toBe(false);
    expect(iosStandaloneService.canInstall()).toBe(false);
  });

  it('captures beforeinstallprompt, exposes native install button, and clears event when accepted', async () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaInstallService);

    expect(service.canInstall()).toBe(false);

    const { event, promptSpy, preventDefaultSpy } = createBeforeInstallPromptEvent('accepted');
    window.dispatchEvent(event);

    expect(preventDefaultSpy).toHaveBeenCalledTimes(1);
    expect(service.canPromptNative()).toBe(true);
    expect(service.canInstall()).toBe(true);

    const outcome = await service.promptNativeInstall();

    expect(outcome).toBe('accepted');
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(service.canPromptNative()).toBe(false);
    expect(service.isStandalone()).toBe(true);
    expect(service.canInstall()).toBe(false);
  });

  it('hides install action immediately when appinstalled event fires', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaInstallService);

    const { event } = createBeforeInstallPromptEvent('dismissed');
    window.dispatchEvent(event);
    expect(service.canInstall()).toBe(true);

    window.dispatchEvent(new Event('appinstalled'));

    expect(service.isStandalone()).toBe(true);
    expect(service.canPromptNative()).toBe(false);
    expect(service.canInstall()).toBe(false);
  });

  it('detects iOS Safari non-standalone and persists manual dismissal in localStorage', () => {
    mockNavigatorEnvironment({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      standalone: false,
    });

    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaInstallService);

    expect(service.isStandalone()).toBe(false);
    expect(service.canPromptNative()).toBe(false);
    expect(service.showIosGuideTrigger()).toBe(true);
    expect(service.canInstall()).toBe(true);

    service.dismissIosGuide();

    expect(localStorage.getItem(PWA_IOS_INSTALL_DISMISSED_KEY)).toBe('true');
    expect(service.showIosGuideTrigger()).toBe(false);
    expect(service.canInstall()).toBe(false);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const reloadedService = TestBed.inject(PwaInstallService);

    expect(reloadedService.showIosGuideTrigger()).toBe(false);
    expect(reloadedService.canInstall()).toBe(false);
  });

  it('keeps install action hidden on non-iOS browsers without beforeinstallprompt', () => {
    mockNavigatorEnvironment({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
      standalone: false,
    });

    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaInstallService);

    expect(service.canPromptNative()).toBe(false);
    expect(service.showIosGuideTrigger()).toBe(false);
    expect(service.canInstall()).toBe(false);
  });

  it('removes window and media query listeners when destroyed via DestroyRef', () => {
    const mediaQuerySpies = mockMatchMedia(false);
    const removeWindowListenerSpy = vi.spyOn(window, 'removeEventListener');

    TestBed.configureTestingModule({});
    TestBed.inject(PwaInstallService);

    TestBed.resetTestingModule();

    expect(removeWindowListenerSpy).toHaveBeenCalledWith(
      'beforeinstallprompt',
      expect.any(Function),
    );
    expect(removeWindowListenerSpy).toHaveBeenCalledWith('appinstalled', expect.any(Function));
    expect(mediaQuerySpies.removeEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    );
  });

  it('initializes eagerly via appConfig provideAppInitializer before any component injects it', async () => {
    TestBed.configureTestingModule({
      providers: appConfig.providers,
    });

    await TestBed.inject(ApplicationInitStatus).donePromise;

    const { event, preventDefaultSpy } = createBeforeInstallPromptEvent('dismissed');
    window.dispatchEvent(event);

    const service = TestBed.inject(PwaInstallService);
    expect(preventDefaultSpy).toHaveBeenCalledTimes(1);
    expect(service.canPromptNative()).toBe(true);
    expect(service.canInstall()).toBe(true);
  });
});
