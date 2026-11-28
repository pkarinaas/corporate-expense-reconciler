import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { PWA_PAGE_RELOAD, PwaStatusService } from './pwa-status.service';

describe('PwaStatusService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks window online and offline events via isOnline signal', () => {
    const navigatorOnlineSpy = vi.spyOn(Navigator.prototype, 'onLine', 'get').mockReturnValue(true);

    TestBed.configureTestingModule({});
    const service = TestBed.inject(PwaStatusService);

    expect(service.isOnline()).toBe(true);

    window.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBe(false);

    window.dispatchEvent(new Event('online'));
    expect(service.isOnline()).toBe(true);

    navigatorOnlineSpy.mockRestore();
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

    const versionUpdates$ = new Subject<VersionEvent>();
    const activateUpdateMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: false,
            versionUpdates: versionUpdates$.asObservable(),
            activateUpdate: activateUpdateMock,
          },
        },
        { provide: PWA_PAGE_RELOAD, useValue: reloadMock },
      ],
    });

    const serviceDisabledSw = TestBed.inject(PwaStatusService);
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });

    expect(serviceDisabledSw.updateAvailable()).toBe(false);
    await serviceDisabledSw.applyUpdate();
    expect(activateUpdateMock).not.toHaveBeenCalled();
    expect(reloadMock).not.toHaveBeenCalled();
  });

  it('sets updateAvailable on VERSION_READY and activates/reloads on applyUpdate when enabled', async () => {
    const versionUpdates$ = new Subject<VersionEvent>();
    const activateUpdateMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const reloadMock = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: true,
            versionUpdates: versionUpdates$.asObservable(),
            activateUpdate: activateUpdateMock,
          },
        },
        { provide: PWA_PAGE_RELOAD, useValue: reloadMock },
      ],
    });

    const service = TestBed.inject(PwaStatusService);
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
});
