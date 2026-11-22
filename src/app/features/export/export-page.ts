import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Placeholder page for Excel workbook export.
 */
@Component({
  selector: 'app-export-page',
  template: '<section class="feature-placeholder"><h1>Exportar</h1></section>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportPage {}
