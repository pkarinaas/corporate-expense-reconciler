import { inject, Injectable } from '@angular/core';
import {
  CreateExpenseInput,
  Expense,
  ExtractedReceiptData,
  UpdateExpenseInput,
} from '../models/expense.model';
import { PDF_MIME_TYPE } from '../utils/receipt-file';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

const RECEIPTS_BUCKET = 'receipts';
const ISO_DATE_PREFIX_PATTERN = /^(\d{4})-(\d{2})-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Service handling AI receipt extraction and expense CRUD/storage persistence in Supabase.
 */
@Injectable({
  providedIn: 'root',
})
export class ExpenseService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly authService = inject(AuthService);

  /**
   * Calls the extract-receipt Edge Function to extract structured expense fields from a JPEG receipt.
   */
  async extractReceipt(imageBase64: string, mimeType: string): Promise<ExtractedReceiptData> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client.functions.invoke<unknown>(
      'extract-receipt',
      {
        body: { imageBase64, mimeType },
      },
    );

    if (error) {
      throw new Error(this.mapFunctionInvokeError(error));
    }

    if (!isRecord(data)) {
      throw new Error('La respuesta del análisis de comprobante tiene un formato inválido.');
    }

    return {
      merchant: typeof data['merchant'] === 'string' ? data['merchant'] : null,
      purchase_date: typeof data['purchase_date'] === 'string' ? data['purchase_date'] : null,
      receipt_number: typeof data['receipt_number'] === 'string' ? data['receipt_number'] : null,
      total_amount: typeof data['total_amount'] === 'number' ? data['total_amount'] : null,
      currency: typeof data['currency'] === 'string' && data['currency'] ? data['currency'] : 'ARS',
      suggested_concept:
        typeof data['suggested_concept'] === 'string' ? data['suggested_concept'] : null,
    };
  }

  /**
   * Queries expenses for the authenticated user within an inclusive [fromDate, toDate] ISO date range.
   */
  async getExpensesByDateRange(fromDate: string, toDate: string): Promise<Expense[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const normalizedFrom = fromDate.trim();
    const normalizedTo = toDate.trim();

    if (
      !ISO_DATE_PREFIX_PATTERN.test(normalizedFrom) ||
      !ISO_DATE_PREFIX_PATTERN.test(normalizedTo)
    ) {
      throw new Error('Las fechas del filtro deben tener formato YYYY-MM-DD.');
    }

    if (normalizedFrom > normalizedTo) {
      throw new Error("La fecha 'Desde' no puede ser posterior a 'Hasta'.");
    }

    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .select('*')
      .gte('purchase_date', normalizedFrom)
      .lte('purchase_date', normalizedTo)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los gastos del rango seleccionado.');
    }

    const rows = (data ?? []) as Expense[];
    return rows.map((row) => this.normalizeExpenseRow(row));
  }

  /**
   * Uploads an optional compressed JPEG receipt to the private bucket and creates an expense record.
   */
  async createExpense(input: CreateExpenseInput, receiptBlob?: Blob): Promise<Expense> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const userId = await this.resolveAuthenticatedUserId();
    const expenseId = crypto.randomUUID();

    let receiptStoragePath: string | null = null;
    if (receiptBlob) {
      const isPdf = receiptBlob.type.trim().toLowerCase() === PDF_MIME_TYPE;
      const contentType = isPdf ? PDF_MIME_TYPE : 'image/jpeg';
      const extension = isPdf ? 'pdf' : 'jpg';
      receiptStoragePath = this.buildReceiptStoragePath(
        userId,
        input.purchase_date,
        expenseId,
        extension,
      );
      const { error: uploadError } = await this.supabaseService.client.storage
        .from(RECEIPTS_BUCKET)
        .upload(receiptStoragePath, receiptBlob, {
          contentType,
          upsert: false,
        });

      if (uploadError) {
        throw new Error(
          isPdf
            ? 'No se pudo subir el archivo PDF del comprobante. Intentá nuevamente.'
            : 'No se pudo subir la imagen del comprobante. Intentá nuevamente.',
        );
      }
    }

    const normalizedReceiptNumber = input.receipt_number?.trim() || null;
    const roundedAmount = Math.round(input.total_amount * 100) / 100;

    const { data, error: insertError } = await this.supabaseService.client
      .from('expenses')
      .insert({
        id: expenseId,
        user_id: userId,
        merchant: input.merchant.trim(),
        concept: input.concept.trim(),
        purchase_date: input.purchase_date,
        receipt_number: normalizedReceiptNumber,
        total_amount: roundedAmount,
        currency: input.currency ?? 'ARS',
        payment_method: input.payment_method,
        receipt_storage_path: receiptStoragePath,
        status: 'pending',
      })
      .select()
      .single<Expense>();

    if (insertError || !data) {
      if (receiptStoragePath) {
        await this.cleanupOrphanedReceipt(receiptStoragePath);
      }
      throw new Error('No se pudo guardar el gasto en la base de datos. Intentá nuevamente.');
    }

    return this.normalizeExpenseRow(data);
  }

  /**
   * Updates editable expense fields and returns the updated database record.
   */
  async updateExpense(id: string, input: UpdateExpenseInput): Promise<Expense> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const normalizedReceiptNumber = input.receipt_number?.trim() || null;
    const roundedAmount = Math.round(input.total_amount * 100) / 100;

    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .update({
        merchant: input.merchant.trim(),
        concept: input.concept.trim(),
        purchase_date: input.purchase_date,
        receipt_number: normalizedReceiptNumber,
        total_amount: roundedAmount,
        payment_method: input.payment_method,
      })
      .eq('id', id)
      .select()
      .single<Expense>();

    if (error || !data) {
      throw new Error('No se pudo actualizar el gasto. Intentá nuevamente.');
    }

    return this.normalizeExpenseRow(data);
  }

  /**
   * Deletes an expense row and safely removes any associated JPEG from private Storage.
   */
  async deleteExpense(expense: Expense): Promise<void> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { error } = await this.supabaseService.client
      .from('expenses')
      .delete()
      .eq('id', expense.id);

    if (error) {
      throw new Error('No se pudo eliminar el gasto. Intentá nuevamente.');
    }

    if (expense.receipt_storage_path) {
      try {
        await this.supabaseService.client.storage
          .from(RECEIPTS_BUCKET)
          .remove([expense.receipt_storage_path]);
      } catch {
        // Missing or already removed storage files must not fail a completed DB deletion.
      }
    }
  }

  /**
   * Generates a short-lived Signed URL for previewing a private receipt JPEG.
   */
  async getReceiptSignedUrl(storagePath: string, expiresInSeconds = 300): Promise<string> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client.storage
      .from(RECEIPTS_BUCKET)
      .createSignedUrl(storagePath, expiresInSeconds);

    if (error || !data?.signedUrl) {
      throw new Error('No se pudo obtener la imagen del comprobante.');
    }

    return data.signedUrl;
  }

  private normalizeExpenseRow(row: Expense): Expense {
    return {
      ...row,
      total_amount: Number(row.total_amount),
    };
  }

  private async resolveAuthenticatedUserId(): Promise<string> {
    const cachedUserId = this.authService.currentUser()?.id;
    if (cachedUserId) {
      return cachedUserId;
    }

    const { data, error } = await this.supabaseService.client.auth.getUser();
    if (error || !data.user) {
      throw new Error('Tu sesión expiró. Iniciá sesión nuevamente para guardar el gasto.');
    }

    return data.user.id;
  }

  private buildReceiptStoragePath(
    userId: string,
    purchaseDate: string,
    expenseId: string,
    extension: 'jpg' | 'pdf' = 'jpg',
  ): string {
    const match = ISO_DATE_PREFIX_PATTERN.exec(purchaseDate.trim());
    if (!match) {
      throw new Error('La fecha de compra debe tener formato YYYY-MM-DD.');
    }

    const year = match[1];
    const month = match[2];
    return `${userId}/${year}/${month}/${expenseId}.${extension}`;
  }

  private async cleanupOrphanedReceipt(storagePath: string): Promise<void> {
    try {
      await this.supabaseService.client.storage.from(RECEIPTS_BUCKET).remove([storagePath]);
    } catch {
      // Best-effort cleanup so insert error remains the primary failure reported.
    }
  }

  private mapFunctionInvokeError(error: unknown): string {
    if (isRecord(error) && isRecord(error['context']) && error['context']['status'] === 429) {
      return 'Se alcanzó el límite temporal del análisis con IA. Podés completar los datos manualmente.';
    }

    return 'No se pudo analizar el comprobante automáticamente. Completá los datos manualmente.';
  }
}
