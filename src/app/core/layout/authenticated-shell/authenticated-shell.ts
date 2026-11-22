import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../services/auth.service';

interface NavItem {
  readonly path: string;
  readonly label: string;
}

/**
 * Minimal authenticated layout shell with primary navigation and sign-out action.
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
    { path: '/capture', label: 'Capturar' },
    { path: '/expenses', label: 'Gastos' },
    { path: '/reconciliation', label: 'Conciliar' },
    { path: '/export', label: 'Exportar' },
  ];

  protected async onSignOut(): Promise<void> {
    await this.authService.signOut();
    await this.router.navigate(['/login']);
  }
}
