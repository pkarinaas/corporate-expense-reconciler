import { inject, Injectable } from '@angular/core';
import { Expense } from '../models/expense.model';
import { PettyCashAdjustment } from '../models/petty-cash.model';
import {
  buildPeriodExcelReport,
  PdfTicketNoticeItem,
  PeriodReportInput,
  TicketImageExtension,
  TicketImageItem,
} from '../utils/excel-report-builder';
import { isPdfReceipt, PDF_MIME_TYPE } from '../utils/receipt-file';
import { ExpenseService } from './expense.service';
import { PettyCashService } from './petty-cash.service';

export interface LoadedPeriodData {
  readonly expenses: Expense[];
  readonly pettyCashAdjustments: PettyCashAdjustment[];
}

export interface ExportedPdfAttachment {
  readonly expenseId: string;
  readonly paymentMethod: Expense['payment_method'];
  readonly purchaseDate: string;
  readonly merchant: string;
  readonly totalAmount: number;
  readonly storagePath: string;
  readonly fileName: string;
  readonly mimeType: typeof PDF_MIME_TYPE;
  readonly blob: Blob;
}

export interface ExcelDownloadResult {
  readonly fileName: string;
  readonly embeddedCount: number;
  readonly pdfCount: number;
  readonly missingCount: number;
  readonly failedCount: number;
  readonly pdfAttachments: readonly ExportedPdfAttachment[];
}

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const IMAGE_DOWNLOAD_BATCH_SIZE = 4;
const DEFAULT_TICKET_WIDTH = 320;
const DEFAULT_TICKET_HEIGHT = 420;

function orderExpensesForTickets(expenses: readonly Expense[]): Expense[] {
  const cashExpenses = expenses
    .filter((expense) => expense.payment_method === 'cash')
    .sort(
      (a, b) =>
        a.purchase_date.localeCompare(b.purchase_date) || a.created_at.localeCompare(b.created_at),
    );
  const creditExpenses = expenses
    .filter((expense) => expense.payment_method === 'credit_card')
    .sort(
      (a, b) =>
        a.purchase_date.localeCompare(b.purchase_date) || a.created_at.localeCompare(b.created_at),
    );

  return [...cashExpenses, ...creditExpenses];
}

function buildPdfAttachmentFileName(expense: Expense, orderIndex: number): string {
  const prefix = String(orderIndex + 1).padStart(2, '0');
  const methodSlug = expense.payment_method === 'cash' ? 'efectivo' : 'tarjeta';
  const merchantSlug = expense.merchant
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  return `${prefix}_${methodSlug}_${expense.purchase_date}_${merchantSlug || 'comprobante'}.pdf`;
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
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpeg';
  }

  return storagePath.trim().toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);

  try {
    anchor.click();
  } finally {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
  }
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

type FetchedReceiptResult =
  | { readonly kind: 'image'; readonly item: TicketImageItem }
  | { readonly kind: 'pdf'; readonly item: ExportedPdfAttachment }
  | null;

/**
 * Service coordinating period data loading, receipt image/PDF retrieval, and Excel (.xlsx) downloads.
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
   * Downloads receipt attachments from private Storage in controlled batches (cash before credit_card),
   * embeds images in the "Tickets" sheet, preserves PDF attachments as application/pdf files,
   * and triggers download of the 3-sheet corporate .xlsx workbook plus any PDF receipts.
   */
  async downloadExcelReport(input: PeriodReportInput): Promise<ExcelDownloadResult> {
    const orderedExpenses = orderExpensesForTickets(input.expenses);
    const expensesWithAttachment: Expense[] = [];
    let missingCount = 0;

    for (const expense of orderedExpenses) {
      if (expense.receipt_storage_path?.trim()) {
        expensesWithAttachment.push(expense);
      } else {
        missingCount++;
      }
    }

    const { tickets, pdfAttachments, failedCount } =
      await this.fetchReceiptsInBatches(expensesWithAttachment);

    const pdfTickets: PdfTicketNoticeItem[] = pdfAttachments.map((attachment) => ({
      expenseId: attachment.expenseId,
      paymentMethod: attachment.paymentMethod,
      purchaseDate: attachment.purchaseDate,
      merchant: attachment.merchant,
      totalAmount: attachment.totalAmount,
      fileName: attachment.fileName,
    }));

    const report = await buildPeriodExcelReport({
      ...input,
      tickets,
      pdfTickets,
    });

    const blob = new Blob([report.buffer], { type: XLSX_MIME_TYPE });
    triggerBlobDownload(blob, report.fileName);

    for (const pdf of pdfAttachments) {
      triggerBlobDownload(pdf.blob, pdf.fileName);
    }

    return {
      fileName: report.fileName,
      embeddedCount: tickets.length,
      pdfCount: pdfAttachments.length,
      missingCount,
      failedCount,
      pdfAttachments,
    };
  }

  private async fetchReceiptsInBatches(expensesWithAttachment: readonly Expense[]): Promise<{
    readonly tickets: TicketImageItem[];
    readonly pdfAttachments: ExportedPdfAttachment[];
    readonly failedCount: number;
  }> {
    const tickets: TicketImageItem[] = [];
    const pdfAttachments: ExportedPdfAttachment[] = [];
    let failedCount = 0;

    for (let i = 0; i < expensesWithAttachment.length; i += IMAGE_DOWNLOAD_BATCH_SIZE) {
      const batch = expensesWithAttachment.slice(i, i + IMAGE_DOWNLOAD_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((expense, offset) => this.fetchSingleReceipt(expense, i + offset)),
      );

      for (const result of batchResults) {
        if (!result) {
          failedCount++;
        } else if (result.kind === 'image') {
          tickets.push(result.item);
        } else {
          pdfAttachments.push(result.item);
        }
      }
    }

    return { tickets, pdfAttachments, failedCount };
  }

  private async fetchSingleReceipt(
    expense: Expense,
    orderIndex: number,
  ): Promise<FetchedReceiptResult> {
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

      const contentType = response.headers.get('content-type');
      if (
        isPdfReceipt({
          mimeType: contentType,
          storagePath,
          url: signedUrl,
        })
      ) {
        return {
          kind: 'pdf',
          item: {
            expenseId: expense.id,
            paymentMethod: expense.payment_method,
            purchaseDate: expense.purchase_date,
            merchant: expense.merchant,
            totalAmount: expense.total_amount,
            storagePath,
            fileName: buildPdfAttachmentFileName(expense, orderIndex),
            mimeType: PDF_MIME_TYPE,
            blob: new Blob([buffer], { type: PDF_MIME_TYPE }),
          },
        };
      }

      const extension = detectImageExtension(contentType, buffer, storagePath);
      const dimensions = await measureImageDimensions(buffer, extension);

      return {
        kind: 'image',
        item: {
          expenseId: expense.id,
          paymentMethod: expense.payment_method,
          purchaseDate: expense.purchase_date,
          merchant: expense.merchant,
          totalAmount: expense.total_amount,
          buffer,
          extension,
          width: dimensions.width,
          height: dimensions.height,
        },
      };
    } catch {
      return null;
    }
  }
}
