import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { AuthenticatedShell } from './authenticated-shell';

describe('AuthenticatedShell', () => {
  let fixture: ComponentFixture<AuthenticatedShell>;

  beforeEach(async () => {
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
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AuthenticatedShell);
    fixture.detectChanges();
  });

  it('renders all 5 navigation tabs in exact order for desktop and mobile bars', () => {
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
});
