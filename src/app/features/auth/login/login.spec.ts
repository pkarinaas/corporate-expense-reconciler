import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthActionResult, AuthService } from '../../../core/services/auth.service';
import { Login } from './login';

describe('Login', () => {
  let fixture: ComponentFixture<Login>;
  let component: Login;
  let isLoadingSignal: WritableSignal<boolean>;
  let signInWithPasswordSpy: ReturnType<
    typeof vi.fn<(email: string, password: string) => Promise<AuthActionResult>>
  >;
  let router: Router;

  beforeEach(async () => {
    isLoadingSignal = signal(false);
    signInWithPasswordSpy = vi.fn<(email: string, password: string) => Promise<AuthActionResult>>();

    const authServiceMock: Pick<AuthService, 'isLoading' | 'signInWithPassword'> = {
      isLoading: isLoadingSignal.asReadonly(),
      signInWithPassword: signInWithPasswordSpy,
    };

    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(Login);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('shows inline validation errors in Spanish when submitting empty form', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const form = element.querySelector('form') as HTMLFormElement;

    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(signInWithPasswordSpy).not.toHaveBeenCalled();
    expect(element.textContent).toContain('El correo electrónico es obligatorio.');
    expect(element.textContent).toContain('La contraseña es obligatoria.');
  });

  it('shows email format error when email is invalid and touched', async () => {
    component.loginForm.controls.email.setValue('invalid-email');
    component.loginForm.controls.email.markAsTouched();
    await fixture.whenStable();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Ingresá un correo electrónico válido.');
  });

  it('toggles password input visibility when clicking toggle button', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const passwordInput = element.querySelector('#login-password') as HTMLInputElement;
    const toggleButton = element.querySelector('.password-toggle') as HTMLButtonElement;

    expect(passwordInput.type).toBe('password');

    toggleButton.click();
    await fixture.whenStable();
    expect(passwordInput.type).toBe('text');

    toggleButton.click();
    await fixture.whenStable();
    expect(passwordInput.type).toBe('password');
  });

  it('navigates to /capture when sign-in succeeds', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    signInWithPasswordSpy.mockResolvedValue({ success: true, errorMessage: null });

    component.loginForm.setValue({
      email: 'user@company.com',
      password: 'secret-password',
    });

    const form = (fixture.nativeElement as HTMLElement).querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(signInWithPasswordSpy).toHaveBeenCalledWith('user@company.com', 'secret-password');
    expect(navigateSpy).toHaveBeenCalledWith(['/capture']);
  });

  it('displays Spanish error banner when Supabase sign-in fails', async () => {
    signInWithPasswordSpy.mockResolvedValue({
      success: false,
      errorMessage: 'Correo electrónico o contraseña incorrectos.',
    });

    component.loginForm.setValue({
      email: 'user@company.com',
      password: 'wrong-password',
    });

    const element = fixture.nativeElement as HTMLElement;
    const form = element.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const banner = element.querySelector('.error-banner');
    expect(banner?.textContent).toContain('Correo electrónico o contraseña incorrectos.');
  });

  it('disables submit button and shows loading text while authentication is in progress', async () => {
    isLoadingSignal.set(true);
    await fixture.whenStable();

    const submitButton = (fixture.nativeElement as HTMLElement).querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;

    expect(submitButton.disabled).toBe(true);
    expect(submitButton.textContent).toContain('Ingresando...');
  });
});
