import { inject, Injectable } from '@angular/core';
import { Expense } from '../models/expense.model';
import { PettyCashAdjustment } from '../models/petty-cash.model';
import {
  buildPeriodExcelReport,
  PeriodReportInput,
  TicketImageExtension,
  TicketImageItem,
} from '../utils/excel-report-builder';
import { ExpenseService } from './expense.service';
import { PettyCashService } from './petty-cash.service';

export interface LoadedPeriodData {
  readonly expenses: Expense[];
  readonly pettyCashAdjustments: PettyCashAdjustment[];
}

export interface ExcelDownloadResult {
  readonly fileName: string;
  readonly embeddedCount: number;
  readonly missingCount: number;
  readonly failedCount: number;
}

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const IMAGE_DOWNLOAD_BATCH_SIZE = 4;
const DEFAULT_TICKET_WIDTH = 320;
const DEFAULT_TICKET_HEIGHT = 420;

function orderExpensesForTickets(expenses: readonly Expense[]): Expense[] {
  const cashExpenses = expenses
    .filter((expense) => expense.payment_method === 'cash')
    .sort((a, b) => a.purchase_date.localeCompare(b.purchase_date) || a.created_at.localeCompare(b.created_at));
  const creditExpenses = expenses
    .filter((expense) => expense.payment_method === 'credit_card')
    .sort((a, b) => a.purchase_date.localeCompare(b.purchase_date) || a.created_at.localeCompare(b.created_at));

  return [...cashExpenses, ...creditExpenses];
}

function detectImageExtension(
  contentType: string | null,
  buffer: ArrayBuffer,
  storagePath: string,
): TicketImageExtension {
  const normalizedType = contentType?.trim().toLowerCase() ?? '';
  if (normalizedType.includes('image/png')) {
    return 'png';
  }
  if (normalizedType.includes('image/jpeg') || normalizedType.includes('image/jpg')) {
    return 'jpeg';
  }

  const bytes = new Uint8Array(buffer.slice(0, 4));
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpeg';
  }

  return storagePath.trim().toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
}

async function measureImageDimensions(
  buffer: ArrayBuffer,
  extension: TicketImageExtension,
): Promise<{ readonly width: number; readonly height: number }> {
  const mimeType = extension === 'png' ? 'image/png' : 'image/jpeg';
  const blob = new Blob([buffer], { type: mimeType });

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        if (bitmap.width > 0 && bitmap.height > 0) {
          return { width: bitmap.width, height: bitmap.height };
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement / fallback dimensions cleanly.
    }
  }

  if (
    typeof Image !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      return await new Promise<{ readonly width: number; readonly height: number }>((resolve) => {
        const objectUrl = URL.createObjectURL(blob);
        const image = new Image();
        let settled = false;

        const finish = (width: number, height: number): void => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timerId);
          URL.revokeObjectURL(objectUrl);
          resolve({ width, height });
        };

        const timerId = setTimeout(() => {
          finish(DEFAULT_TICKET_WIDTH, DEFAULT_TICKET_HEIGHT);
        }, 1500);

        image.onload = () => {
          if (image.naturalWidth > 0 && image.naturalHeight > 0) {
            finish(image.naturalWidth, image.naturalHeight);
          } else {
            finish(DEFAULT_TICKET_WIDTH, DEFAULT_TICKET_HEIGHT);
          }
        };

        image.onerror = () => {
          finish(DEFAULT_TICKET_WIDTH, DEFAULT_TICKET_HEIGHT);
        };

        image.src = objectUrl;
      });
    } catch {
      // Fall back to default dimensions in headless/restricted environments.
    }
  }

  return { width: DEFAULT_TICKET_WIDTH, height: DEFAULT_TICKET_HEIGHT };
}

/**
 * Service coordinating period data loading, receipt image retrieval, and Excel (.xlsx) downloads.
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
   * Downloads receipt images from private Storage in controlled batches, builds the 3-sheet
   * corporate .xlsx workbook ("Rendicion E.", "Rendicion TC", "Tickets"), and triggers download.
   */
  async downloadExcelReport(input: PeriodReportInput): Promise<ExcelDownloadResult> {
    const orderedExpenses = orderExpensesForTickets(input.expenses);
    const expensesWithPhoto: Expense[] = [];
    let missingCount = 0;

    for (const expense of orderedExpenses) {
      if (expense.receipt_storage_path?.trim()) {
        expensesWithPhoto.push(expense);
      } else {
        missingCount++;
      }
    }

    const { tickets, failedCount } = await this.fetchTicketImagesInBatches(expensesWithPhoto);
    const report = await buildPeriodExcelReport({
      ...input,
      tickets,
    });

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

    return {
      fileName: report.fileName,
      embeddedCount: tickets.length,
      missingCount,
      failedCount,
    };
  }

  private async fetchTicketImagesInBatches(
    expensesWithPhoto: readonly Expense[],
  ): Promise<{ readonly tickets: TicketImageItem[]; readonly failedCount: number }> {
    const tickets: TicketImageItem[] = [];
    let failedCount = 0;

    for (let i = 0; i < expensesWithPhoto.length; i += IMAGE_DOWNLOAD_BATCH_SIZE) {
      const batch = expensesWithPhoto.slice(i, i + IMAGE_DOWNLOAD_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((expense) => this.fetchSingleTicketImage(expense)),
      );

      for (const item of batchResults) {
        if (item) {
          tickets.push(item);
        } else {
          failedCount++;
        }
      }
    }

    return { tickets, failedCount };
  }

  private async fetchSingleTicketImage(expense: Expense): Promise<TicketImageItem | null> {
    const storagePath = expense.receipt_storage_path?.trim();
    if (!storagePath) {
      return null;
    }

    try {
      const signedUrl = await this.expenseService.getReceiptSignedUrl(storagePath, 300);
      const response = await fetch(signedUrl);
      if (!response.ok) {
        return null;
      }

      const buffer = await response.arrayBuffer();
      if (buffer.byteLength === 0) {
        return null;
      }

      const extension = detectImageExtension(
        response.headers.get('content-type'),
        buffer,
        storagePath,
      );
      const dimensions = await measureImageDimensions(buffer, extension);

      return {
        expenseId: expense.id,
        paymentMethod: expense.payment_method,
        purchaseDate: expense.purchase_date,
        merchant: expense.merchant,
        totalAmount: expense.total_amount,
        buffer,
        extension,
        width: dimensions.width,
        height: dimensions.height,
      };
    } catch {
      return null;
    }
  }
}
