import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IosInstallModalComponent } from '../../../shared/components/ios-install-modal/ios-install-modal.component';
import { AuthService } from '../../services/auth.service';
import { PwaInstallService } from '../../services/pwa-install.service';

export type NavItemIcon = 'capture' | 'expenses' | 'tickets' | 'reconcile' | 'export';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: NavItemIcon;
}

/**
 * Minimal authenticated layout shell with responsive 5-tab navigation,
 * PWA install action, and sign-out button.
 */
@Component({
  selector: 'app-authenticated-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IosInstallModalComponent],
  templateUrl: './authenticated-shell.html',
  styleUrl: './authenticated-shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthenticatedShell {
  private readonly authService = inject(AuthService);
  private readonly pwaInstallService = inject(PwaInstallService);
  private readonly router = inject(Router);

  protected readonly isLoading = this.authService.isLoading;
  protected readonly canInstall = this.pwaInstallService.canInstall;
  protected readonly isInstalling = signal(false);
  protected readonly showIosInstallModal = signal(false);

  protected readonly navItems: readonly NavItem[] = [
    { path: '/capture', label: 'Capturar', icon: 'capture' },
    { path: '/expenses', label: 'Gastos', icon: 'expenses' },
    { path: '/tickets', label: 'Tickets', icon: 'tickets' },
    { path: '/reconcile', label: 'Conciliar', icon: 'reconcile' },
    { path: '/export', label: 'Exportar', icon: 'export' },
  ];

  protected async onInstallClick(): Promise<void> {
    if (this.isInstalling()) {
      return;
    }

    if (this.pwaInstallService.canPromptNative()) {
      this.isInstalling.set(true);
      try {
        await this.pwaInstallService.promptNativeInstall();
      } finally {
        this.isInstalling.set(false);
      }
      return;
    }

    if (this.pwaInstallService.showIosGuideTrigger()) {
      this.showIosInstallModal.set(true);
    }
  }

  protected onCloseIosInstallModal(): void {
    this.showIosInstallModal.set(false);
  }

  protected onDismissIosInstallModal(): void {
    this.showIosInstallModal.set(false);
    this.pwaInstallService.dismissIosGuide();
  }

  protected async onSignOut(): Promise<void> {
    await this.authService.signOut();
    await this.router.navigate(['/login']);
  }
}
