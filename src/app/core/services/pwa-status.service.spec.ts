import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import {
  PWA_PAGE_RELOAD,
  PWA_UPDATE_CHECK_COOLDOWN_MS,
  PwaStatusService,
} from './pwa-status.service';

describe('PwaStatusService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupWithSwUpdate(options?: {
    isEnabled?: boolean;
    onLine?: boolean;
    checkForUpdateImpl?: () => Promise<boolean>;
  }) {
    const isEnabled = options?.isEnabled ?? true;
    const onLine = options?.onLine ?? true;

    vi.spyOn(Navigator.prototype, 'onLine', 'get').mockReturnValue(onLine);

    const versionUpdates$ = new Subject<VersionEvent>();
    const activateUpdateMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const checkForUpdateMock = vi
      .fn<() => Promise<boolean>>()
      .mockImplementation(options?.checkForUpdateImpl ?? (() => Promise.resolve(false)));
    const reloadMock = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled,
            versionUpdates: versionUpdates$.asObservable(),
            activateUpdate: activateUpdateMock,
            checkForUpdate: checkForUpdateMock,
          },
        },
        { provide: PWA_PAGE_RELOAD, useValue: reloadMock },
      ],
    });

    return {
      service: TestBed.inject(PwaStatusService),
      versionUpdates$,
      activateUpdateMock,
      checkForUpdateMock,
      reloadMock,
    };
  }

  function setVisibilityState(state: DocumentVisibilityState): void {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  }

  it('tracks window online and offline events via isOnline signal', () => {
    vi.spyOn(Navigator.prototype, 'onLine', 'get').mockReturnValue(true);

    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaStatusService);

    expect(service.isOnline()).toBe(true);

    window.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBe(false);

    window.dispatchEvent(new Event('online'));
    expect(service.isOnline()).toBe(true);
  });

  it('keeps updateAvailable false and ignores applyUpdate when SwUpdate is omitted or disabled', async () => {
    const reloadMock = vi.fn();

    TestBed.configureTestingModule({
      providers: [{ provide: PWA_PAGE_RELOAD, useValue: reloadMock }],
    });
    const serviceWithoutSw = TestBed.inject(PwaStatusService);

    expect(serviceWithoutSw.updateAvailable()).toBe(false);
    await serviceWithoutSw.applyUpdate();
    expect(reloadMock).not.toHaveBeenCalled();

    TestBed.resetTestingModule();

    const { service, versionUpdates$, activateUpdateMock, checkForUpdateMock, reloadMock: disabledReload } =
      setupWithSwUpdate({ isEnabled: false });

    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });

    expect(service.updateAvailable()).toBe(false);
    expect(checkForUpdateMock).not.toHaveBeenCalled();
    await service.applyUpdate();
    expect(activateUpdateMock).not.toHaveBeenCalled();
    expect(disabledReload).not.toHaveBeenCalled();
  });

  it('sets updateAvailable on VERSION_READY and activates/reloads on applyUpdate when enabled', async () => {
    const { service, versionUpdates$, activateUpdateMock, reloadMock } = setupWithSwUpdate({
      isEnabled: true,
    });

    expect(service.updateAvailable()).toBe(false);

    versionUpdates$.next({
      type: 'VERSION_DETECTED',
      version: { hash: 'new' },
    });
    expect(service.updateAvailable()).toBe(false);

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });
    expect(service.updateAvailable()).toBe(true);

    await service.applyUpdate();
    expect(activateUpdateMock).toHaveBeenCalledTimes(1);
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('calls checkForUpdate when document becomes visible while online', () => {
    const { checkForUpdateMock } = setupWithSwUpdate({ isEnabled: true, onLine: true });
    setVisibilityState('visible');

    document.dispatchEvent(new Event('visibilitychange'));

    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);
  });

  it('does not call checkForUpdate when document is hidden or app is offline', () => {
    const { checkForUpdateMock } = setupWithSwUpdate({ isEnabled: true, onLine: true });

    setVisibilityState('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('offline'));
    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);
  });

  it('enforces the 60-second cooldown across consecutive foreground transitions', () => {
    let fakeNow = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    const { checkForUpdateMock } = setupWithSwUpdate({ isEnabled: true, onLine: true });
    setVisibilityState('visible');

    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);

    fakeNow += PWA_UPDATE_CHECK_COOLDOWN_MS - 1;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);

    fakeNow += 1;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).toHaveBeenCalledTimes(2);
  });

  it('handles checkForUpdate promise rejections silently without breaking update detection', async () => {
    const { service, versionUpdates$, checkForUpdateMock } = setupWithSwUpdate({
      isEnabled: true,
      onLine: true,
      checkForUpdateImpl: () => Promise.reject(new Error('Network offline during check')),
    });

    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();

    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });

    expect(service.updateAvailable()).toBe(true);
  });

  it('removes the document visibilitychange listener when destroyed via DestroyRef', () => {
    const removeListenerSpy = vi.spyOn(document, 'removeEventListener');
    const { checkForUpdateMock } = setupWithSwUpdate({ isEnabled: true, onLine: true });

    TestBed.resetTestingModule();

    expect(removeListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));

    setVisibilityState('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdateMock).not.toHaveBeenCalled();
  });
});
