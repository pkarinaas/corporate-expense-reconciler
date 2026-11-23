import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  CreatePettyCashAdjustmentInput,
  PettyCashAdjustment,
  UpdatePettyCashAdjustmentInput,
} from '../../../../core/models/petty-cash.model';
import { PettyCashService } from '../../../../core/services/petty-cash.service';
import { PettyCashSection } from './petty-cash-section';

describe('PettyCashSection', () => {
  let fixture: ComponentFixture<PettyCashSection>;

  let getAdjustmentsByDateRangeSpy: ReturnType<
    typeof vi.fn<(fromDate: string, toDate: string) => Promise<PettyCashAdjustment[]>>
  >;
  let createAdjustmentSpy: ReturnType<
    typeof vi.fn<(input: CreatePettyCashAdjustmentInput) => Promise<PettyCashAdjustment>>
  >;
  let updateAdjustmentSpy: ReturnType<
    typeof vi.fn<(id: string, input: UpdatePettyCashAdjustmentInput) => Promise<PettyCashAdjustment>>
  >;
  let deleteAdjustmentSpy: ReturnType<typeof vi.fn<(id: string) => Promise<void>>>;

  const sampleAdjustments: PettyCashAdjustment[] = [
    {
      id: 'adj-1',
      user_id: 'user-1',
      billing_period: '2026-11',
      adjustment_type: 'deposit',
      provider_label: 'AP',
      concept: 'Adelanto mensual',
      adjustment_date: '2026-11-05',
      amount: -60000,
      metadata: {},
      created_at: '2026-11-05T10:00:00Z',
    },
  ];

  beforeEach(async () => {
    getAdjustmentsByDateRangeSpy = vi
      .fn<(fromDate: string, toDate: string) => Promise<PettyCashAdjustment[]>>()
      .mockResolvedValue(sampleAdjustments);
    createAdjustmentSpy = vi.fn<
      (input: CreatePettyCashAdjustmentInput) => Promise<PettyCashAdjustment>
    >();
    updateAdjustmentSpy = vi.fn<
      (id: string, input: UpdatePettyCashAdjustmentInput) => Promise<PettyCashAdjustment>
    >();
    deleteAdjustmentSpy = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);

    const pettyCashServiceMock: Pick<
      PettyCashService,
      'getAdjustmentsByDateRange' | 'createAdjustment' | 'updateAdjustment' | 'deleteAdjustment'
    > = {
      getAdjustmentsByDateRange: getAdjustmentsByDateRangeSpy,
      createAdjustment: createAdjustmentSpy,
      updateAdjustment: updateAdjustmentSpy,
      deleteAdjustment: deleteAdjustmentSpy,
    };

    await TestBed.configureTestingModule({
      imports: [PettyCashSection],
      providers: [{ provide: PettyCashService, useValue: pettyCashServiceMock }],
    }).compileComponents();

    fixture = TestBed.createComponent(PettyCashSection);
    fixture.componentRef.setInput('fromDate', '2026-11-01');
    fixture.componentRef.setInput('toDate', '2026-11-30');
    fixture.componentRef.setInput('cashExpensesTotal', 14800);
    await fixture.whenStable();
  });

  it('computes reactive balance and switches status between Disponible and A reintegrar', async () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(getAdjustmentsByDateRangeSpy).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
    expect(element.textContent).toContain('$ 60.000,00');
    expect(element.textContent).toContain('$ 14.800,00');
    expect(element.textContent).toContain('$ 45.200,00');
    expect(element.textContent).toContain('Disponible');
    expect(element.querySelector('.summary-amount-balance.balance-positive')).toBeTruthy();

    fixture.componentRef.setInput('cashExpensesTotal', 70000);
    await fixture.whenStable();

    expect(element.textContent).toContain('-$ 10.000,00');
    expect(element.textContent).toContain('A reintegrar');
    expect(element.querySelector('.summary-amount-balance.balance-negative')).toBeTruthy();
  });

  it('validates create modal form and adds a new adjustment updating balance immediately', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const newBtn = element.querySelector('.section-header .btn-primary') as HTMLButtonElement;
    newBtn.click();
    await fixture.whenStable();

    const form = element.querySelector('.adjustment-form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createAdjustmentSpy).not.toHaveBeenCalled();
    expect(element.textContent).toContain('El concepto es obligatorio.');
    expect(element.textContent).toContain('El importe es obligatorio.');

    createAdjustmentSpy.mockResolvedValue({
      id: 'adj-2',
      user_id: 'user-1',
      billing_period: '2026-11',
      adjustment_type: 'deposit',
      provider_label: 'AP',
      concept: 'Reposición extra',
      adjustment_date: '2026-11-12',
      amount: -20000,
      metadata: {},
      created_at: '2026-11-12T10:00:00Z',
    });

    const conceptInput = element.querySelector('#petty-cash-concept') as HTMLInputElement;
    conceptInput.value = 'Reposición extra';
    conceptInput.dispatchEvent(new Event('input'));

    const dateInput = element.querySelector('#petty-cash-date') as HTMLInputElement;
    dateInput.value = '2026-11-12';
    dateInput.dispatchEvent(new Event('input'));

    const amountInput = element.querySelector('#petty-cash-amount') as HTMLInputElement;
    amountInput.value = '20000';
    amountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createAdjustmentSpy).toHaveBeenCalledWith({
      adjustment_type: 'deposit',
      concept: 'Reposición extra',
      adjustment_date: '2026-11-12',
      amount: -20000,
      provider_label: 'AP',
    });
    expect(element.textContent).toContain('Reposición extra');
    expect(element.textContent).toContain('$ 80.000,00');
    expect(element.textContent).toContain('$ 65.200,00');
  });

  it('opens delete confirmation modal, deletes movement, and recalculates balance', async () => {
    const element = fixture.nativeElement as HTMLElement;
    const deleteBtn = element.querySelector('.action-btn-danger') as HTMLButtonElement;
    deleteBtn.click();
    await fixture.whenStable();

    const description = element.querySelector('.delete-description');
    expect(description?.textContent).toContain('Adelanto mensual');
    expect(description?.textContent).toContain('+$ 60.000,00');

    const confirmBtn = element.querySelector('.btn-danger') as HTMLButtonElement;
    confirmBtn.click();
    await fixture.whenStable();

    expect(deleteAdjustmentSpy).toHaveBeenCalledWith('adj-1');
    expect(element.textContent).toContain('No hay movimientos de caja chica en este período.');
    expect(element.textContent).toContain('-$ 14.800,00');
    expect(element.textContent).toContain('A reintegrar');
  });
});
