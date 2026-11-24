import { inject, Injectable } from '@angular/core';
import {
  CreateStatementInput,
  CreditCardStatement,
  ExtractedStatementItem,
  ExtractedStatementResponse,
  StatementLine,
  StatementLineMetadata,
  StatementMetadata,
} from '../models/statement.model';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BILLING_PERIOD_PATTERN = /^\d{4}-\d{2}$/;

interface StatementRowWithLines {
  readonly id: string;
  readonly user_id: string;
  readonly billing_period: string;
  readonly uploaded_at: string;
  readonly status: CreditCardStatement['status'];
  readonly metadata: StatementMetadata | null;
  readonly created_at: string;
  readonly statement_lines?: readonly StatementLine[] | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStatementSortDate(statement: CreditCardStatement): string {
  const closingDate = statement.metadata.closing_date;
  if (typeof closingDate === 'string' && ISO_DATE_PATTERN.test(closingDate)) {
    return closingDate;
  }

  const periodEnd = statement.metadata.statement_period_end;
  if (typeof periodEnd === 'string' && ISO_DATE_PATTERN.test(periodEnd)) {
    return periodEnd;
  }

  return `${statement.billing_period}-01`;
}

/**
 * Service handling AI credit card statement extraction and Supabase statement persistence.
 */
@Injectable({
  providedIn: 'root',
})
export class StatementService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly authService = inject(AuthService);

  /**
   * Calls the extract-statement Edge Function to extract metadata and sanitized line items.
   */
  async extractStatement(
    fileBase64: string,
    mimeType: string,
  ): Promise<ExtractedStatementResponse> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client.functions.invoke<unknown>(
      'extract-statement',
      {
        body: { fileBase64, mimeType },
      },
    );

    if (error) {
      throw new Error(this.mapFunctionInvokeError(error));
    }

    if (!isRecord(data) || !Array.isArray(data['items'])) {
      throw new Error('La respuesta del análisis del resumen tiene un formato inválido.');
    }

    const items: ExtractedStatementItem[] = [];
    for (const rawItem of data['items']) {
      const normalized = this.normalizeExtractedItem(rawItem);
      if (normalized) {
        items.push(normalized);
      }
    }

