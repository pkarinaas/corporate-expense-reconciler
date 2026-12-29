import type { Alignment, Borders, Cell, Fill, Font, Workbook, Worksheet } from 'exceljs';
import { Expense } from '../models/expense.model';
import {
  CashAdjustmentType,
  PettyCashAdjustment,
  toCashFundImpact,
} from '../models/petty-cash.model';

export type TicketImageExtension = 'jpeg' | 'png';

export interface TicketImageItem {
  readonly expenseId: string;
  readonly paymentMethod: Expense['payment_method'];
  readonly purchaseDate: string;
  readonly merchant: string;
  readonly totalAmount: number;
  readonly buffer: ArrayBuffer;
  readonly extension: TicketImageExtension;
  readonly width: number;
  readonly height: number;
}

export interface PdfTicketNoticeItem {
  readonly expenseId: string;
  readonly paymentMethod: Expense['payment_method'];
  readonly purchaseDate: string;
  readonly merchant: string;
  readonly totalAmount: number;
  readonly fileName: string;
}

export interface PeriodReportInput {
  readonly fromDate: string;
  readonly toDate: string;
  readonly sector?: string;
  readonly collaborator?: string;
  readonly expenses: readonly Expense[];
  readonly pettyCashAdjustments: readonly PettyCashAdjustment[];
  readonly tickets?: readonly TicketImageItem[];
  readonly pdfTickets?: readonly PdfTicketNoticeItem[];
  readonly generatedAt?: Date;
}

export interface PeriodReportMetrics {
  readonly creditCardExpenses: readonly Expense[];
  readonly cashExpenses: readonly Expense[];
  readonly sortedAdjustments: readonly PettyCashAdjustment[];
  readonly creditCardTotal: number;
  readonly creditCardCount: number;
  readonly creditCardMatchedCount: number;
  readonly creditCardPendingCount: number;
  readonly cashTotal: number;
  readonly cashCount: number;
  readonly grandTotalExpenses: number;
  readonly pettyCashAdjustmentsTotal: number;
  readonly pettyCashAdjustmentsCount: number;
  readonly pettyCashBalance: number;
  readonly isPettyCashPositiveOrZero: boolean;
  readonly pettyCashStatusLabel: 'Saldo disponible' | 'Saldo a reintegrar';
  readonly pettyCashShortStatus: 'Disponible' | 'A reintegrar';
  readonly hasAnyData: boolean;
}

export interface GeneratedExcelReport {
  readonly fileName: string;
  readonly buffer: ArrayBuffer;
  readonly metrics: PeriodReportMetrics;
}

interface CorporateDetailRow {
  readonly merchant: string;
  readonly concept: string;
  readonly dateIso: string;
  readonly receiptNumber: string;
  readonly amount: number;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ACCOUNTING_NUM_FMT = '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-';
const DATE_NUM_FMT = 'dd/mm/yy';
const CORPORATE_COLUMNS: readonly { readonly width: number }[] = [
  { width: 3 },
  { width: 36 },
  { width: 25 },
  { width: 30 },
  { width: 13 },
  { width: 16 },
  { width: 15 },
];

const MAGENTA_FILL: Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE0228E' },
};

const AMOUNT_GRAY_FILL: Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFD1D3D4' },
};

const THIN_BORDER_SIDE = { style: 'thin' as const, color: { argb: 'FF94A3B8' } };
const THIN_BOX_BORDER: Partial<Borders> = {
  top: THIN_BORDER_SIDE,
  left: THIN_BORDER_SIDE,
  bottom: THIN_BORDER_SIDE,
  right: THIN_BORDER_SIDE,
};

function makeCalibriFont(
  options: { size?: number; bold?: boolean; italic?: boolean; colorArgb?: string } = {},
): Partial<Font> {
  return {
    name: 'Calibri',
    size: options.size ?? 10,
    bold: options.bold ?? false,
    ...(options.italic !== undefined ? { italic: options.italic } : {}),
    color: { argb: options.colorArgb ?? 'FF0F172A' },
  };
}

