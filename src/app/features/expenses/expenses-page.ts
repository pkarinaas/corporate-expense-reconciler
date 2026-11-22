import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Placeholder page for monthly expenses.
 */
@Component({
  selector: 'app-expenses-page',
  template: '<section class="feature-placeholder"><h1>Gastos</h1></section>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpensesPage {}
