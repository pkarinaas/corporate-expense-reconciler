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
        path: 'capture',
        loadComponent: () => import('./features/capture/capture-page').then((m) => m.CapturePage),
      },
      {
        path: 'expenses',
        loadComponent: () =>
          import('./features/expenses/expenses-page').then((m) => m.ExpensesPage),
      },
      {
        path: 'tickets',
        loadComponent: () =>
          import('./features/tickets/tickets-months-page').then((m) => m.TicketsMonthsPage),
      },
      {
        path: 'tickets/:yearMonth',
        loadComponent: () =>
          import('./features/tickets/tickets-month-gallery-page').then(
            (m) => m.TicketsMonthGalleryPage,
          ),
      },
      {
        path: 'reconcile',
        loadComponent: () =>
          import('./features/reconcile/reconcile-page').then((m) => m.ReconcilePage),
      },
      {
        path: 'reconciliation',
        pathMatch: 'full',
        redirectTo: 'reconcile',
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