function roundTwoDecimals(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function sortExpensesAscending(items: readonly Expense[]): Expense[] {
  return [...items].sort((a, b) => {
    const dateDiff = a.purchase_date.localeCompare(b.purchase_date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return a.created_at.localeCompare(b.created_at);
  });
}

function sortAdjustmentsAscending(items: readonly PettyCashAdjustment[]): PettyCashAdjustment[] {
  return [...items].sort((a, b) => {
    const dateDiff = a.adjustment_date.localeCompare(b.adjustment_date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return a.created_at.localeCompare(b.created_at);
  });
}

function parseIsoDateToUtcDate(isoDate: string): Date | string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day));
}

function applyRangeBorder(
  worksheet: Worksheet,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number,
): void {
  for (let row = startRow; row <= endRow; row++) {
    const targetRow = worksheet.getRow(row);
    for (let col = startCol; col <= endCol; col++) {
      targetRow.getCell(col).border = THIN_BOX_BORDER;
    }
  }
}

function styleMagentaBannerCell(
  cell: Cell,
  fontSize: number,
  horizontal: Alignment['horizontal'] = 'left',
  italic = false,
): void {
  cell.fill = MAGENTA_FILL;
  cell.font = makeCalibriFont({
    size: fontSize,
    bold: true,
    ...(italic ? { italic: true } : {}),
    colorArgb: 'FFFFFFFF',
  });
  cell.alignment = { vertical: 'middle', horizontal };
}

function styleAmountGrayCell(cell: Cell, value: number | null): void {
  cell.value = value;
  cell.fill = AMOUNT_GRAY_FILL;
  cell.font = makeCalibriFont({ size: 10, bold: true });
  cell.numFmt = ACCOUNTING_NUM_FMT;
  cell.alignment = { vertical: 'middle', horizontal: 'right' };
}

function toCleanArrayBuffer(raw: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (raw instanceof ArrayBuffer) {
    return raw;
  }
  const copy = new Uint8Array(raw.byteLength);
  copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
  return copy.buffer;
}

/**
 * Returns the first and last ISO date (YYYY-MM-DD) of the current local calendar month.
 */
export function getCurrentMonthDateRange(): {
  readonly fromDate: string;
  readonly toDate: string;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const paddedMonth = String(month).padStart(2, '0');
  const paddedLastDay = String(lastDay).padStart(2, '0');

  return {
    fromDate: `${year}-${paddedMonth}-01`,
    toDate: `${year}-${paddedMonth}-${paddedLastDay}`,
  };
}

/**
 * Formats an ISO 8601 date string (YYYY-MM-DD) into DD/MM/YYYY without timezone shifts.
 */
export function formatIsoDateArg(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Formats an ISO 8601 date string (YYYY-MM-DD) into DD/MM/YY without timezone shifts.
 */
export function formatIsoDateShortYear(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1].slice(2)}`;
}

/**
 * Formats a numeric amount in Argentine pesos (e.g., "$ 125.430,50").
 */
export function formatArsCurrency(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const fixed = Math.abs(safeAmount).toFixed(2);
  const [integerPart, decimalPart] = fixed.split('.');
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$ ${formattedInteger},${decimalPart}`;
}

/**
 * Formats a signed cash fund impact in Argentine pesos with explicit + or - prefix.
 */
export function formatSignedArsCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe > 0 ? `+${formatArsCurrency(safe)}` : formatArsCurrency(safe);
}

/**
 * Maps a petty cash adjustment type to its Spanish display label.
 */
export function getAdjustmentTypeLabel(type: CashAdjustmentType): string {
  return type === 'deposit' ? 'Adelanto / Depósito' : 'Saldo anterior';
}

/**
 * Builds the standardized Excel download filename for the reporting period.
 */
export function buildExportFileName(fromDate: string, toDate: string): string {
  return `rendicion_gastos_${fromDate.trim()}_a_${toDate.trim()}.xlsx`;
}

/**
 * Calculates sorted subsets, reconciliation progress, totals, and petty cash balance.
 */
