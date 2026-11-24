import { inject, Injectable } from '@angular/core';
import {
  CreatePettyCashAdjustmentInput,
  PettyCashAdjustment,
  UpdatePettyCashAdjustmentInput,
} from '../models/petty-cash.model';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BILLING_PERIOD_PATTERN = /^\d{4}-\d{2}$/;
const DEFAULT_PROVIDER_LABEL = 'AP';

/**
 * Service handling CRUD persistence for petty cash adjustments (public.cash_adjustments).
 */
@Injectable({
  providedIn: 'root',
})
export class PettyCashService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly authService = inject(AuthService);

  /**
   * Queries petty cash adjustments for the authenticated user within an inclusive [fromDate, toDate] range.
   */
  async getAdjustmentsByDateRange(
    fromDate: string,
    toDate: string,
  ): Promise<PettyCashAdjustment[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const normalizedFrom = fromDate.trim();
    const normalizedTo = toDate.trim();

    if (!ISO_DATE_PATTERN.test(normalizedFrom) || !ISO_DATE_PATTERN.test(normalizedTo)) {
      throw new Error('Las fechas del filtro deben tener formato YYYY-MM-DD.');
    }

    if (normalizedFrom > normalizedTo) {
      throw new Error("La fecha 'Desde' no puede ser posterior a 'Hasta'.");
    }

    const { data, error } = await this.supabaseService.client
      .from('cash_adjustments')
      .select('*')
      .gte('adjustment_date', normalizedFrom)
      .lte('adjustment_date', normalizedTo)
      .order('adjustment_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los movimientos de caja chica.');
    }

    const rows = (data ?? []) as PettyCashAdjustment[];
    return rows.map((row) => this.normalizeAdjustmentRow(row));
  }

  /**
   * Creates a new petty cash adjustment row for the current authenticated user.
   */
  async createAdjustment(
    input: CreatePettyCashAdjustmentInput,
  ): Promise<PettyCashAdjustment> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const userId = await this.resolveAuthenticatedUserId();
    const payload = this.buildWritePayload(input);

    const { data, error } = await this.supabaseService.client
      .from('cash_adjustments')
      .insert({
        user_id: userId,
        ...payload,
      })
      .select()
      .single<PettyCashAdjustment>();

    if (error || !data) {
      throw new Error('No se pudo guardar el movimiento de caja chica. Intentá nuevamente.');
    }

    return this.normalizeAdjustmentRow(data);
  }

  /**
   * Updates an existing petty cash adjustment and returns the updated database row.
   */
  async updateAdjustment(
    id: string,
    input: UpdatePettyCashAdjustmentInput,
  ): Promise<PettyCashAdjustment> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const payload = this.buildWritePayload(input);

    const { data, error } = await this.supabaseService.client
      .from('cash_adjustments')
      .update(payload)
      .eq('id', id)
      .select()
      .single<PettyCashAdjustment>();

    if (error || !data) {
      throw new Error('No se pudo actualizar el movimiento de caja chica. Intentá nuevamente.');
    }

    return this.normalizeAdjustmentRow(data);
  }

  /**
   * Deletes a petty cash adjustment by id.
   */
  async deleteAdjustment(id: string): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { error } = await this.supabaseService.client
      .from('cash_adjustments')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error('No se pudo eliminar el movimiento de caja chica. Intentá nuevamente.');
    }
  }

  private buildWritePayload(
    input: CreatePettyCashAdjustmentInput | UpdatePettyCashAdjustmentInput,
  ): {
    readonly billing_period: string;
    readonly adjustment_type: PettyCashAdjustment['adjustment_type'];
    readonly provider_label: string;
    readonly concept: string;
    readonly adjustment_date: string;
    readonly amount: number;
  } {
    const adjustmentDate = input.adjustment_date.trim();
    if (!ISO_DATE_PATTERN.test(adjustmentDate)) {
      throw new Error('La fecha del movimiento debe tener formato YYYY-MM-DD.');
    }

    const billingPeriod = input.billing_period?.trim() || adjustmentDate.slice(0, 7);
    if (!BILLING_PERIOD_PATTERN.test(billingPeriod)) {
      throw new Error('El período de facturación debe tener formato YYYY-MM.');
    }

    if (!Number.isFinite(input.amount) || input.amount === 0) {
      throw new Error('El importe del movimiento debe ser distinto de cero.');
    }

    const concept = input.concept.trim();
    if (!concept) {
      throw new Error('El concepto del movimiento es obligatorio.');
    }

    const roundedAmount = Math.round(input.amount * 100) / 100;
    const providerLabel = input.provider_label?.trim() || DEFAULT_PROVIDER_LABEL;

    return {
      billing_period: billingPeriod,
      adjustment_type: input.adjustment_type,
      provider_label: providerLabel,
      concept,
      adjustment_date: adjustmentDate,
      amount: roundedAmount,
    };
  }

  private normalizeAdjustmentRow(row: PettyCashAdjustment): PettyCashAdjustment {
    return {
      ...row,
      amount: Number(row.amount),
    };
  }

  private async resolveAuthenticatedUserId(): Promise<string> {
    const cachedUserId = this.authService.currentUser()?.id;
    if (cachedUserId) {
      return cachedUserId;
    }

    const { data, error } = await this.supabaseService.client.auth.getUser();
    if (error || !data.user) {
      throw new Error('Tu sesión expiró. Iniciá sesión nuevamente.');
    }

    return data.user.id;
  }
}
