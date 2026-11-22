import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Placeholder page for monthly credit card statement reconciliation.
 */
@Component({
  selector: 'app-reconciliation-page',
  template: '<section class="feature-placeholder"><h1>Conciliar</h1></section>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReconciliationPage {}