export function calculatePeriodReportMetrics(
  expenses: readonly Expense[],
  pettyCashAdjustments: readonly PettyCashAdjustment[],
): PeriodReportMetrics {
  const creditCardExpenses = sortExpensesAscending(
    expenses.filter((expense) => expense.payment_method === 'credit_card'),
  );
  const cashExpenses = sortExpensesAscending(
    expenses.filter((expense) => expense.payment_method === 'cash'),
  );
  const sortedAdjustments = sortAdjustmentsAscending(pettyCashAdjustments);

  let creditCardTotalRaw = 0;
  let creditCardMatchedCount = 0;
  let creditCardPendingCount = 0;

  for (const expense of creditCardExpenses) {
    creditCardTotalRaw += expense.total_amount;
    if (expense.status === 'matched') {
      creditCardMatchedCount++;
    } else {
      creditCardPendingCount++;
    }
  }

  let cashTotalRaw = 0;
  for (const expense of cashExpenses) {
    cashTotalRaw += expense.total_amount;
  }

  let adjustmentsTotalRaw = 0;
  for (const adjustment of sortedAdjustments) {
    adjustmentsTotalRaw += toCashFundImpact(adjustment.amount);
  }

  const creditCardTotal = roundTwoDecimals(creditCardTotalRaw);
  const cashTotal = roundTwoDecimals(cashTotalRaw);
  const grandTotalExpenses = roundTwoDecimals(creditCardTotal + cashTotal);
  const pettyCashAdjustmentsTotal = roundTwoDecimals(adjustmentsTotalRaw);
  const pettyCashBalance = roundTwoDecimals(pettyCashAdjustmentsTotal - cashTotal);
  const isPettyCashPositiveOrZero = pettyCashBalance >= 0;

  return {
    creditCardExpenses,
    cashExpenses,
    sortedAdjustments,
    creditCardTotal,
    creditCardCount: creditCardExpenses.length,
    creditCardMatchedCount,
    creditCardPendingCount,
    cashTotal,
    cashCount: cashExpenses.length,
    grandTotalExpenses,
    pettyCashAdjustmentsTotal,
    pettyCashAdjustmentsCount: sortedAdjustments.length,
    pettyCashBalance,
    isPettyCashPositiveOrZero,
    pettyCashStatusLabel: isPettyCashPositiveOrZero ? 'Saldo disponible' : 'Saldo a reintegrar',
    pettyCashShortStatus: isPettyCashPositiveOrZero ? 'Disponible' : 'A reintegrar',
    hasAnyData: expenses.length > 0 || pettyCashAdjustments.length > 0,
  };
}

