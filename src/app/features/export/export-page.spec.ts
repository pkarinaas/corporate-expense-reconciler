import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Expense } from '../../core/models/expense.model';
import { PettyCashAdjustment } from '../../core/models/petty-cash.model';
import {
  ExcelDownloadResult,
  ExportReportService,
  LoadedPeriodData,
} from '../../core/services/export-report.service';
import { PeriodReportInput } from '../../core/utils/excel-report-builder';
import { ExportPage } from './export-page';

describe('ExportPage', () => {
  let fixture: ComponentFixture<ExportPage>;

  let loadPeriodDataSpy: ReturnType<
    typeof vi.fn<(fromDate: string, toDate: string) => Promise<LoadedPeriodData>>
  >;
  let downloadExcelSpy: ReturnType<
    typeof vi.fn<(input: PeriodReportInput) => Promise<ExcelDownloadResult>>
  >;

  const sampleData: LoadedPeriodData = {
    expenses: [
      {
        id: 'tc-1',
        user_id: 'user-1',
        merchant: 'YPF S.A.',
        concept: 'Combustible',
        purchase_date: '2026-11-10',
        receipt_number: '0004-00012345',
        total_amount: 45000,
        currency: 'ARS',
        payment_method: 'credit_card',
        receipt_storage_path: null,
        status: 'matched',
        metadata: {},
        created_at: '2026-11-10T10:00:00Z',
      },
      {
        id: 'tc-2',
        user_id: 'user-1',
        merchant: 'Cabify',
        concept: 'Traslado',
        purchase_date: '2026-11-12',
        receipt_number: null,
        total_amount: 5000,
        currency: 'ARS',
        payment_method: 'credit_card',
        receipt_storage_path: null,
        status: 'pending',
        metadata: {},
        created_at: '2026-11-12T10:00:00Z',
      },
      {
        id: 'cash-1',
        user_id: 'user-1',
        merchant: 'Libreria',
        concept: 'Resma',
        purchase_date: '2026-11-14',
        receipt_number: null,
        total_amount: 10000,
        currency: 'ARS',
        payment_method: 'cash',
        receipt_storage_path: null,
        status: 'pending',
        metadata: {},
        created_at: '2026-11-14T10:00:00Z',
      },
    ],
    pettyCashAdjustments: [
      {
        id: 'adj-1',
        user_id: 'user-1',
        billing_period: '2026-11',
        adjustment_type: 'deposit',
        provider_label: 'AP',
        concept: 'Adelanto mensual',
        adjustment_date: '2026-11-01',
        amount: -30000,
        metadata: {},
        created_at: '2026-11-01T09:00:00Z',
      },
    ],
  };

  async function setupPage(data: LoadedPeriodData = sampleData) {
    loadPeriodDataSpy = vi
      .fn<(fromDate: string, toDate: string) => Promise<LoadedPeriodData>>()
      .mockResolvedValue(data);
    downloadExcelSpy = vi
      .fn<(input: PeriodReportInput) => Promise<ExcelDownloadResult>>()
      .mockResolvedValue({
        fileName: 'rendicion_gastos_2026-11-01_a_2026-11-30.xlsx',
        embeddedCount: 2,
        pdfCount: 0,
        missingCount: 1,
        failedCount: 0,
        pdfAttachments: [],
      });

    const mockService: Pick<ExportReportService, 'loadPeriodData' | 'downloadExcelReport'> = {
      loadPeriodData: loadPeriodDataSpy,
      downloadExcelReport: downloadExcelSpy,
    };

    await TestBed.configureTestingModule({
      imports: [ExportPage],
      providers: [{ provide: ExportReportService, useValue: mockService }],
    }).compileComponents();

    fixture = TestBed.createComponent(ExportPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  function clickTab(labelPrefix: string): void {
    const element = fixture.nativeElement as HTMLElement;
    const target = Array.from(element.querySelectorAll('.tab-btn')).find((btn) =>
      btn.textContent?.trim().startsWith(labelPrefix),
    ) as HTMLButtonElement | undefined;
    if (!target) {
      throw new Error(`Tab "${labelPrefix}" not found.`);
    }
    target.click();
  }

  it('displays computed consolidated metrics, pending reconciliation warning, and preview tabs', async () => {
    await setupPage();
    const element = fixture.nativeElement as HTMLElement;

    expect(loadPeriodDataSpy).toHaveBeenCalledTimes(1);
    expect(element.textContent).toContain('Hay 1 gasto de tarjeta sin conciliar en este período.');
    // Grand total: 45000 + 5000 + 10000 = 60000
    expect(element.textContent).toContain('$ 60.000,00');
    // Credit card: 50000 (1/2 conciliados)
    expect(element.textContent).toContain('$ 50.000,00');
    expect(element.textContent).toContain('1/2 conciliados');
    // Cash: 10000, Petty cash balance: 30000 - 10000 = 20000 (Disponible)
    expect(element.textContent).toContain('$ 10.000,00');
    expect(element.textContent).toContain('$ 20.000,00');
    expect(element.textContent).toContain('Disponible');

    expect(element.textContent).toContain('YPF S.A.');

    clickTab('Efectivo');
    fixture.detectChanges();
    expect(element.textContent).toContain('Libreria');

    clickTab('Caja chica');
    fixture.detectChanges();
    expect(element.textContent).toContain('Adelanto mensual');
  });

  it('validates fromDate <= toDate inline without querying Supabase and disables export button', async () => {
    await setupPage();
    const element = fixture.nativeElement as HTMLElement;
    const fromInput = element.querySelector('#export-from-date') as HTMLInputElement;
    const toInput = element.querySelector('#export-to-date') as HTMLInputElement;

    toInput.value = '2026-12-01';
    toInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    loadPeriodDataSpy.mockClear();

    fromInput.value = '2026-12-05';
    fromInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(element.textContent).toContain("La fecha 'Desde' no puede ser posterior a 'Hasta'.");
    expect(loadPeriodDataSpy).not.toHaveBeenCalled();

    const downloadButton = Array.from(element.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Descargar Excel'),
    ) as HTMLButtonElement;
    expect(downloadButton.disabled).toBe(true);
  });

  it('disables Excel download when the selected period has neither expenses nor adjustments', async () => {
    const emptyExpenses: Expense[] = [];
    const emptyAdjustments: PettyCashAdjustment[] = [];
    await setupPage({ expenses: emptyExpenses, pettyCashAdjustments: emptyAdjustments });

    const element = fixture.nativeElement as HTMLElement;
    const downloadButton = Array.from(element.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Descargar Excel'),
    ) as HTMLButtonElement;

    expect(downloadButton.disabled).toBe(true);
    expect(element.textContent).toContain('No hay gastos con tarjeta de crédito en este período.');
  });

  it('triggers Excel download via ExportReportService with active range, persisted header fields, and period data', async () => {
    localStorage.setItem('cer_export_sector', 'VENTAS');
    localStorage.setItem('cer_export_collaborator', 'Ana Gomez');

    await setupPage();
    const element = fixture.nativeElement as HTMLElement;
    const sectorInput = element.querySelector('#export-sector') as HTMLInputElement;
    const collaboratorInput = element.querySelector('#export-collaborator') as HTMLInputElement;

    expect(sectorInput.value).toBe('VENTAS');
    expect(collaboratorInput.value).toBe('Ana Gomez');

    sectorInput.value = 'SERVICIO TECNICO';
    sectorInput.dispatchEvent(new Event('input'));
    collaboratorInput.value = 'Juan Perez';
    collaboratorInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(localStorage.getItem('cer_export_sector')).toBe('SERVICIO TECNICO');
    expect(localStorage.getItem('cer_export_collaborator')).toBe('Juan Perez');

    const downloadButton = Array.from(element.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Descargar Excel'),
    ) as HTMLButtonElement;

    expect(downloadButton.disabled).toBe(false);
    downloadButton.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(downloadExcelSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sector: 'SERVICIO TECNICO',
        collaborator: 'Juan Perez',
        expenses: sampleData.expenses,
        pettyCashAdjustments: sampleData.pettyCashAdjustments,
      }),
    );
    expect(element.textContent).toContain('Archivo generado:');
    expect(element.textContent).toContain(
      'Excel descargado con 2 comprobantes. 1 gasto no tenía imagen adjunta.',
    );

    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const printButton = Array.from(element.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Imprimir / PDF'),
    ) as HTMLButtonElement;
    expect(printButton.disabled).toBe(false);
    printButton.click();
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
