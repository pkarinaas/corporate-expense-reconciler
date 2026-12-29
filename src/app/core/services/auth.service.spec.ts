import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

describe('AuthService', () => {
  it('calls supabase.auth.signOut with scope local and clears currentUser', async () => {
    const signOutSpy = vi.fn().mockResolvedValue({ error: null });
    const unsubscribeSpy = vi.fn();

    const supabaseMock = {
      isConfigured: true,
      client: {
        auth: {
          onAuthStateChange: vi.fn().mockReturnValue({
            data: { subscription: { unsubscribe: unsubscribeSpy } },
          }),
          getSession: vi.fn().mockResolvedValue({
            data: {
              session: {
                user: { id: 'user-1', email: 'user@example.com' },
              },
            },
            error: null,
          }),
          signOut: signOutSpy,
        },
      },
    };

    TestBed.configureTestingModule({
      providers: [AuthService, { provide: SupabaseService, useValue: supabaseMock }],
    });

    const service = TestBed.inject(AuthService);
    await service.waitForSessionInitialization();
    expect(service.isAuthenticated()).toBe(true);

    await service.signOut();

    expect(signOutSpy).toHaveBeenCalledTimes(1);
    expect(signOutSpy).toHaveBeenCalledWith({ scope: 'local' });
    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
  });
});
