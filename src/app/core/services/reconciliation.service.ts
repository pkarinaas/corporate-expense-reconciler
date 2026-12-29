import { inject, Injectable } from '@angular/core';
import { CreateExpenseInput, Expense } from '../models/expense.model';
import { StatementStatus } from '../models/statement.model';
import { ExpenseService } from './expense.service';
import { SupabaseService } from './supabase.service';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface MatchLinkPair {
  readonly statementLineId: string;
  readonly expenseId: string;
}

export interface BulkUnlinkResult {
  readonly unlinkedPairs: readonly MatchLinkPair[];
  readonly failedPairs: readonly MatchLinkPair[];
}

/**
 * Service handling Supabase queries and atomic-safe link/unlink mutations
 * between credit card statement lines and credit card expenses.
 */
@Injectable({
  providedIn: 'root',
})
export class ReconciliationService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly expenseService = inject(ExpenseService);

  /**
   * Fetches user credit card expenses within an inclusive [fromDate, toDate] window.
   */
  async getCandidateCreditCardExpenses(fromDate: string, toDate: string): Promise<Expense[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const normalizedFrom = fromDate.trim();
    const normalizedTo = toDate.trim();
    if (!ISO_DATE_PATTERN.test(normalizedFrom) || !ISO_DATE_PATTERN.test(normalizedTo)) {
      throw new Error('La ventana de fechas para conciliar debe tener formato YYYY-MM-DD.');
    }

    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .select('*')
      .eq('payment_method', 'credit_card')
      .gte('purchase_date', normalizedFrom)
      .lte('purchase_date', normalizedTo)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los gastos con tarjeta de crédito.');
    }

    const rows = (data ?? []) as Expense[];
    return rows.map((row) => this.normalizeExpenseRow(row));
  }

  /**
   * Fetches specific expenses by id (used to resolve already linked expenses outside the date window).
   */
  async getExpensesByIds(ids: readonly string[]): Promise<Expense[]> {
    if (!this.supabaseService.isConfigured || ids.length === 0) {
      return [];
    }

    const uniqueIds = Array.from(new Set(ids));
    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .select('*')
      .in('id', uniqueIds);

    if (error) {
      return [];
    }

    const rows = (data ?? []) as Expense[];
    return rows.map((row) => this.normalizeExpenseRow(row));
  }

  /**
   * Links a statement line to an expense and marks the expense as matched.
   * Rolls back the statement line update if updating the expense fails.
   */
  async linkLineToExpense(statementLineId: string, expenseId: string): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data: updatedLine, error: lineError } = await this.supabaseService.client
      .from('statement_lines')
      .update({
        matched_expense_id: expenseId,
        match_confidence: 'matched',
      })
      .eq('id', statementLineId)
      .select('id')
      .single();

    if (lineError || !updatedLine) {
      throw new Error('No se pudo vincular la línea del resumen. Intentá nuevamente.');
    }

    let expenseUpdate: { data: unknown; error: unknown };
    try {
      expenseUpdate = await this.supabaseService.client
        .from('expenses')
        .update({ status: 'matched' })
        .eq('id', expenseId)
        .select('id')
        .single();
    } catch (error: unknown) {
      await this.rollbackStatementLineLink(statementLineId, null, 'unmatched');
      throw new Error('No se pudo vincular el consumo con el gasto. Intentá nuevamente.', {
        cause: error,
      });
    }

    if (expenseUpdate.error || !expenseUpdate.data) {
      await this.rollbackStatementLineLink(statementLineId, null, 'unmatched');
      throw new Error('No se pudo vincular el consumo con el gasto. Intentá nuevamente.');
    }
  }

  /**
   * Unlinks a statement line from its matched expense and resets the expense status to pending.
   * Rolls back the statement line link if resetting the expense status fails.
   */
  async unlinkLineFromExpense(statementLineId: string, expenseId: string): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data: updatedLine, error: lineError } = await this.supabaseService.client
      .from('statement_lines')
      .update({
        matched_expense_id: null,
        match_confidence: 'unmatched',
      })
      .eq('id', statementLineId)
      .select('id')
      .single();

    if (lineError || !updatedLine) {
      throw new Error('No se pudo desvincular la línea del resumen. Intentá nuevamente.');
    }

    let expenseUpdate: { data: unknown; error: unknown };
    try {
      expenseUpdate = await this.supabaseService.client
        .from('expenses')
        .update({ status: 'pending' })
        .eq('id', expenseId)
        .select('id')
        .single();
    } catch (error: unknown) {
      await this.rollbackStatementLineLink(statementLineId, expenseId, 'matched');
      throw new Error('No se pudo desvincular el consumo del gasto. Intentá nuevamente.', {
        cause: error,
      });
    }

    if (expenseUpdate.error || !expenseUpdate.data) {
      await this.rollbackStatementLineLink(statementLineId, expenseId, 'matched');
      throw new Error('No se pudo desvincular el consumo del gasto. Intentá nuevamente.');
    }
  }

  /**
   * Unlinks multiple statement lines strictly scoped to the provided statement_id.
   * Continues processing remaining pairs when an individual pair fails and reports both lists.
   */
  async unlinkStatementLines(
    statementId: string,
    pairs: readonly MatchLinkPair[],
  ): Promise<BulkUnlinkResult> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const seenLineIds = new Set<string>();
    const uniquePairs: MatchLinkPair[] = [];
    for (const pair of pairs) {
      if (seenLineIds.has(pair.statementLineId)) {
        continue;
      }
      seenLineIds.add(pair.statementLineId);
      uniquePairs.push(pair);
    }

    const unlinkedPairs: MatchLinkPair[] = [];
    const failedPairs: MatchLinkPair[] = [];

    for (const pair of uniquePairs) {
      try {
        const { data: updatedLine, error: lineError } = await this.supabaseService.client
          .from('statement_lines')
          .update({
            matched_expense_id: null,
            match_confidence: 'unmatched',
          })
          .eq('id', pair.statementLineId)
          .eq('statement_id', statementId)
          .select('id')
          .single();

        if (lineError || !updatedLine) {
          failedPairs.push(pair);
          continue;
        }

        const { data: updatedExpense, error: expenseError } = await this.supabaseService.client
          .from('expenses')
          .update({ status: 'pending' })
          .eq('id', pair.expenseId)
          .select('id')
          .single();

        if (expenseError || !updatedExpense) {
          await this.rollbackStatementLineLink(pair.statementLineId, pair.expenseId, 'matched');
          failedPairs.push(pair);
          continue;
        }

        unlinkedPairs.push(pair);
      } catch {
        await this.rollbackStatementLineLink(pair.statementLineId, pair.expenseId, 'matched');
        failedPairs.push(pair);
      }
    }

    return { unlinkedPairs, failedPairs };
  }

  /**
   * Persists a batch of accepted match pairs sequentially.
   */
  async applyMatches(pairs: readonly MatchLinkPair[]): Promise<void> {
    for (const pair of pairs) {
      await this.linkLineToExpense(pair.statementLineId, pair.expenseId);
    }
  }

  /**
   * Creates a credit card expense without photo from a statement line and links both as matched.
   */
  async createExpenseFromStatementLine(
    statementLineId: string,
    input: CreateExpenseInput,
  ): Promise<Expense> {
    const created = await this.expenseService.createExpense({
      ...input,
      payment_method: 'credit_card',
    });

    try {
      await this.linkLineToExpense(statementLineId, created.id);
    } catch (error: unknown) {
      await this.cleanupOrphanedExpense(created.id);
      throw new Error('No se pudo vincular el gasto recién creado. Intentá nuevamente.', {
        cause: error,
      });
    }

    return {
      ...created,
      status: 'matched',
    };
  }

  /**
   * Updates the statement lifecycle status in public.statements as a best-effort sync.
   */
  async updateStatementStatus(statementId: string, status: StatementStatus): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      return;
    }

    try {
      await this.supabaseService.client
        .from('statements')
        .update({ status })
        .eq('id', statementId);
    } catch {
      // Non-blocking status sync; line-level matches remain authoritative.
    }
  }

  private normalizeExpenseRow(row: Expense): Expense {
    return {
      ...row,
      total_amount: Number(row.total_amount),
    };
  }

  private async rollbackStatementLineLink(
    statementLineId: string,
    matchedExpenseId: string | null,
    matchConfidence: 'matched' | 'unmatched',
  ): Promise<void> {
    try {
      await this.supabaseService.client
        .from('statement_lines')
        .update({
          matched_expense_id: matchedExpenseId,
          match_confidence: matchConfidence,
        })
        .eq('id', statementLineId);
    } catch {
      // Best-effort rollback so the primary failure message is preserved.
    }
  }

  private async cleanupOrphanedExpense(expenseId: string): Promise<void> {
    try {
      await this.supabaseService.client.from('expenses').delete().eq('id', expenseId);
    } catch {
      // Best-effort cleanup if linking fails right after creating the expense row.
    }
  }
}
