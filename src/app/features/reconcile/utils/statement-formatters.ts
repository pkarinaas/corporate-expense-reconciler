import {
  CreditCardStatement,
  EditableStatementLine,
  StatementLine,
  SupportedStatementMimeType,
} from '../../../core/models/statement.model';

export const MAX_STATEMENT_FILE_BYTES = 10 * 1024 * 1024;

export const SUPPORTED_STATEMENT_MIME_TYPES: readonly SupportedStatementMimeType[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const EXTENSION_MIME_MAP: Readonly<Record<string, SupportedStatementMimeType>> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export interface StatementTotalsSummary {
  readonly count: number;
  readonly countLabel: string;
  readonly totalArs: number;
  readonly totalUsd: number;
  readonly hasUsd: boolean;
  readonly feesArs: number;
  readonly feesUsd: number;
  readonly formattedTotalArs: string;
  readonly formattedTotalUsd: string;
  readonly formattedFeesSummary: string;
}

interface SummarizableLine {
  readonly amount: number;
  readonly currency: string;
  readonly is_fee_or_tax: boolean;
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Resolves a supported statement MIME type from the File's type or filename extension.
 */
export function resolveStatementFileMimeType(file: File): SupportedStatementMimeType | null {
  const normalizedType = file.type.trim().toLowerCase();
  if (normalizedType === 'application/pdf') {
    return 'application/pdf';
  }
  if (
    normalizedType === 'image/jpeg' ||
    normalizedType === 'image/png' ||
    normalizedType === 'image/webp'
  ) {
    return normalizedType;
  }

  if (normalizedType !== '') {
    return null;
  }

  const lowerName = file.name.trim().toLowerCase();
  for (const [extension, mimeType] of Object.entries(EXTENSION_MIME_MAP)) {
    if (lowerName.endsWith(extension)) {
      return mimeType;
    }
  }

  return null;
}

/**
 * Reads a File/Blob into a raw base64 string without the data URL prefix.
 */
export function readFileAsRawBase64(file: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('No se pudo leer el archivo seleccionado.'));
        return;
      }

      const commaIndex = reader.result.indexOf(',');
      const base64 = commaIndex >= 0 ? reader.result.slice(commaIndex + 1) : reader.result;
      if (!base64) {
        reject(new Error('El archivo seleccionado está vacío.'));
        return;
      }

      resolve(base64);
    };

    reader.onerror = () => {
      reject(new Error('No se pudo codificar el archivo seleccionado.'));
    };

    reader.readAsDataURL(file);
  });
}

/**
 * Returns today's local calendar date formatted as YYYY-MM-DD.
 */
export function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats an ISO 8601 date string (YYYY-MM-DD) into DD/MM/YYYY without timezone shifts.
 */
export function formatDisplayDate(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return 'Sin fecha';
  }
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Formats a signed amount in Argentine locale style for ARS or USD.
 */
export function formatStatementAmount(amount: number, currency = 'ARS'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const fixed = Math.abs(safeAmount).toFixed(2);
  const [integerPart, decimalPart] = fixed.split('.');
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const normalizedCurrency = currency.trim().toUpperCase() || 'ARS';
  const symbol = normalizedCurrency === 'ARS' ? '$' : normalizedCurrency === 'USD' ? 'US$' : normalizedCurrency;
  return `${sign}${symbol} ${formattedInteger},${decimalPart}`;
}

export function getLineCurrency(line: StatementLine): string {
  const raw = line.metadata.currency;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase() : 'ARS';
}

export function getLineInstallment(line: StatementLine): string | null {
  const raw = line.metadata.installment;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

export function isLineFeeOrTax(line: StatementLine): boolean {
  return line.metadata.is_fee_or_tax === true;
}

/**
 * Computes compact counts and multi-currency subtotals for review lines or saved statement lines.
 */
export function calculateStatementTotals(
  lines: readonly (EditableStatementLine | StatementLine)[],
): StatementTotalsSummary {
  const normalized: SummarizableLine[] = lines.map((line) => {
    if ('merchant' in line) {
      return {
        amount: line.amount,
        currency: line.currency.trim().toUpperCase() || 'ARS',
        is_fee_or_tax: line.is_fee_or_tax,
      };
    }

    return {
      amount: line.amount,
      currency: getLineCurrency(line),
      is_fee_or_tax: isLineFeeOrTax(line),
    };
  });

  let totalArs = 0;
  let totalUsd = 0;
  let hasUsd = false;
  let feesArs = 0;
  let feesUsd = 0;

  for (const item of normalized) {
    if (item.currency === 'USD') {
      hasUsd = true;
      totalUsd += item.amount;
      if (item.is_fee_or_tax) {
        feesUsd += item.amount;
      }
    } else {
      totalArs += item.amount;
      if (item.is_fee_or_tax) {
        feesArs += item.amount;
      }
    }
  }

  const roundedArs = roundTwoDecimals(totalArs);
  const roundedUsd = roundTwoDecimals(totalUsd);
  const roundedFeesArs = roundTwoDecimals(feesArs);
  const roundedFeesUsd = roundTwoDecimals(feesUsd);
  const count = normalized.length;

  let formattedFeesSummary = formatStatementAmount(roundedFeesArs, 'ARS');
  if (roundedFeesUsd !== 0) {
    formattedFeesSummary =
      roundedFeesArs !== 0
        ? `${formatStatementAmount(roundedFeesArs, 'ARS')} + ${formatStatementAmount(roundedFeesUsd, 'USD')}`
        : formatStatementAmount(roundedFeesUsd, 'USD');
  }

  return {
    count,
    countLabel: count === 1 ? '1 línea' : `${count} líneas`,
    totalArs: roundedArs,
    totalUsd: roundedUsd,
    hasUsd,
    feesArs: roundedFeesArs,
    feesUsd: roundedFeesUsd,
    formattedTotalArs: formatStatementAmount(roundedArs, 'ARS'),
    formattedTotalUsd: formatStatementAmount(roundedUsd, 'USD'),
    formattedFeesSummary,
  };
}

/**
 * Formats the display title for a persisted credit card statement.
 */
export function formatStatementTitle(statement: CreditCardStatement): string {
  const brand = statement.metadata.card_brand?.trim();
  return brand ? `Resumen ${brand}` : 'Resumen de tarjeta';
}

/**
 * Formats the display period / closing date subtitle for a persisted statement.
 */
export function formatStatementDateSummary(statement: CreditCardStatement): string {
  if (statement.metadata.closing_date) {
    return `Cierre ${formatDisplayDate(statement.metadata.closing_date)}`;
  }

  if (statement.metadata.statement_period_start && statement.metadata.statement_period_end) {
    return `${formatDisplayDate(statement.metadata.statement_period_start)} al ${formatDisplayDate(
      statement.metadata.statement_period_end,
    )}`;
  }

  return `Período ${statement.billing_period}`;
}
