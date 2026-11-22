import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { authGuard } from './auth.guard';
import { guestGuard } from './guest.guard';

describe('Route auth guards', () => {
  const mockRoute = {} as ActivatedRouteSnapshot;
  const mockState = { url: '/expenses' } as RouterStateSnapshot;

  function setupTestBed(initialAuthenticated: boolean, initPromise: Promise<void>) {
    const isAuthenticatedSignal = signal(initialAuthenticated);
    const waitForSessionInitialization = vi.fn().mockReturnValue(initPromise);

    const authServiceMock: Pick<AuthService, 'isAuthenticated' | 'waitForSessionInitialization'> = {
      isAuthenticated: isAuthenticatedSignal,
      waitForSessionInitialization,
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    });

    return {
      isAuthenticatedSignal,
      waitForSessionInitialization,
      router: TestBed.inject(Router),
    };
  }

  it('allows activation when user is authenticated', async () => {
    const { waitForSessionInitialization } = setupTestBed(true, Promise.resolve());

    const result = await TestBed.runInInjectionContext(() => authGuard(mockRoute, mockState));

    expect(waitForSessionInitialization).toHaveBeenCalledTimes(1);
    expect(result).toBe(true);
  });

  it('redirects to /login when user is not authenticated', async () => {
    const { router } = setupTestBed(false, Promise.resolve());

    const result = await TestBed.runInInjectionContext(() => authGuard(mockRoute, mockState));

    expect(result).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(result as UrlTree)).toBe('/login');
  });

  it('waits for session restoration before evaluating authentication state', async () => {
    let resolveInitialization!: () => void;
    const initPromise = new Promise<void>((resolve) => {
      resolveInitialization = resolve;
    });

    const { isAuthenticatedSignal } = setupTestBed(false, initPromise);

    const guardPromise = TestBed.runInInjectionContext(() => authGuard(mockRoute, mockState));

    isAuthenticatedSignal.set(true);
    resolveInitialization();

    const result = await guardPromise;
    expect(result).toBe(true);
  });

  it('redirects authenticated users away from /login in guestGuard', async () => {
    const { router } = setupTestBed(true, Promise.resolve());

    const result = await TestBed.runInInjectionContext(() => guestGuard(mockRoute, mockState));

    expect(result).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(result as UrlTree)).toBe('/capture');
  });

  it('allows unauthenticated users to visit /login in guestGuard', async () => {
    setupTestBed(false, Promise.resolve());

    const result = await TestBed.runInInjectionContext(() => guestGuard(mockRoute, mockState));

    expect(result).toBe(true);
  });
});
