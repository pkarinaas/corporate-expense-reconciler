import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { User } from '@supabase/supabase-js';
import { PettyCashAdjustment } from '../models/petty-cash.model';
import { AuthService } from './auth.service';
import { PettyCashService } from './petty-cash.service';
import { SupabaseService } from './supabase.service';

describe('PettyCashService', () => {
  const sampleAdjustment: PettyCashAdjustment = {
    id: 'adj-1',
    user_id: 'user-1',
    billing_period: '2026-11',
    adjustment_type: 'deposit',
    provider_label: 'AP',
    concept: 'Adelanto caja chica',
    adjustment_date: '2026-11-05',
    amount: -50000,
    metadata: {},
    created_at: '2026-11-05T10:00:00Z',
  };

  function createServiceWithMocks(overrides?: {
    selectResult?: { data: unknown; error: unknown };
    insertResult?: { data: unknown; error: unknown };
    updateResult?: { data: unknown; error: unknown };
    deleteResult?: { error: unknown };
  }) {
    const orderSecondSpy = vi
      .fn()
      .mockResolvedValue(overrides?.selectResult ?? { data: [sampleAdjustment], error: null });
    const orderFirstSpy = vi.fn().mockReturnValue({ order: orderSecondSpy });
    const lteSpy = vi.fn().mockReturnValue({ order: orderFirstSpy });
    const gteSpy = vi.fn().mockReturnValue({ lte: lteSpy });
    const selectListSpy = vi.fn().mockReturnValue({ gte: gteSpy });

    const singleInsertSpy = vi
      .fn()
      .mockResolvedValue(overrides?.insertResult ?? { data: sampleAdjustment, error: null });
    const selectInsertSpy = vi.fn().mockReturnValue({ single: singleInsertSpy });
    const insertSpy = vi.fn().mockReturnValue({ select: selectInsertSpy });

    const singleUpdateSpy = vi
      .fn()
      .mockResolvedValue(overrides?.updateResult ?? { data: sampleAdjustment, error: null });
    const selectUpdateSpy = vi.fn().mockReturnValue({ single: singleUpdateSpy });
    const eqUpdateSpy = vi.fn().mockReturnValue({ select: selectUpdateSpy });
    const updateSpy = vi.fn().mockReturnValue({ eq: eqUpdateSpy });

    const eqDeleteSpy = vi.fn().mockResolvedValue(overrides?.deleteResult ?? { error: null });
    const deleteSpy = vi.fn().mockReturnValue({ eq: eqDeleteSpy });

    const fromSpy = vi.fn().mockReturnValue({
      select: selectListSpy,
      insert: insertSpy,
      update: updateSpy,
      delete: deleteSpy,
    });

    const supabaseMock = {
      isConfigured: true,
      client: {
        from: fromSpy,
        auth: {
          getUser: vi.fn(),
        },
      },
    };

    const authMock: Pick<AuthService, 'currentUser'> = {
      currentUser: signal({ id: 'user-1' } as User),
    };

    TestBed.configureTestingModule({
      providers: [
        PettyCashService,
        { provide: SupabaseService, useValue: supabaseMock },
        { provide: AuthService, useValue: authMock },
      ],
    });

    return {
      service: TestBed.inject(PettyCashService),
      spies: {
        fromSpy,
        gteSpy,
        lteSpy,
        orderFirstSpy,
        orderSecondSpy,
        insertSpy,
        updateSpy,
        eqUpdateSpy,
        deleteSpy,
        eqDeleteSpy,
      },
    };
  }

  it('queries cash_adjustments within date range and coerces numeric amounts', async () => {
    const { service, spies } = createServiceWithMocks({
      selectResult: {
        data: [{ ...sampleAdjustment, amount: '-50000.00' as unknown as number }],
        error: null,
      },
    });

    const items = await service.getAdjustmentsByDateRange('2026-10-25', '2026-11-24');

    expect(spies.fromSpy).toHaveBeenCalledWith('cash_adjustments');
    expect(spies.gteSpy).toHaveBeenCalledWith('adjustment_date', '2026-10-25');
    expect(spies.lteSpy).toHaveBeenCalledWith('adjustment_date', '2026-11-24');
    expect(spies.orderFirstSpy).toHaveBeenCalledWith('adjustment_date', { ascending: false });
    expect(spies.orderSecondSpy).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(items[0]?.amount).toBe(-50000);
  });

  it('rejects invalid date ranges without querying Supabase', async () => {
    const { service, spies } = createServiceWithMocks();

    await expect(service.getAdjustmentsByDateRange('2026-11-25', '2026-11-01')).rejects.toThrow(
      "La fecha 'Desde' no puede ser posterior a 'Hasta'.",
    );
    expect(spies.fromSpy).not.toHaveBeenCalled();
  });

  it('creates an adjustment deriving billing_period and defaulting provider_label to AP', async () => {
    const { service, spies } = createServiceWithMocks();

    const created = await service.createAdjustment({
      adjustment_type: 'deposit',
      concept: '  Reposición noviembre ',
      adjustment_date: '2026-11-05',
      amount: -50000,
    });

    expect(spies.insertSpy).toHaveBeenCalledWith({
      user_id: 'user-1',
      billing_period: '2026-11',
      adjustment_type: 'deposit',
      provider_label: 'AP',
      concept: 'Reposición noviembre',
      adjustment_date: '2026-11-05',
      amount: -50000,
    });
    expect(created.id).toBe('adj-1');
  });

  it('rejects zero adjustment amounts on create', async () => {
    const { service, spies } = createServiceWithMocks();

    await expect(
      service.createAdjustment({
        adjustment_type: 'deposit',
        concept: 'Movimiento inválido',
        adjustment_date: '2026-11-05',
        amount: 0,
      }),
    ).rejects.toThrow('El importe del movimiento debe ser distinto de cero.');
    expect(spies.insertSpy).not.toHaveBeenCalled();
  });

  it('updates an existing adjustment and returns normalized row', async () => {
    const { service, spies } = createServiceWithMocks({
      updateResult: {
        data: { ...sampleAdjustment, concept: 'Saldo inicial', amount: -75000 },
        error: null,
      },
    });

    const updated = await service.updateAdjustment('adj-1', {
      adjustment_type: 'previous_balance',
      provider_label: 'TES',
      concept: ' Saldo inicial ',
      adjustment_date: '2026-11-01',
      amount: -75000.004,
    });

    expect(spies.updateSpy).toHaveBeenCalledWith({
      billing_period: '2026-11',
      adjustment_type: 'previous_balance',
      provider_label: 'TES',
      concept: 'Saldo inicial',
      adjustment_date: '2026-11-01',
      amount: -75000,
    });
    expect(spies.eqUpdateSpy).toHaveBeenCalledWith('id', 'adj-1');
    expect(updated.amount).toBe(-75000);
  });

  it('deletes an adjustment by id', async () => {
    const { service, spies } = createServiceWithMocks();

    await expect(service.deleteAdjustment('adj-1')).resolves.toBeUndefined();
    expect(spies.fromSpy).toHaveBeenCalledWith('cash_adjustments');
    expect(spies.eqDeleteSpy).toHaveBeenCalledWith('id', 'adj-1');
  });
});
