import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

/**
 * User email/password login page.
 */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  templateUrl: './login.html',
  styleUrl: './login.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Login {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly loginForm = this.formBuilder.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  private readonly formEvents = toSignal(this.loginForm.events, { initialValue: null });

  protected readonly showPassword = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly isLoading = this.authService.isLoading;

  protected readonly emailError = computed(() => {
    this.formEvents();
    const control = this.loginForm.controls.email;
    if (!control.touched || control.valid) {
      return null;
    }

    if (control.hasError('required')) {
      return 'El correo electrónico es obligatorio.';
    }

    if (control.hasError('email')) {
      return 'Ingresá un correo electrónico válido.';
    }

    return 'El correo electrónico no es válido.';
  });

  protected readonly passwordError = computed(() => {
    this.formEvents();
    const control = this.loginForm.controls.password;
    if (!control.touched || control.valid) {
      return null;
    }

    if (control.hasError('required')) {
      return 'La contraseña es obligatoria.';
    }

    return 'La contraseña no es válida.';
  });

  protected togglePasswordVisibility(): void {
    this.showPassword.update((visible) => !visible);
  }

  protected async onSubmit(): Promise<void> {
    this.errorMessage.set(null);
    this.loginForm.markAllAsTouched();

    if (this.loginForm.invalid) {
      return;
    }

    const { email, password } = this.loginForm.getRawValue();
    const result = await this.authService.signInWithPassword(email, password);

    if (result.success) {
      await this.router.navigate(['/capture']);
      return;
    }

    this.errorMessage.set(result.errorMessage ?? 'No se pudo iniciar sesión. Intentá nuevamente.');
  }
}
