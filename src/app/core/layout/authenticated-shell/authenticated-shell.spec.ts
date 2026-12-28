import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { PwaInstallService } from '../../services/pwa-install.service';
import { AuthenticatedShell } from './authenticated-shell';

describe('AuthenticatedShell', () => {
  let fixture: ComponentFixture<AuthenticatedShell>;
  let canInstallState: ReturnType<typeof signal<boolean>>;
  let canPromptNativeState: ReturnType<typeof signal<boolean>>;
  let showIosGuideTriggerState: ReturnType<typeof signal<boolean>>;
  let promptNativeInstallSpy: ReturnType<
    typeof vi.fn<() => Promise<'accepted' | 'dismissed' | 'unavailable'>>
  >;
  let dismissIosGuideSpy: ReturnType<typeof vi.fn<() => void>>;

  async function setupShell(options?: {
    canInstall?: boolean;
    canPromptNative?: boolean;
    showIosGuideTrigger?: boolean;
  }): Promise<void> {
    canInstallState = signal(options?.canInstall ?? false);
    canPromptNativeState = signal(options?.canPromptNative ?? false);
    showIosGuideTriggerState = signal(options?.showIosGuideTrigger ?? false);
    promptNativeInstallSpy = vi
      .fn<() => Promise<'accepted' | 'dismissed' | 'unavailable'>>()
      .mockResolvedValue('accepted');
    dismissIosGuideSpy = vi.fn<() => void>();

    await TestBed.configureTestingModule({
      imports: [AuthenticatedShell],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isLoading: signal(false).asReadonly(),
            signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
          },
        },
        {
          provide: PwaInstallService,
          useValue: {
            canInstall: canInstallState.asReadonly(),
            canPromptNative: canPromptNativeState.asReadonly(),
            showIosGuideTrigger: showIosGuideTriggerState.asReadonly(),
            promptNativeInstall: promptNativeInstallSpy,
            dismissIosGuide: dismissIosGuideSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AuthenticatedShell);
    fixture.detectChanges();
  }

  afterEach(() => {
    document.body.style.overflow = '';
  });

  it('renders all 5 navigation tabs in exact order for desktop and mobile bars', async () => {
    await setupShell();
    const host = fixture.nativeElement as HTMLElement;

    const desktopLinks = Array.from(host.querySelectorAll('.shell-nav .nav-link')).map((el) => ({
      label: el.textContent?.trim(),
      href: el.getAttribute('href'),
    }));

    const mobileLinks = Array.from(
      host.querySelectorAll('.mobile-bottom-nav .mobile-nav-link'),
    ).map((el) => ({
      label: el.textContent?.trim(),
      href: el.getAttribute('href'),
    }));

    const expectedTabs = [
      { label: 'Capturar', href: '/capture' },
      { label: 'Gastos', href: '/expenses' },
      { label: 'Tickets', href: '/tickets' },
      { label: 'Conciliar', href: '/reconcile' },
      { label: 'Exportar', href: '/export' },
    ];

    expect(desktopLinks).toEqual(expectedTabs);
    expect(mobileLinks).toEqual(expectedTabs);
  });

  it('hides the install button when canInstall is false', async () => {
    await setupShell({ canInstall: false });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.install-button')).toBeNull();
  });

  it('renders the install button immediately left of sign-out and invokes native install', async () => {
    await setupShell({ canInstall: true, canPromptNative: true });
    const host = fixture.nativeElement as HTMLElement;

    const actions = Array.from(host.querySelectorAll('.shell-actions > button'));
    expect(actions.length).toBe(2);
    expect(actions[0]?.classList.contains('install-button')).toBe(true);
    expect(actions[1]?.classList.contains('signout-button')).toBe(true);

    const installBtn = actions[0] as HTMLButtonElement;
    expect(installBtn.getAttribute('aria-label')).toBe('Instalar aplicación');
    expect(installBtn.getAttribute('title')).toBe('Instalar app');

    installBtn.click();
    await fixture.whenStable();

    expect(promptNativeInstallSpy).toHaveBeenCalledTimes(1);
    expect(host.querySelector('app-ios-install-modal')).toBeNull();
  });

  it('opens the iOS guide modal, closes on Escape/backdrop, and persists dismissal on Ya la instalé', async () => {
    await setupShell({ canInstall: true, showIosGuideTrigger: true });
    const host = fixture.nativeElement as HTMLElement;

    const installBtn = host.querySelector('.install-button') as HTMLButtonElement;
    installBtn.click();
    fixture.detectChanges();

    expect(promptNativeInstallSpy).not.toHaveBeenCalled();
    expect(host.querySelector('app-ios-install-modal')).toBeTruthy();
    expect(host.querySelector('#ios-install-title')?.textContent?.trim()).toBe(
      'Instalar en iPhone / iPad',
    );
    expect(host.querySelectorAll('.install-steps li').length).toBe(3);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(host.querySelector('app-ios-install-modal')).toBeNull();

    installBtn.click();
    fixture.detectChanges();
    (host.querySelector('.modal-backdrop-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('app-ios-install-modal')).toBeNull();

    installBtn.click();
    fixture.detectChanges();
    (host.querySelector('.modal-footer .btn-secondary') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(host.querySelector('app-ios-install-modal')).toBeNull();
    expect(dismissIosGuideSpy).toHaveBeenCalledTimes(1);
  });
});
