import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { PwaStatusService } from './core/services/pwa-status.service';

describe('App', () => {
  it('should create the root application component with no banners when online and up to date', () => {
    const isOnlineState = signal(true);
    const updateAvailableState = signal(false);

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: PwaStatusService,
          useValue: {
            isOnline: isOnlineState.asReadonly(),
            updateAvailable: updateAvailableState.asReadonly(),
            applyUpdate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(fixture.componentInstance).toBeTruthy();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.pwa-banner-offline')).toBeNull();
    expect(host.querySelector('.pwa-banner-update')).toBeNull();
  });

  it('should display the offline banner when isOnline is false', () => {
    const isOnlineState = signal(false);
    const updateAvailableState = signal(false);

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: PwaStatusService,
          useValue: {
            isOnline: isOnlineState.asReadonly(),
            updateAvailable: updateAvailableState.asReadonly(),
            applyUpdate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const offlineBanner = (fixture.nativeElement as HTMLElement).querySelector(
      '.pwa-banner-offline',
    );
    expect(offlineBanner?.textContent?.trim()).toContain(
      'Sin conexión a internet. Algunas funciones requieren conexión para guardar o sincronizar datos.',
    );
  });

  it('should display the update banner and trigger applyUpdate when clicking Actualizar', () => {
    const isOnlineState = signal(true);
    const updateAvailableState = signal(true);
    const applyUpdateMock = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: PwaStatusService,
          useValue: {
            isOnline: isOnlineState.asReadonly(),
            updateAvailable: updateAvailableState.asReadonly(),
            applyUpdate: applyUpdateMock,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const updateBanner = host.querySelector('.pwa-banner-update');
    expect(updateBanner?.textContent).toContain('Hay una nueva versión disponible.');

    const button = host.querySelector('.pwa-update-btn') as HTMLButtonElement | null;
    expect(button?.textContent?.trim()).toBe('Actualizar');

    button?.click();
    expect(applyUpdateMock).toHaveBeenCalledTimes(1);
  });
});
