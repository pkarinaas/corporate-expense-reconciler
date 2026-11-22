import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Redirects already authenticated users away from public guest-only routes.
 */
export const guestGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.waitForSessionInitialization();

  return authService.isAuthenticated() ? router.createUrlTree(['/capture']) : true;
};
