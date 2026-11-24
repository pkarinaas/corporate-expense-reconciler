import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CreateStatementInput, CreditCardStatement } from '../models/statement.model';
import { AuthService } from './auth.service';
import { StatementService } from './statement.service';
import { SupabaseService } from './supabase.service';

describe('StatementService', () => {
  const sampleInput: CreateStatementInput = {
    statement_period_start: '2026-09-25',
    statement_period_end: '2026-10-24',
    closing_date: '2026-10-24',
    card_brand: 'Visa',
    items: [
      {
        transaction_date: '2026-10-02',
        merchant: 'YPF FULL',
        amount: 87018.644,
        currency: 'ars',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-10-12',
        merchant: 'BONIFICACION CONSUMO',
        amount: -5400,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
    ],
  };

  function createServiceWithMocks(overrides?: {
    invokeResult?: { data: unknown; error: unknown };
    statementInsertResult?: { data: unknown; error: unknown };
    linesInsertResult?: { data: unknown; error: unknown };
    statementsSelectResult?: { data: unknown; error: unknown };
    statementDeleteResult?: { error: unknown };
    userId?: string | null;
  }) {
    const invokeSpy = vi.fn().mockResolvedValue(
      overrides?.invokeResult ?? {
        data: {
          statement_period_start: '2026-09-25',
          statement_period_end: '2026-10-24',
          closing_date: '2026-10-24',
          card_brand: 'Visa',
          items: [
            {
              transaction_date: '2026-10-02',
              merchant: 'YPF FULL',
              amount: 87018.64,
              currency: 'ARS',
              installment: null,
              is_fee_or_tax: false,
            },
          ],
        },
        error: null,
      },
    );

    const statementRow = {
      id: 'stmt-1',
      user_id: 'user-1',
      billing_period: '2026-10',
      uploaded_at: '2026-10-25T10:00:00Z',
      status: 'pending',
      metadata: {
        statement_period_start: '2026-09-25',
        statement_period_end: '2026-10-24',
        closing_date: '2026-10-24',
        card_brand: 'Visa',
      },
      created_at: '2026-10-25T10:00:00Z',
    };

    const singleStatementInsertSpy = vi.fn().mockResolvedValue(
      overrides?.statementInsertResult ?? { data: statementRow, error: null },
    );
    const selectStatementInsertSpy = vi.fn().mockReturnValue({ single: singleStatementInsertSpy });
    const statementInsertSpy = vi.fn().mockReturnValue({ select: selectStatementInsertSpy });

    const linesInsertSelectSpy = vi.fn().mockResolvedValue(
      overrides?.linesInsertResult ?? {
        data: [
          {
            id: 'line-1',
            user_id: 'user-1',
            statement_id: 'stmt-1',
            transaction_date: '2026-10-02',
            coupon_number: null,
            merchant_raw: 'YPF FULL',
            amount: '87018.64' as unknown as number,
            matched_expense_id: null,
            match_confidence: 'unmatched',
            line_order: 0,
            metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
            created_at: '2026-10-25T10:00:01Z',
          },
          {
            id: 'line-2',
            user_id: 'user-1',
            statement_id: 'stmt-1',
            transaction_date: '2026-10-12',
            coupon_number: null,
            merchant_raw: 'BONIFICACION CONSUMO',
            amount: -5400,
            matched_expense_id: null,
            match_confidence: 'unmatched',
            line_order: 1,
            metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
            created_at: '2026-10-25T10:00:01Z',
          },
        ],
        error: null,
      },
    );
    const linesInsertSpy = vi.fn().mockReturnValue({ select: linesInsertSelectSpy });

    const orderSecondSpy = vi.fn().mockResolvedValue(
      overrides?.statementsSelectResult ?? { data: [], error: null },
    );
    const orderFirstSpy = vi.fn().mockReturnValue({ order: orderSecondSpy });
    const statementsSelectSpy = vi.fn().mockReturnValue({ order: orderFirstSpy });

    const statementDeleteEqSpy = vi
      .fn()
      .mockResolvedValue(overrides?.statementDeleteResult ?? { error: null });
    const statementDeleteSpy = vi.fn().mockReturnValue({ eq: statementDeleteEqSpy });

    const fromSpy = vi.fn((table: string) => {
      if (table === 'statements') {
        return {
          insert: statementInsertSpy,
          select: statementsSelectSpy,
          delete: statementDeleteSpy,
        };
      }
      return {
        insert: linesInsertSpy,
      };
    });

    const getUserSpy = vi.fn().mockResolvedValue({
      data: { user: overrides?.userId === null ? null : { id: overrides?.userId ?? 'user-1' } },
      error: null,
    });

    const supabaseMock = {
      isConfigured: true,
      client: {
        auth: {
          getUser: getUserSpy,
        },
        functions: {
          invoke: invokeSpy,
        },
        from: fromSpy,
      },
    };

    const authMock: Pick<AuthService, 'currentUser'> = {
      currentUser: signal(null),
    };

    TestBed.configureTestingModule({
      providers: [
        StatementService,
        { provide: SupabaseService, useValue: supabaseMock },
        { provide: AuthService, useValue: authMock },
      ],
    });

    return {
      service: TestBed.inject(StatementService),
      spies: {
        invokeSpy,
        fromSpy,
        statementInsertSpy,
        linesInsertSpy,
        statementsSelectSpy,
        statementDeleteSpy,
        statementDeleteEqSpy,
      },
    };
  }

  it('invokes extract-statement Edge Function and returns normalized statement response', async () => {
    const { service, spies } = createServiceWithMocks();

    const extracted = await service.extractStatement('JVBERi0xLjQK', 'application/pdf');

    expect(spies.invokeSpy).toHaveBeenCalledWith('extract-statement', {
      body: { fileBase64: 'JVBERi0xLjQK', mimeType: 'application/pdf' },
    });
    expect(extracted.card_brand).toBe('Visa');
    expect(extracted.items).toHaveLength(1);
    expect(extracted.items[0]?.amount).toBe(87018.64);
  });

  it('maps 413 payload-too-large error from extract-statement to a Spanish message', async () => {
    const { service } = createServiceWithMocks({
      invokeResult: {
        data: null,
        error: { context: { status: 413 } },
      },
    });

    await expect(service.extractStatement('abc', 'application/pdf')).rejects.toThrow(
      'El archivo supera el límite de 10 MB permitido para el análisis.',
    );
  });

  it('saves statement header and lines cleanly with user_id, billing_period, line_order, and rounded amounts', async () => {
    const { service, spies } = createServiceWithMocks();

    const saved = await service.saveStatement(sampleInput);

    expect(spies.statementInsertSpy).toHaveBeenCalledWith({
      user_id: 'user-1',
      billing_period: '2026-10',
      status: 'pending',
      metadata: {
        statement_period_start: '2026-09-25',
        statement_period_end: '2026-10-24',
        closing_date: '2026-10-24',
        card_brand: 'Visa',
      },
    });

    expect(spies.linesInsertSpy).toHaveBeenCalledWith([
      {
        user_id: 'user-1',
        statement_id: 'stmt-1',
        transaction_date: '2026-10-02',
        coupon_number: null,
        merchant_raw: 'YPF FULL',
        amount: 87018.64,
        matched_expense_id: null,
        match_confidence: 'unmatched',
        line_order: 0,
        metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
      },
      {
        user_id: 'user-1',
        statement_id: 'stmt-1',
        transaction_date: '2026-10-12',
        coupon_number: null,
        merchant_raw: 'BONIFICACION CONSUMO',
        amount: -5400,
        matched_expense_id: null,
        match_confidence: 'unmatched',
        line_order: 1,
        metadata: { currency: 'ARS', installment: null, is_fee_or_tax: false },
      },
    ]);

    expect(saved.lines).toHaveLength(2);
    expect(saved.lines[0]?.amount).toBe(87018.64);
    expect(saved.lines[1]?.amount).toBe(-5400);
  });

  it('cleans up orphaned statement header if inserting statement_lines fails', async () => {
    const { service, spies } = createServiceWithMocks({
      linesInsertResult: { data: null, error: { message: 'insert failed' } },
    });

    await expect(service.saveStatement(sampleInput)).rejects.toThrow(
      'No se pudieron guardar los consumos del resumen. Intentá nuevamente.',
    );

    expect(spies.statementDeleteSpy).toHaveBeenCalled();
    expect(spies.statementDeleteEqSpy).toHaveBeenCalledWith('id', 'stmt-1');
  });

  it('lists statements with nested lines normalized and sorted newest first', async () => {
    const { service, spies } = createServiceWithMocks({
      statementsSelectResult: {
        data: [
          {
            id: 'stmt-older',
            user_id: 'user-1',
            billing_period: '2026-09',
            uploaded_at: '2026-09-25T10:00:00Z',
            status: 'pending',
            metadata: { closing_date: '2026-09-24', card_brand: 'Mastercard' },
            created_at: '2026-09-25T10:00:00Z',
            statement_lines: [
              {
                id: 'l-2',
                user_id: 'user-1',
                statement_id: 'stmt-older',
                transaction_date: '2026-09-10',
                coupon_number: null,
                merchant_raw: 'SEGUNDO',
                amount: '2000.00',
                matched_expense_id: null,
                match_confidence: 'unmatched',
                line_order: 1,
                metadata: {},
                created_at: '2026-09-25T10:00:00Z',
              },
              {
                id: 'l-1',
                user_id: 'user-1',
                statement_id: 'stmt-older',
                transaction_date: '2026-09-02',
                coupon_number: null,
                merchant_raw: 'PRIMERO',
                amount: '1000.50',
                matched_expense_id: null,
                match_confidence: 'unmatched',
                line_order: 0,
                metadata: { currency: 'USD', is_fee_or_tax: true },
                created_at: '2026-09-25T10:00:00Z',
              },
            ],
          },
          {
            id: 'stmt-newer',
            user_id: 'user-1',
            billing_period: '2026-10',
            uploaded_at: '2026-10-25T10:00:00Z',
            status: 'pending',
            metadata: { closing_date: '2026-10-24', card_brand: 'Visa' },
            created_at: '2026-10-25T10:00:00Z',
            statement_lines: [],
          },
        ],
        error: null,
      },
    });

    const result: CreditCardStatement[] = await service.getStatements();

    expect(spies.statementsSelectSpy).toHaveBeenCalledWith('*, statement_lines(*)');
    expect(result[0]?.id).toBe('stmt-newer');
    expect(result[1]?.id).toBe('stmt-older');
    expect(result[1]?.lines[0]?.merchant_raw).toBe('PRIMERO');
    expect(result[1]?.lines[0]?.amount).toBe(1000.5);
    expect(result[1]?.lines[1]?.merchant_raw).toBe('SEGUNDO');
  });

  it('deletes a statement by id', async () => {
    const { service, spies } = createServiceWithMocks();
    await expect(service.deleteStatement('stmt-1')).resolves.toBeUndefined();
    expect(spies.statementDeleteEqSpy).toHaveBeenCalledWith('id', 'stmt-1');
  });

  it('throws a Spanish error when deleting a statement fails', async () => {
    const { service } = createServiceWithMocks({
      statementDeleteResult: { error: { message: 'RLS failure' } },
    });

    await expect(service.deleteStatement('stmt-1')).rejects.toThrow(
      'No se pudo eliminar el resumen. Intentá nuevamente.',
    );
  });
});
