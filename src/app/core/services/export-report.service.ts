import { inject, Injectable } from '@angular/core';
import { Expense } from '../models/expense.model';
import { PettyCashAdjustment } from '../models/petty-cash.model';
import { buildPeriodExcelReport, PeriodReportInput } from '../utils/excel-report-builder';
import { ExpenseService } from './expense.service';
import { PettyCashService } from './petty-cash.service';

export interface LoadedPeriodData {
  readonly expenses: Expense[];
  readonly pettyCashAdjustments: PettyCashAdjustment[];
}

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Service coordinating period data loading and browser Excel (.xlsx) report downloads.
 */
@Injectable({
  providedIn: 'root',
})
export class ExportReportService {
  private readonly expenseService = inject(ExpenseService);
  private readonly pettyCashService = inject(PettyCashService);

  /**
   * Queries both expenses and petty cash adjustments in parallel for the inclusive [fromDate, toDate] range.
   */
  async loadPeriodData(fromDate: string, toDate: string): Promise<LoadedPeriodData> {
    const [expenses, pettyCashAdjustments] = await Promise.all([
      this.expenseService.getExpensesByDateRange(fromDate, toDate),
      this.pettyCashService.getAdjustmentsByDateRange(fromDate, toDate),
    ]);

    return { expenses, pettyCashAdjustments };
  }

  /**
   * Builds the multi-sheet .xlsx workbook lazily and triggers a browser file download.
   */
  async downloadExcelReport(input: PeriodReportInput): Promise<string> {
    const report = await buildPeriodExcelReport(input);
    const blob = new Blob([report.buffer], { type: XLSX_MIME_TYPE });
    const objectUrl = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = report.fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);

    try {
      anchor.click();
    } finally {
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    }

    return report.fileName;
  }
}
