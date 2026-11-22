import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Placeholder page for smartphone receipt capture.
 */
@Component({
  selector: 'app-capture-page',
  template: '<section class="feature-placeholder"><h1>Capturar</h1></section>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CapturePage {}
