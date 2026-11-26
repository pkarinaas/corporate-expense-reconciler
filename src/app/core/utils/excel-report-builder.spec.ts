import type { CellFormulaValue } from 'exceljs';
import { Expense } from '../models/expense.model';
import { PettyCashAdjustment } from '../models/petty-cash.model';
import {
  buildExportFileName,
  buildPeriodExcelReport,
  buildPeriodExcelWorkbook,
  calculatePeriodReportMetrics,
  scaleTicketDimensions,
} from './excel-report-builder';

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'exp-1',
    user_id: 'user-1',
    merchant: 'YPF S.A.',
    concept: 'Combustible',
    purchase_date: '2026-10-15',
    receipt_number: '0004-00012345',
    total_amount: 45200,
    currency: 'ARS',
    payment_method: 'credit_card',
    receipt_storage_path: null,
    status: 'matched',
    metadata: {},
    created_at: '2026-10-15T12:00:00Z',
    ...overrides,
  };
}

function makeAdjustment(overrides: Partial<PettyCashAdjustment> = {}): PettyCashAdjustment {
  return {
    id: 'adj-1',
    user_id: 'user-1',
    billing_period: '2026-10',
    adjustment_type: 'deposit',
    provider_label: 'AP',
    concept: 'Adelanto fondo fijo',
    adjustment_date: '2026-10-01',
    amount: -300000,
    metadata: {},
    created_at: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

describe('excel-report-builder', () => {
  it('calculates totals, payment-method splits, and petty cash balance for positive and negative balances', () => {
    const expenses = [
      makeExpense({
        id: 'tc-2',
        purchase_date: '2026-10-20',
        total_amount: 15000,
        status: 'pending',
      }),
      makeExpense({
        id: 'tc-1',
        purchase_date: '2026-10-05',
        total_amount: 35000.5,
        status: 'matched',
      }),
      makeExpense({
        id: 'cash-1',
        payment_method: 'cash',
        purchase_date: '2026-10-12',
        merchant: 'Peaje',
        total_amount: 12000,
        status: 'pending',
      }),
    ];
    const adjustments = [makeAdjustment({ amount: -50000 })];

    const positiveMetrics = calculatePeriodReportMetrics(expenses, adjustments);
    expect(positiveMetrics.creditCardExpenses.map((e) => e.id)).toEqual(['tc-1', 'tc-2']);
    expect(positiveMetrics.creditCardTotal).toBe(50000.5);
    expect(positiveMetrics.creditCardMatchedCount).toBe(1);
    expect(positiveMetrics.creditCardPendingCount).toBe(1);
    expect(positiveMetrics.cashTotal).toBe(12000);
    expect(positiveMetrics.grandTotalExpenses).toBe(62000.5);
    expect(positiveMetrics.pettyCashAdjustmentsTotal).toBe(50000);
    expect(positiveMetrics.pettyCashBalance).toBe(38000);
    expect(positiveMetrics.isPettyCashPositiveOrZero).toBe(true);
    expect(positiveMetrics.pettyCashStatusLabel).toBe('Saldo disponible');

    const negativeMetrics = calculatePeriodReportMetrics(expenses, [
      makeAdjustment({ amount: -5000 }),
    ]);
    expect(negativeMetrics.pettyCashBalance).toBe(-7000);
    expect(negativeMetrics.isPettyCashPositiveOrZero).toBe(false);
    expect(negativeMetrics.pettyCashStatusLabel).toBe('Saldo a reintegrar');
  });

  it('builds corporate Rendicion E. and Rendicion TC sheets with header, negative advances, SUM formula, and signature block', async () => {
    const expenses = [
      makeExpense({
        id: 'tc-late',
        merchant: 'Shell Box',
        concept: 'Nafta',
        purchase_date: '2026-10-22',
        total_amount: 20000,
        status: 'pending',
      }),
      makeExpense({
        id: 'tc-early',
        merchant: 'Aerolineas',
        concept: 'Pasaje',
        purchase_date: '2026-10-03',
        total_amount: 80000,
        status: 'matched',
      }),
      makeExpense({
        id: 'cash-1',
        merchant: 'Kiosco Central',
        concept: 'Agua',
        purchase_date: '2026-10-10',
        receipt_number: null,
        total_amount: 42959,
        payment_method: 'cash',
        status: 'pending',
      }),
    ];
    const adjustments = [
      makeAdjustment({
        id: 'adj-prev',
        provider_label: 'CAJA CHICA',
        concept: 'Saldo anterior',
        adjustment_date: '2026-10-01',
        amount: -300000,
      }),
    ];

    const { workbook } = await buildPeriodExcelWorkbook({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      sector: 'servicio tecnico',
      collaborator: 'Juan Perez',
      expenses,
      pettyCashAdjustments: adjustments,
    });

    expect(workbook.worksheets.map((ws) => ws.name)).toEqual([
      'Rendicion E.',
      'Rendicion TC',
      'Tickets',
    ]);

    const cashSheet = workbook.getWorksheet('Rendicion E.')!;
    expect(cashSheet.getColumn(1).width).toBe(3);
    expect(cashSheet.getColumn(2).width).toBe(36);
    expect(cashSheet.getColumn(7).width).toBe(15);

    expect(cashSheet.getCell('B2').value).toBe('RENDICION FONDO FIJO');
    expect(cashSheet.getCell('B2').font).toMatchObject({
      name: 'Calibri',
      size: 11,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cashSheet.getCell('B2').alignment).toMatchObject({
      horizontal: 'center',
      vertical: 'middle',
    });

    expect(cashSheet.getCell('B3').value).toBe('SECTOR/COLABORADOR');
    expect(cashSheet.getCell('C3').value).toBe('SERVICIO TECNICO');
    expect(cashSheet.getCell('D3').value).toBe('JUAN PEREZ');
    expect(cashSheet.getCell('B4').value).toBe('FECHA DESDE');
    expect(cashSheet.getCell('C4').value).toBe('DESDE EL 01/10/26 HASTA 31/10/26');
    for (const ref of ['B3', 'C3', 'D3', 'B4', 'C4']) {
      expect(cashSheet.getCell(ref).font).toMatchObject({
        name: 'Calibri',
        size: 10,
        bold: true,
        italic: true,
        color: { argb: 'FF000000' },
      });
      expect(cashSheet.getCell(ref).alignment).toMatchObject({
        horizontal: 'center',
        vertical: 'middle',
      });
    }

    expect(cashSheet.getCell('B6').value).toBe('DETALLE DE GASTOS');
    expect(cashSheet.getCell('B6').font).toMatchObject({
      name: 'Calibri',
      size: 11,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cashSheet.getCell('B6').alignment).toMatchObject({
      horizontal: 'center',
      vertical: 'middle',
    });
    expect(cashSheet.getCell('B8').value).toBe('RAZON SOCIAL');
    expect(cashSheet.getCell('C8').value).toBe('Concepto');
    expect(cashSheet.getCell('E8').value).toBe('FECHA');
    expect(cashSheet.getCell('F8').value).toBe('N° DE COMP');
    expect(cashSheet.getCell('G8').value).toBe('TOTAL');

    // Magenta corporate fill on B8
    expect(cashSheet.getCell('B8').fill).toMatchObject({
      type: 'pattern',
      fgColor: { argb: 'FFE0228E' },
    });

    // Row 9: petty cash adjustment first in negative (-300000)
    expect(cashSheet.getCell('B9').value).toBe('CAJA CHICA');
    expect(cashSheet.getCell('C9').value).toBe('Saldo anterior');
    expect(cashSheet.getCell('E9').value).toBeInstanceOf(Date);
    expect(cashSheet.getCell('G9').value).toBe(-300000);
    expect(cashSheet.getCell('G9').fill).toMatchObject({
      type: 'pattern',
      fgColor: { argb: 'FFD1D3D4' },
    });

    // Row 10: cash expense positive (42959)
    expect(cashSheet.getCell('B10').value).toBe('Kiosco Central');
    expect(cashSheet.getCell('G10').value).toBe(42959);

    // Row 11: Total row with SUM(G9:G10) = -257041
    const cashNoticeCell = cashSheet.getCell('B11');
    expect(cashNoticeCell.value).toBe(
      'ES REQUISITO ENVIAR JUNTO CON EL EXCEL LOS COMPROBANTES ',
    );
    expect(cashNoticeCell.fill).toMatchObject({
      type: 'pattern',
      fgColor: { argb: 'FFD1D3D4' },
    });
    expect(cashNoticeCell.font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: false,
      color: { argb: 'FF000000' },
    });
    expect(cashNoticeCell.alignment).toMatchObject({
      horizontal: 'center',
      vertical: 'middle',
    });
    expect(cashSheet.getCell('F11').value).toBe('TOTAL');
    expect(cashSheet.getCell('F11').font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cashSheet.getCell('G11').font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    const cashFormula = cashSheet.getCell('G11').value as CellFormulaValue;
    expect(cashFormula.formula).toBe('SUM(G9:G10)');
    expect(cashFormula.result).toBe(-257041);

    // Signature block starting at row 14 (11 + 3)
    expect(cashSheet.getCell('B14').value).toBe('CONFECCIONÓ');
    expect(cashSheet.getCell('D14').value).toBe('APROBÓ');
    expect(cashSheet.getCell('B15').value).toBe('Juan Perez');
    expect(cashSheet.getCell('D15').value).toBe('Nombre y Apellido');
    expect(cashSheet.getCell('B15').font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FF000000' },
    });
    expect(cashSheet.getCell('D15').font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FF000000' },
    });
    expect(cashSheet.getCell('B16').value).toBe('inserte firma');
    expect(cashSheet.getCell('D16').value).toBe('inserte firma');

    // Sheet 2: Rendicion TC
    const cardSheet = workbook.getWorksheet('Rendicion TC')!;
    expect(cardSheet.getCell('B2').font).toMatchObject({
      size: 11,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cardSheet.getCell('B2').alignment).toMatchObject({
      horizontal: 'center',
      vertical: 'middle',
    });
    for (const ref of ['B3', 'C3', 'D3', 'B4', 'C4']) {
      expect(cardSheet.getCell(ref).font).toMatchObject({
        size: 10,
        bold: true,
        italic: true,
        color: { argb: 'FF000000' },
      });
      expect(cardSheet.getCell(ref).alignment).toMatchObject({
        horizontal: 'center',
        vertical: 'middle',
      });
    }
    expect(cardSheet.getCell('B6').font).toMatchObject({
      size: 11,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cardSheet.getCell('B9').value).toBe('Aerolineas');
    expect(cardSheet.getCell('G9').value).toBe(80000);
    expect(cardSheet.getCell('B10').value).toBe('Shell Box');
    expect(cardSheet.getCell('G10').value).toBe(20000);
    const cardNoticeCell = cardSheet.getCell('B11');
    expect(cardNoticeCell.fill).toMatchObject({
      type: 'pattern',
      fgColor: { argb: 'FFD1D3D4' },
    });
    expect(cardNoticeCell.font).toMatchObject({
      name: 'Calibri',
      size: 10,
      bold: false,
      color: { argb: 'FF000000' },
    });
    expect(cardNoticeCell.alignment).toMatchObject({
      horizontal: 'center',
      vertical: 'middle',
    });
    expect(cardSheet.getCell('F11').font).toMatchObject({
      size: 10,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cardSheet.getCell('G11').font).toMatchObject({
      size: 10,
      bold: true,
      italic: true,
      color: { argb: 'FFFFFFFF' },
    });
    expect(cardSheet.getCell('B15').font).toMatchObject({
      size: 10,
      bold: true,
      color: { argb: 'FF000000' },
    });
    expect(cardSheet.getCell('D15').font).toMatchObject({
      size: 10,
      bold: true,
      color: { argb: 'FF000000' },
    });
    const cardFormula = cardSheet.getCell('G11').value as CellFormulaValue;
    expect(cardFormula.formula).toBe('SUM(G9:G10)');
    expect(cardFormula.result).toBe(100000);
  });

  it('keeps an empty bordered row 9 and valid SUM(G9:G9) formula when a sheet has no entries', async () => {
    const { workbook } = await buildPeriodExcelWorkbook({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      expenses: [],
      pettyCashAdjustments: [],
    });

    const cardSheet = workbook.getWorksheet('Rendicion TC')!;
    expect(cardSheet.getCell('D3').value).toBe('NOMBRE EMPLEADO');
    expect(cardSheet.getCell('B14').value).toBe('Nombre y Apellido');
    const formulaValue = cardSheet.getCell('G10').value as CellFormulaValue;
    expect(formulaValue.formula).toBe('SUM(G9:G9)');
    // ExcelJS omits falsy numeric cached results (0) from the getter object while Excel evaluates SUM(G9:G9) as 0.
    expect(formulaValue.result ?? 0).toBe(0);

    const ticketsSheet = workbook.getWorksheet('Tickets')!;
    expect(ticketsSheet.getCell('B2').value).toBe(
      'COMPROBANTES DE GASTOS — DESDE EL 01/10/26 HASTA 31/10/26',
    );
    expect(ticketsSheet.getCell('B4').value).toBe(
      'No se encontraron comprobantes con imagen adjunta para el período seleccionado.',
    );
  });

  it('embeds ticket images in a 2-column grid on Tickets sheet and scales proportionally', async () => {
    expect(scaleTicketDimensions(1600, 1200, 320, 420)).toEqual({ width: 320, height: 240 });
    expect(scaleTicketDimensions(200, 300, 320, 420)).toEqual({ width: 200, height: 300 });
    expect(scaleTicketDimensions(600, 1200, 320, 420)).toEqual({ width: 210, height: 420 });

    const jpegBuffer = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).buffer;
    const pngBuffer = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer;

    const { workbook } = await buildPeriodExcelWorkbook({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      expenses: [],
      pettyCashAdjustments: [],
      tickets: [
        {
          expenseId: 'cash-1',
          paymentMethod: 'cash',
          purchaseDate: '2026-10-10',
          merchant: 'Kiosco Central',
          totalAmount: 3500,
          buffer: jpegBuffer,
          extension: 'jpeg',
          width: 640,
          height: 480,
        },
        {
          expenseId: 'tc-1',
          paymentMethod: 'credit_card',
          purchaseDate: '2026-10-15',
          merchant: 'YPF S.A.',
          totalAmount: 45200,
          buffer: pngBuffer,
          extension: 'png',
          width: 800,
          height: 1200,
        },
      ],
    });

    const ticketsSheet = workbook.getWorksheet('Tickets')!;
    expect(ticketsSheet.getCell('B4').value).toBe(
      'EFECTIVO · 10/10/2026 · KIOSCO CENTRAL · $ 3.500,00',
    );
    expect(ticketsSheet.getCell('F4').value).toBe(
      'TARJETA · 15/10/2026 · YPF S.A. · $ 45.200,00',
    );
    expect(ticketsSheet.getImages()).toHaveLength(2);

    const serialized = await buildPeriodExcelReport({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      expenses: [],
      pettyCashAdjustments: [],
      tickets: [
        {
          expenseId: 'cash-1',
          paymentMethod: 'cash',
          purchaseDate: '2026-10-10',
          merchant: 'Kiosco Central',
          totalAmount: 3500,
          buffer: jpegBuffer,
          extension: 'jpeg',
          width: 320,
          height: 240,
        },
      ],
    });
    expect(serialized.buffer.byteLength).toBeGreaterThan(1000);
  });

  it('serializes a valid .xlsx ArrayBuffer and builds the expected filename', async () => {
    expect(buildExportFileName('2026-10-01', '2026-10-31')).toBe(
      'rendicion_gastos_2026-10-01_a_2026-10-31.xlsx',
    );

    const report = await buildPeriodExcelReport({
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      expenses: [makeExpense()],
      pettyCashAdjustments: [],
    });

    expect(report.fileName).toBe('rendicion_gastos_2026-10-01_a_2026-10-31.xlsx');
    expect(report.buffer.byteLength).toBeGreaterThan(1000);
    const headerBytes = new Uint8Array(report.buffer.slice(0, 2));
    expect(Array.from(headerBytes)).toEqual([0x50, 0x4b]);
  });
});