function buildCorporateSheet(
  workbook: Workbook,
  sheetName: string,
  input: PeriodReportInput,
  detailRows: readonly CorporateDetailRow[],
): void {
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = CORPORATE_COLUMNS.map((col) => ({ ...col }));

  const sectorValue = input.sector?.trim().toUpperCase() ?? '';
  const collaboratorUpper = input.collaborator?.trim().toUpperCase() || 'NOMBRE EMPLEADO';
  const collaboratorSignName = input.collaborator?.trim() || 'Nombre y Apellido';

  // Row 2: RENDICION FONDO FIJO (B2:D2 merged)
  sheet.mergeCells('B2:D2');
  const b2 = sheet.getCell('B2');
  b2.value = 'RENDICION FONDO FIJO';
  styleMagentaBannerCell(b2, 11, 'center', true);
  sheet.getRow(2).height = 22;

  // Row 3: SECTOR/COLABORADOR | sector | collaborator
  const headerBlackItalicFont = makeCalibriFont({
    size: 10,
    bold: true,
    italic: true,
    colorArgb: 'FF000000',
  });
  const centerMiddle: Partial<Alignment> = { vertical: 'middle', horizontal: 'center' };

  const b3 = sheet.getCell('B3');
  b3.value = 'SECTOR/COLABORADOR';
  b3.font = headerBlackItalicFont;
  b3.alignment = centerMiddle;

  const c3 = sheet.getCell('C3');
  c3.value = sectorValue;
  c3.font = headerBlackItalicFont;
  c3.alignment = centerMiddle;

  const d3 = sheet.getCell('D3');
  d3.value = collaboratorUpper;
  d3.font = headerBlackItalicFont;
  d3.alignment = centerMiddle;
  sheet.getRow(3).height = 20;

  // Row 4: FECHA DESDE | DESDE EL DD/MM/YY HASTA DD/MM/YY (C4:D4 merged)
  const b4 = sheet.getCell('B4');
  b4.value = 'FECHA DESDE';
  b4.font = headerBlackItalicFont;
  b4.alignment = centerMiddle;

  sheet.mergeCells('C4:D4');
  const c4 = sheet.getCell('C4');
  c4.value = `DESDE EL ${formatIsoDateShortYear(input.fromDate)} HASTA ${formatIsoDateShortYear(
    input.toDate,
  )}`;
  c4.font = headerBlackItalicFont;
  c4.alignment = centerMiddle;
  sheet.getRow(4).height = 20;

  applyRangeBorder(sheet, 2, 4, 2, 4);

  // Row 6: DETALLE DE GASTOS (B6:D6 merged)
  sheet.mergeCells('B6:D6');
  const b6 = sheet.getCell('B6');
  b6.value = 'DETALLE DE GASTOS';
  styleMagentaBannerCell(b6, 11, 'center', true);
  applyRangeBorder(sheet, 6, 6, 2, 4);
  sheet.getRow(6).height = 22;

  // Row 8: Table headers (B8:G8)
  sheet.getCell('B8').value = 'RAZON SOCIAL';
  styleMagentaBannerCell(sheet.getCell('B8'), 10, 'center');

  sheet.mergeCells('C8:D8');
  sheet.getCell('C8').value = 'Concepto';
  styleMagentaBannerCell(sheet.getCell('C8'), 10, 'center');

  sheet.getCell('E8').value = 'FECHA';
  styleMagentaBannerCell(sheet.getCell('E8'), 10, 'center');

  sheet.getCell('F8').value = 'N° DE COMP';
  styleMagentaBannerCell(sheet.getCell('F8'), 10, 'center');

  sheet.getCell('G8').value = 'TOTAL';
  styleMagentaBannerCell(sheet.getCell('G8'), 10, 'center');
  sheet.getRow(8).height = 22;

  // Data rows starting at Row 9
  const firstDataRow = 9;
  let calculatedTotalRaw = 0;

  if (detailRows.length === 0) {
    sheet.getCell(`B${firstDataRow}`).value = '';
    sheet.getCell(`B${firstDataRow}`).font = makeCalibriFont({ size: 10 });
    sheet.mergeCells(`C${firstDataRow}:D${firstDataRow}`);
    sheet.getCell(`C${firstDataRow}`).value = '';
    sheet.getCell(`C${firstDataRow}`).font = makeCalibriFont({ size: 10 });
    sheet.getCell(`E${firstDataRow}`).value = '';
    sheet.getCell(`E${firstDataRow}`).font = makeCalibriFont({ size: 10 });
    sheet.getCell(`E${firstDataRow}`).numFmt = DATE_NUM_FMT;
    sheet.getCell(`F${firstDataRow}`).value = '';
    sheet.getCell(`F${firstDataRow}`).font = makeCalibriFont({ size: 10 });
    styleAmountGrayCell(sheet.getCell(`G${firstDataRow}`), null);
    sheet.getRow(firstDataRow).height = 19;
  } else {
    detailRows.forEach((item, index) => {
      const rowIndex = firstDataRow + index;
      const roundedAmount = roundTwoDecimals(item.amount);
      calculatedTotalRaw += roundedAmount;

      const merchantCell = sheet.getCell(`B${rowIndex}`);
      merchantCell.value = item.merchant;
      merchantCell.font = makeCalibriFont({ size: 10 });
      merchantCell.alignment = { vertical: 'middle', horizontal: 'left' };

      sheet.mergeCells(`C${rowIndex}:D${rowIndex}`);
      const conceptCell = sheet.getCell(`C${rowIndex}`);
      conceptCell.value = item.concept;
      conceptCell.font = makeCalibriFont({ size: 10 });
      conceptCell.alignment = { vertical: 'middle', horizontal: 'left' };

      const dateCell = sheet.getCell(`E${rowIndex}`);
      dateCell.value = parseIsoDateToUtcDate(item.dateIso);
      dateCell.font = makeCalibriFont({ size: 10 });
      dateCell.numFmt = DATE_NUM_FMT;
      dateCell.alignment = { vertical: 'middle', horizontal: 'center' };

      const receiptCell = sheet.getCell(`F${rowIndex}`);
      receiptCell.value = item.receiptNumber;
      receiptCell.font = makeCalibriFont({ size: 10 });
      receiptCell.alignment = { vertical: 'middle', horizontal: 'center' };

      styleAmountGrayCell(sheet.getCell(`G${rowIndex}`), roundedAmount);
      sheet.getRow(rowIndex).height = 19;
    });
  }

  const lastDataRow = Math.max(firstDataRow, firstDataRow + detailRows.length - 1);
  const totalRow = lastDataRow + 1;
  const calculatedTotal = roundTwoDecimals(calculatedTotalRaw);

  // Total row
  sheet.mergeCells(`B${totalRow}:E${totalRow}`);
  const noticeCell = sheet.getCell(`B${totalRow}`);
  noticeCell.value = 'ES REQUISITO ENVIAR JUNTO CON EL EXCEL LOS COMPROBANTES ';
  noticeCell.fill = AMOUNT_GRAY_FILL;
  noticeCell.font = makeCalibriFont({ size: 10, bold: false, colorArgb: 'FF000000' });
  noticeCell.alignment = { vertical: 'middle', horizontal: 'center' };

  const totalLabelCell = sheet.getCell(`F${totalRow}`);
  totalLabelCell.value = 'TOTAL';
  styleMagentaBannerCell(totalLabelCell, 10, 'center', true);

  const totalValueCell = sheet.getCell(`G${totalRow}`);
  totalValueCell.value = {
    formula: `SUM(G9:G${lastDataRow})`,
    result: calculatedTotal,
  };
  styleMagentaBannerCell(totalValueCell, 10, 'right', true);
  totalValueCell.numFmt = ACCOUNTING_NUM_FMT;
  sheet.getRow(totalRow).height = 22;

  applyRangeBorder(sheet, 8, totalRow, 2, 7);

  // Signature block starting at totalRow + 3
  const signRow = totalRow + 3;
  const confLabel = sheet.getCell(`B${signRow}`);
  confLabel.value = 'CONFECCIONÓ';
  confLabel.font = makeCalibriFont({ size: 10, bold: true });
  confLabel.alignment = { vertical: 'middle', horizontal: 'center' };

  const aprobLabel = sheet.getCell(`D${signRow}`);
  aprobLabel.value = 'APROBÓ';
  aprobLabel.font = makeCalibriFont({ size: 10, bold: true });
  aprobLabel.alignment = { vertical: 'middle', horizontal: 'center' };

  const confName = sheet.getCell(`B${signRow + 1}`);
  confName.value = collaboratorSignName;
  confName.font = makeCalibriFont({ size: 10, bold: true, colorArgb: 'FF000000' });
  confName.alignment = { vertical: 'middle', horizontal: 'center' };

  const aprobName = sheet.getCell(`D${signRow + 1}`);
  aprobName.value = 'Nombre y Apellido';
  aprobName.font = makeCalibriFont({ size: 10, bold: true, colorArgb: 'FF000000' });
  aprobName.alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells(`B${signRow + 2}:B${signRow + 7}`);
  const confSign = sheet.getCell(`B${signRow + 2}`);
  confSign.value = 'inserte firma';
  confSign.font = makeCalibriFont({ size: 10 });
  confSign.alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells(`D${signRow + 2}:D${signRow + 7}`);
  const aprobSign = sheet.getCell(`D${signRow + 2}`);
  aprobSign.value = 'inserte firma';
  aprobSign.font = makeCalibriFont({ size: 10 });
  aprobSign.alignment = { vertical: 'middle', horizontal: 'center' };

  applyRangeBorder(sheet, signRow, signRow + 7, 2, 2);
  applyRangeBorder(sheet, signRow, signRow + 7, 4, 4);
}

