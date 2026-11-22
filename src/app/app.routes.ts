import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./core/layout/authenticated-shell/authenticated-shell').then(
        (m) => m.AuthenticatedShell,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'capture',
      },
      {
        path: 'expenses',
        loadComponent: () =>
          import('./features/expenses/expenses-page').then((m) => m.ExpensesPage),
      },
      {
        path: 'capture',
        loadComponent: () => import('./features/capture/capture-page').then((m) => m.CapturePage),
      },
      {
        path: 'reconciliation',
        loadComponent: () =>
          import('./features/reconciliation/reconciliation-page').then(
            (m) => m.ReconciliationPage,
          ),
      },
      {
        path: 'export',
        loadComponent: () => import('./features/export/export-page').then((m) => m.ExportPage),
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'capture',
  },
];
