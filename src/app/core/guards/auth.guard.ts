import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Prevents unauthenticated users from accessing protected application routes.
 */
export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.waitForSessionInitialization();

  return authService.isAuthenticated() ? true : router.createUrlTree(['/login']);
};
