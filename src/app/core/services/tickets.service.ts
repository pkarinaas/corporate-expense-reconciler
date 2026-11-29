import { inject, Injectable } from '@angular/core';
import { getMonthCalendarMetadata } from '../../features/tickets/utils/ticket-grouping';
import { Expense } from '../models/expense.model';
import { SupabaseService } from './supabase.service';

const RECEIPTS_BUCKET = 'receipts';
const SIGNED_URL_BATCH_LIMIT = 50;
const DEFAULT_EXPIRES_IN_SECONDS = 3600;
const SINGLE_TICKET_ERROR = 'No se pudo cargar el comprobante.';

export interface SignedUrlBatchEntry {
  readonly signedUrl: string | null;
  readonly error: string | null;
}

/**
 * Service handling queries for receipt-backed expenses and batch Signed URL generation.
 */
@Injectable({
  providedIn: 'root',
})
export class TicketsService {
  private readonly supabaseService = inject(SupabaseService);

  /**
   * Fetches all user expenses that have an attached receipt path, ordered newest first.
   * Does not request Storage Signed URLs.
   */
  async getExpensesWithReceipts(): Promise<Expense[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .select('*')
      .not('receipt_storage_path', 'is', null)
      .neq('receipt_storage_path', '')
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los comprobantes registrados.');
    }

    const rows = (data ?? []) as Expense[];
    return rows
      .map((row) => this.normalizeExpenseRow(row))
      .filter((row) => Boolean(row.receipt_storage_path?.trim()));
  }

  /**
   * Fetches receipt-backed expenses for a single YYYY-MM calendar month, ordered newest first.
   */
  async getMonthExpensesWithReceipts(yearMonth: string): Promise<Expense[]> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const metadata = getMonthCalendarMetadata(yearMonth);
    if (!metadata) {
      throw new Error('El período seleccionado no es válido.');
    }

    const { data, error } = await this.supabaseService.client
      .from('expenses')
      .select('*')
      .gte('purchase_date', metadata.fromDate)
      .lte('purchase_date', metadata.toDate)
      .not('receipt_storage_path', 'is', null)
      .neq('receipt_storage_path', '')
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('No se pudieron cargar los tickets del mes seleccionado.');
    }

    const rows = (data ?? []) as Expense[];
    return rows
      .map((row) => this.normalizeExpenseRow(row))
      .filter((row) => Boolean(row.receipt_storage_path?.trim()));
  }

  /**
   * Requests short-lived Signed URLs in batches for private receipt paths,
   * tolerating partial or per-item Storage failures without aborting the batch.
   */
  async createSignedUrlsBatch(
    paths: readonly string[],
    expiresInSeconds = DEFAULT_EXPIRES_IN_SECONDS,
  ): Promise<ReadonlyMap<string, SignedUrlBatchEntry>> {
    const result = new Map<string, SignedUrlBatchEntry>();
    const uniquePaths: string[] = [];
    const seen = new Set<string>();

    for (const rawPath of paths) {
      const normalized = rawPath.trim();
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      uniquePaths.push(normalized);
    }

    if (uniquePaths.length === 0) {
      return result;
    }

    if (!this.supabaseService.isConfigured) {
      for (const path of uniquePaths) {
        result.set(path, {
          signedUrl: null,
          error: 'La conexión con Supabase no está configurada en este entorno.',
        });
      }
      return result;
    }

    const storageBucket = this.supabaseService.client.storage.from(RECEIPTS_BUCKET);

    for (let offset = 0; offset < uniquePaths.length; offset += SIGNED_URL_BATCH_LIMIT) {
      const chunk = uniquePaths.slice(offset, offset + SIGNED_URL_BATCH_LIMIT);

      try {
        const { data, error } = await storageBucket.createSignedUrls(chunk, expiresInSeconds);

        if (error || !data) {
          for (const path of chunk) {
            result.set(path, { signedUrl: null, error: SINGLE_TICKET_ERROR });
          }
          continue;
        }

        const entryByPath = new Map<string, SignedUrlBatchEntry>();
        for (let index = 0; index < data.length; index++) {
          const item = data[index];
          const itemPath = item?.path?.trim() || chunk[index];
          if (!itemPath) {
            continue;
          }

          if (item && !item.error && item.signedUrl) {
            entryByPath.set(itemPath, { signedUrl: item.signedUrl, error: null });
          } else {
            entryByPath.set(itemPath, { signedUrl: null, error: SINGLE_TICKET_ERROR });
          }
        }

        for (const path of chunk) {
          result.set(
            path,
            entryByPath.get(path) ?? { signedUrl: null, error: SINGLE_TICKET_ERROR },
          );
        }
      } catch {
        for (const path of chunk) {
          result.set(path, { signedUrl: null, error: SINGLE_TICKET_ERROR });
        }
      }
    }

    return result;
  }

  /**
   * Generates a single Signed URL for retrying an individual receipt thumbnail or modal image.
   */
  async getSingleReceiptSignedUrl(
    storagePath: string,
    expiresInSeconds = DEFAULT_EXPIRES_IN_SECONDS,
  ): Promise<string> {
    if (!this.supabaseService.isConfigured) {
      throw new Error('La conexión con Supabase no está configurada en este entorno.');
    }

    const { data, error } = await this.supabaseService.client.storage
      .from(RECEIPTS_BUCKET)
      .createSignedUrl(storagePath.trim(), expiresInSeconds);

    if (error || !data?.signedUrl) {
      throw new Error(SINGLE_TICKET_ERROR);
    }

    return data.signedUrl;
  }

  private normalizeExpenseRow(row: Expense): Expense {
    return {
      ...row,
      total_amount: Number(row.total_amount),
    };
  }
}
