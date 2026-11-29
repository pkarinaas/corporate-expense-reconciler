import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../services/auth.service';

export type NavItemIcon = 'capture' | 'expenses' | 'tickets' | 'reconcile' | 'export';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: NavItemIcon;
}

/**
 * Minimal authenticated layout shell with responsive 5-tab navigation and sign-out action.
 */
@Component({
  selector: 'app-authenticated-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './authenticated-shell.html',
  styleUrl: './authenticated-shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthenticatedShell {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly isLoading = this.authService.isLoading;

  protected readonly navItems: readonly NavItem[] = [
    { path: '/capture', label: 'Capturar', icon: 'capture' },
    { path: '/expenses', label: 'Gastos', icon: 'expenses' },
    { path: '/tickets', label: 'Tickets', icon: 'tickets' },
    { path: '/reconcile', label: 'Conciliar', icon: 'reconcile' },
    { path: '/export', label: 'Exportar', icon: 'export' },
  ];

  protected async onSignOut(): Promise<void> {
    await this.authService.signOut();
    await this.router.navigate(['/login']);
  }
}
