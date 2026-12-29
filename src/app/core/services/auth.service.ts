import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AuthError, User } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

export interface AuthActionResult {
  readonly success: boolean;
  readonly errorMessage: string | null;
}

/**
 * Signal-based authentication service backed by Supabase Auth.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly currentUserSignal = signal<User | null>(null);
  private readonly isLoadingSignal = signal<boolean>(true);

  readonly currentUser = this.currentUserSignal.asReadonly();
  readonly isAuthenticated = computed(() => this.currentUserSignal() !== null);
  readonly isLoading = this.isLoadingSignal.asReadonly();

  private readonly sessionInitializedPromise = this.initializeSession();

  /**
   * Resolves once the initial persisted Supabase session check finishes.
   */
  waitForSessionInitialization(): Promise<void> {
    return this.sessionInitializedPromise;
  }

  /**
   * Signs in a corporate user with email and password.
   */
  async signInWithPassword(email: string, password: string): Promise<AuthActionResult> {
    if (!this.supabaseService.isConfigured) {
      return {
        success: false,
        errorMessage: 'La conexión con Supabase no está configurada en este entorno.',
      };
    }

    this.isLoadingSignal.set(true);

    try {
      const { data, error } = await this.supabaseService.client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return {
          success: false,
          errorMessage: this.mapAuthErrorMessage(error),
        };
      }

      this.currentUserSignal.set(data.user ?? null);
      return {
        success: true,
        errorMessage: null,
      };
    } catch {
      return {
        success: false,
        errorMessage:
          'No se pudo conectar con el servidor. Verificá tu conexión a internet e intentá nuevamente.',
      };
    } finally {
      this.isLoadingSignal.set(false);
    }
  }

  /**
   * Signs out the active user on the current device only (preserving other device sessions).
   */
  async signOut(): Promise<void> {
    this.isLoadingSignal.set(true);

    try {
      if (this.supabaseService.isConfigured) {
        await this.supabaseService.client.auth.signOut({ scope: 'local' });
      }
      this.currentUserSignal.set(null);
    } finally {
      this.isLoadingSignal.set(false);
    }
  }

  private async initializeSession(): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      this.currentUserSignal.set(null);
      this.isLoadingSignal.set(false);
      return;
    }

    const {
      data: { subscription },
    } = this.supabaseService.client.auth.onAuthStateChange((_event, session) => {
      this.currentUserSignal.set(session?.user ?? null);
    });

    this.destroyRef.onDestroy(() => {
      subscription.unsubscribe();
    });

    try {
      const { data, error } = await this.supabaseService.client.auth.getSession();
      if (error) {
        this.currentUserSignal.set(null);
        return;
      }

      this.currentUserSignal.set(data.session?.user ?? null);
    } catch {
      this.currentUserSignal.set(null);
    } finally {
      this.isLoadingSignal.set(false);
    }
  }

  private mapAuthErrorMessage(error: AuthError): string {
    const code = error.code ?? '';
    const normalizedMessage = error.message.toLowerCase();

    if (
      code === 'invalid_credentials' ||
      normalizedMessage.includes('invalid login credentials')
    ) {
      return 'Correo electrónico o contraseña incorrectos.';
    }

    if (code === 'email_not_confirmed' || normalizedMessage.includes('email not confirmed')) {
      return 'Tu correo electrónico aún no fue confirmado. Revisá tu casilla o contactá al administrador.';
    }

    if (
      error.status === 429 ||
      code === 'over_request_rate_limit' ||
      normalizedMessage.includes('rate limit') ||
      normalizedMessage.includes('too many requests')
    ) {
      return 'Demasiados intentos de inicio de sesión. Esperá unos minutos e intentá nuevamente.';
    }

    if (
      normalizedMessage.includes('failed to fetch') ||
      normalizedMessage.includes('network')
    ) {
      return 'No se pudo conectar con el servidor. Verificá tu conexión a internet e intentá nuevamente.';
    }

    return 'No se pudo iniciar sesión. Intentá nuevamente.';
  }
}