/**
 * Scales natural image dimensions proportionally so the image fits within maxWidth x maxHeight
 * without upscaling small receipts.
 */
export function scaleTicketDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxWidth = 320,
  maxHeight = 420,
): { readonly width: number; readonly height: number } {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return { width: maxWidth, height: Math.min(maxWidth, maxHeight) };
  }

  const ratio = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight);
  return {
    width: Math.max(1, Math.round(naturalWidth * ratio)),
    height: Math.max(1, Math.round(naturalHeight * ratio)),
  };
}

function buildTicketsSheet(workbook: Workbook, input: PeriodReportInput): void {
  const sheet = workbook.addWorksheet('Tickets');
  sheet.columns = [
    { width: 3 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
    { width: 4 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
  ];

  sheet.mergeCells('B2:H2');
  const titleCell = sheet.getCell('B2');
  titleCell.value = `COMPROBANTES DE GASTOS — DESDE EL ${formatIsoDateShortYear(
    input.fromDate,
  )} HASTA ${formatIsoDateShortYear(input.toDate)}`;
  styleMagentaBannerCell(titleCell, 11, 'center', true);
  applyRangeBorder(sheet, 2, 2, 2, 8);
  sheet.getRow(2).height = 24;

  const tickets = input.tickets ?? [];
  const pdfTickets = input.pdfTickets ?? [];
  if (tickets.length === 0 && pdfTickets.length === 0) {
    sheet.mergeCells('B4:H4');
    const emptyCell = sheet.getCell('B4');
    emptyCell.value =
      'No se encontraron comprobantes con imagen adjunta para el período seleccionado.';
    emptyCell.font = makeCalibriFont({ size: 10, colorArgb: 'FF475569' });
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getRow(4).height = 24;
    return;
  }

  let currentRow = 4;

  for (let index = 0; index < tickets.length; index += 2) {
    const pair: readonly TicketImageItem[] =
      index + 1 < tickets.length ? [tickets[index], tickets[index + 1]] : [tickets[index]];

    sheet.getRow(currentRow).height = 28;
    let maxImageHeight = 0;

    pair.forEach((ticket, slotIndex) => {
      const isLeft = slotIndex === 0;
      const startCol = isLeft ? 2 : 6;
      const endCol = isLeft ? 4 : 8;
      const startColLetter = isLeft ? 'B' : 'F';
      const endColLetter = isLeft ? 'D' : 'H';

      sheet.mergeCells(`${startColLetter}${currentRow}:${endColLetter}${currentRow}`);
      const headerCell = sheet.getCell(`${startColLetter}${currentRow}`);
      const methodLabel = ticket.paymentMethod === 'cash' ? 'EFECTIVO' : 'TARJETA';
      headerCell.value = `${methodLabel} · ${formatIsoDateArg(
        ticket.purchaseDate,
      )} · ${ticket.merchant.toUpperCase()} · ${formatArsCurrency(ticket.totalAmount)}`;
      headerCell.fill = AMOUNT_GRAY_FILL;
      headerCell.font = makeCalibriFont({ size: 9, bold: true, colorArgb: 'FF000000' });
      headerCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      applyRangeBorder(sheet, currentRow, currentRow, startCol, endCol);

      const imageId = workbook.addImage({
        buffer: ticket.buffer,
        extension: ticket.extension,
      });

      const scaled = scaleTicketDimensions(ticket.width, ticket.height, 320, 420);
      if (scaled.height > maxImageHeight) {
        maxImageHeight = scaled.height;
      }

      sheet.addImage(imageId, {
        tl: { col: isLeft ? 1 : 5, row: currentRow },
        ext: { width: scaled.width, height: scaled.height },
      });
    });

    const rowsOccupied = Math.max(1, Math.ceil(maxImageHeight / 20));
    currentRow += 1 + rowsOccupied + 2;
  }

  if (pdfTickets.length > 0) {
    sheet.mergeCells(`B${currentRow}:H${currentRow}`);
    const pdfHeading = sheet.getCell(`B${currentRow}`);
    pdfHeading.value = 'COMPROBANTES ADJUNTOS EN PDF (DESCARGADOS POR SEPARADO)';
    styleMagentaBannerCell(pdfHeading, 10, 'left', true);
    applyRangeBorder(sheet, currentRow, currentRow, 2, 8);
    sheet.getRow(currentRow).height = 22;
    currentRow++;

    for (const pdf of pdfTickets) {
      sheet.mergeCells(`B${currentRow}:H${currentRow}`);
      const rowCell = sheet.getCell(`B${currentRow}`);
      const methodLabel = pdf.paymentMethod === 'cash' ? 'EFECTIVO' : 'TARJETA';
      rowCell.value = `${methodLabel} · ${formatIsoDateArg(
        pdf.purchaseDate,
      )} · ${pdf.merchant.toUpperCase()} · ${formatArsCurrency(pdf.totalAmount)} · ${pdf.fileName}`;
      rowCell.fill = AMOUNT_GRAY_FILL;
      rowCell.font = makeCalibriFont({ size: 9, bold: true, colorArgb: 'FF000000' });
      rowCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      applyRangeBorder(sheet, currentRow, currentRow, 2, 8);
      sheet.getRow(currentRow).height = 22;
      currentRow++;
    }
  }
}

/**
 * Dynamically imports exceljs and builds the official corporate workbook
 * containing "Rendicion E.", "Rendicion TC", and "Tickets".
 */
export async function buildPeriodExcelWorkbook(
  input: PeriodReportInput,
): Promise<{ readonly workbook: Workbook; readonly metrics: PeriodReportMetrics }> {
  const excelModule = await import('exceljs');
  const WorkbookConstructor =
    excelModule.Workbook ??
    (excelModule as unknown as { readonly default?: { readonly Workbook?: typeof Workbook } })
      .default?.Workbook;

  if (!WorkbookConstructor) {
    throw new Error('No se pudo inicializar el generador de archivos Excel.');
  }

  const metrics = calculatePeriodReportMetrics(input.expenses, input.pettyCashAdjustments);
  const workbook = new WorkbookConstructor();
  workbook.creator = 'Rendición de Gastos';
  workbook.created = input.generatedAt ?? new Date();

  const adjustmentRows: CorporateDetailRow[] = metrics.sortedAdjustments.map((adjustment) => ({
    merchant: adjustment.provider_label.trim() || 'CAJA CHICA',
    concept: adjustment.concept,
    dateIso: adjustment.adjustment_date,
    receiptNumber: '',
    // Advances/deposits subtract from cash expenses in =SUM(...), returns add positively.
    amount: roundTwoDecimals(-toCashFundImpact(adjustment.amount)),
  }));

  const cashExpenseRows: CorporateDetailRow[] = metrics.cashExpenses.map((expense) => ({
    merchant: expense.merchant,
    concept: expense.concept,
    dateIso: expense.purchase_date,
    receiptNumber: expense.receipt_number?.trim() ?? '',
    amount: roundTwoDecimals(expense.total_amount),
  }));

  const creditCardRows: CorporateDetailRow[] = metrics.creditCardExpenses.map((expense) => ({
    merchant: expense.merchant,
    concept: expense.concept,
    dateIso: expense.purchase_date,
    receiptNumber: expense.receipt_number?.trim() ?? '',
    amount: roundTwoDecimals(expense.total_amount),
  }));

  buildCorporateSheet(workbook, 'Rendicion E.', input, [...adjustmentRows, ...cashExpenseRows]);
  buildCorporateSheet(workbook, 'Rendicion TC', input, creditCardRows);
  buildTicketsSheet(workbook, input);

  return { workbook, metrics };
}

/**
 * Generates the serialized .xlsx ArrayBuffer, target filename, and computed summary metrics.
 */
export async function buildPeriodExcelReport(
  input: PeriodReportInput,
): Promise<GeneratedExcelReport> {
  const { workbook, metrics } = await buildPeriodExcelWorkbook(input);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  const cleanBuffer = toCleanArrayBuffer(rawBuffer as ArrayBuffer | ArrayBufferView);

  return {
    fileName: buildExportFileName(input.fromDate, input.toDate),
    buffer: cleanBuffer,
    metrics,
  };
}