    return {
      statement_period_start:
        typeof data['statement_period_start'] === 'string' ? data['statement_period_start'] : null,
      statement_period_end:
        typeof data['statement_period_end'] === 'string' ? data['statement_period_end'] : null,
      closing_date: typeof data['closing_date'] === 'string' ? data['closing_date'] : null,
      card_brand: typeof data['card_brand'] === 'string' ? data['card_brand'] : null,
      items,
    };
  }

  /**
   * Persists a statement header (public.statements) and all its lines (public.statement_lines).
   * Cleans up the orphaned parent statement if inserting the child lines fails.
   */
  async saveStatement(input: CreateStatementInput): Promise<CreditCardStatement> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    if (input.items.length === 0) {
      throw new Error('Agregá al menos un consumo antes de guardar el resumen.');
    }

    const userId = await this.resolveAuthenticatedUserId();
    const validatedLines = input.items.map((item, index) => {
      const transactionDate = item.transaction_date.trim();
      if (!ISO_DATE_PATTERN.test(transactionDate)) {
        throw new Error('Todas las líneas deben tener una fecha válida (YYYY-MM-DD).');
      }

      const merchant = item.merchant.trim();
      if (!merchant) {
        throw new Error('Todas las líneas deben tener un comercio o descripción.');
      }

      if (!Number.isFinite(item.amount) || item.amount === 0) {
        throw new Error('Todos los importes deben ser distintos de cero.');
      }

      const roundedAmount = Math.round(item.amount * 100) / 100;
      const currency = item.currency.trim().toUpperCase() || 'ARS';
      const installment = item.installment?.trim() || null;

      return {
        user_id: userId,
        transaction_date: transactionDate,
        coupon_number: item.coupon_number?.trim() || null,
        merchant_raw: merchant,
        amount: roundedAmount,
        matched_expense_id: null,
        match_confidence: 'unmatched' as const,
        line_order: index,
        metadata: {
          currency,
          installment,
          is_fee_or_tax: item.is_fee_or_tax,
        } satisfies StatementLineMetadata,
      };
    });

    const billingPeriod = this.resolveBillingPeriod(input, validatedLines[0].transaction_date);
    const statementMetadata: StatementMetadata = {
      statement_period_start: this.normalizeNullableIsoDate(input.statement_period_start),
      statement_period_end: this.normalizeNullableIsoDate(input.statement_period_end),
      closing_date: this.normalizeNullableIsoDate(input.closing_date),
      card_brand: input.card_brand?.trim() || null,
    };

    const { data: createdStatement, error: statementError } = await this.supabaseService.client
      .from('statements')
      .insert({
        user_id: userId,
        billing_period: billingPeriod,
        status: 'pending',
        metadata: statementMetadata,
      })
      .select()
      .single<StatementRowWithLines>();

    if (statementError || !createdStatement) {
      throw new Error('No se pudo guardar el resumen en la base de datos. Intentá nuevamente.');
    }

    const lineInserts = validatedLines.map((line) => ({
      ...line,
      statement_id: createdStatement.id,
    }));

    let linesResponse: { data: unknown; error: unknown };
    try {
      linesResponse = await this.supabaseService.client
        .from('statement_lines')
        .insert(lineInserts)
        .select();
    } catch (error: unknown) {
      await this.cleanupOrphanedStatement(createdStatement.id);
      throw new Error('No se pudieron guardar los consumos del resumen. Intentá nuevamente.', {
        cause: error,
      });
    }

    if (linesResponse.error || !linesResponse.data) {
      await this.cleanupOrphanedStatement(createdStatement.id);
      throw new Error('No se pudieron guardar los consumos del resumen. Intentá nuevamente.');
    }

    const insertedLines = linesResponse.data as StatementLine[];

    return this.normalizeStatementRow({
      ...createdStatement,
      statement_lines: insertedLines,
    });
  }

  /**
   * Lists saved credit card statements for the authenticated user ordered from newest to oldest.
   */
  async getStatements(): Promise<CreditCardStatement[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client
      .from('statements')
      .select('*, statement_lines(*)')
      .order('billing_period', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los resúmenes importados.');
    }

    const rows = (data ?? []) as StatementRowWithLines[];
    return rows
      .map((row) => this.normalizeStatementRow(row))
      .sort((a, b) => {
        const dateDiff = getStatementSortDate(b).localeCompare(getStatementSortDate(a));
        if (dateDiff !== 0) {
          return dateDiff;
        }
        return b.created_at.localeCompare(a.created_at);
      });
  }

  /**
   * Deletes a statement and cascades removal of its associated statement_lines rows.
   */
  async deleteStatement(statementId: string): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { error } = await this.supabaseService.client
      .from('statements')
      .delete()
      .eq('id', statementId);

    if (error) {
      throw new Error('No se pudo eliminar el resumen. Intentá nuevamente.');
    }
  }

  private normalizeExtractedItem(raw: unknown): ExtractedStatementItem | null {
    if (!isRecord(raw)) {
      return null;
    }

    const merchant = typeof raw['merchant'] === 'string' ? raw['merchant'].trim() : '';
    const amount = typeof raw['amount'] === 'number' ? raw['amount'] : Number.NaN;
    if (!merchant || !Number.isFinite(amount) || amount === 0) {
      return null;
    }

    return {
      transaction_date:
        typeof raw['transaction_date'] === 'string' ? raw['transaction_date'] : null,
      merchant,
      amount: Math.round(amount * 100) / 100,
      currency:
        typeof raw['currency'] === 'string' && raw['currency'].trim()
          ? raw['currency'].trim().toUpperCase()
          : 'ARS',
      installment: typeof raw['installment'] === 'string' && raw['installment'].trim()
        ? raw['installment'].trim()
        : null,
      is_fee_or_tax: raw['is_fee_or_tax'] === true,
    };
  }

  private normalizeStatementRow(row: StatementRowWithLines): CreditCardStatement {
    const rawMetadata = isRecord(row.metadata) ? row.metadata : {};
    const metadata: StatementMetadata = {
      statement_period_start:
        typeof rawMetadata['statement_period_start'] === 'string'
          ? rawMetadata['statement_period_start']
          : null,
      statement_period_end:
        typeof rawMetadata['statement_period_end'] === 'string'
          ? rawMetadata['statement_period_end']
          : null,
      closing_date:
        typeof rawMetadata['closing_date'] === 'string' ? rawMetadata['closing_date'] : null,
      card_brand:
        typeof rawMetadata['card_brand'] === 'string' ? rawMetadata['card_brand'] : null,
    };

    const rawLines = Array.isArray(row.statement_lines) ? row.statement_lines : [];
    const lines = rawLines
      .map((line) => this.normalizeStatementLine(line))
      .sort((a, b) => a.line_order - b.line_order);

    return {
      id: row.id,
      user_id: row.user_id,
      billing_period: row.billing_period,
      uploaded_at: row.uploaded_at,
      status: row.status,
      metadata,
      created_at: row.created_at,
      lines,
    };
  }

  private normalizeStatementLine(line: StatementLine): StatementLine {
    const rawMeta = isRecord(line.metadata) ? line.metadata : {};
    return {
      ...line,
      amount: Number(line.amount),
      line_order: Number(line.line_order ?? 0),
      metadata: {
        currency:
          typeof rawMeta['currency'] === 'string' && rawMeta['currency'].trim()
            ? rawMeta['currency'].trim().toUpperCase()
            : 'ARS',
        installment:
          typeof rawMeta['installment'] === 'string' && rawMeta['installment'].trim()
            ? rawMeta['installment'].trim()
            : null,
        is_fee_or_tax: rawMeta['is_fee_or_tax'] === true,
      },
    };
  }

  private resolveBillingPeriod(input: CreateStatementInput, fallbackDate: string): string {
    const candidates = [
      input.billing_period?.trim(),
      input.closing_date?.trim().slice(0, 7),
      input.statement_period_end?.trim().slice(0, 7),
      input.statement_period_start?.trim().slice(0, 7),
      fallbackDate.slice(0, 7),
    ];

    for (const candidate of candidates) {
      if (candidate && BILLING_PERIOD_PATTERN.test(candidate)) {
        return candidate;
      }
    }

    throw new Error('No se pudo determinar el período del resumen (YYYY-MM).');
  }

  private normalizeNullableIsoDate(value: string | null): string | null {
    const trimmed = value?.trim() ?? '';
    return ISO_DATE_PATTERN.test(trimmed) ? trimmed : null;
  }

  private async resolveAuthenticatedUserId(): Promise<string> {
    const cachedUserId = this.authService.currentUser()?.id;
    if (cachedUserId) {
      return cachedUserId;
    }

    const { data, error } = await this.supabaseService.client.auth.getUser();
    if (error || !data.user) {
      throw new Error('Tu sesión expiró. Iniciá sesión nuevamente para guardar el resumen.');
    }

    return data.user.id;
  }

  private async cleanupOrphanedStatement(statementId: string): Promise<void> {
    try {
      await this.supabaseService.client.from('statements').delete().eq('id', statementId);
    } catch {
      // Best-effort rollback so the line persistence error remains the primary failure.
    }
  }

  private mapFunctionInvokeError(error: unknown): string {
    if (isRecord(error) && isRecord(error['context'])) {
      const status = error['context']['status'];
      if (status === 429) {
        return 'Se alcanzó el límite temporal del análisis con IA. Podés cargar el resumen manualmente.';
      }
      if (status === 413) {
        return 'El archivo supera el límite de 10 MB permitido para el análisis.';
      }
      if (status === 504) {
        return 'El análisis del resumen tardó demasiado. Podés reintentar o cargar las líneas manualmente.';
      }
    }

    return 'No se pudo analizar el resumen automáticamente. Podés editar los datos y agregar consumos manualmente.';
  }
}
