export const SUPPORTED_STATEMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type SupportedStatementMimeType = (typeof SUPPORTED_STATEMENT_MIME_TYPES)[number];

export interface ExtractStatementInput {
  readonly fileBase64: string;
  readonly mimeType: SupportedStatementMimeType;
}

export interface ExtractedStatementItem {
  readonly transaction_date: string | null;
  readonly merchant: string;
  readonly amount: number;
  readonly currency: string;
  readonly installment: string | null;
  readonly is_fee_or_tax: boolean;
}

export interface ExtractedStatement {
  readonly statement_period_start: string | null;
  readonly statement_period_end: string | null;
  readonly closing_date: string | null;
  readonly card_brand: string | null;
  readonly items: readonly ExtractedStatementItem[];
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;
export const DEFAULT_CURRENCY = 'ARS';

const SUPPORTED_MIME_SET = new Set<string>(SUPPORTED_STATEMENT_MIME_TYPES);
const DATA_URL_PREFIX_PATTERN = /^data:([^;,]+);base64,(.+)$/is;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const SPANISH_MONTH_MAP: Readonly<Record<string, number>> = {
  ene: 1,
  enero: 1,
  feb: 2,
  febrero: 2,
  mar: 3,
  marzo: 3,
  abr: 4,
  abril: 4,
  may: 5,
  mayo: 5,
  jun: 6,
  junio: 6,
  jul: 7,
  julio: 7,
  ago: 8,
  agosto: 8,
  sep: 9,
  sept: 9,
  set: 9,
  septiembre: 9,
  setiembre: 9,
  oct: 10,
  octubre: 10,
  nov: 11,
  noviembre: 11,
  dic: 12,
  diciembre: 12,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSupportedStatementMimeType(value: string): value is SupportedStatementMimeType {
  return SUPPORTED_MIME_SET.has(value);
}

/**
 * Estimates the decoded byte length of a validated base64 string without allocating a buffer.
 */
export function calculateDecodedBase64Bytes(cleanBase64: string): number {
  let padding = 0;
  if (cleanBase64.endsWith('==')) {
    padding = 2;
  } else if (cleanBase64.endsWith('=')) {
    padding = 1;
  }

  return Math.floor((cleanBase64.length * 3) / 4) - padding;
}

/**
 * Validates and normalizes the JSON body sent to the extract-statement Edge Function.
 */
export function validateAndNormalizeStatementInput(
  payload: unknown,
): ValidationResult<ExtractStatementInput> {
  if (!isPlainRecord(payload)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const rawFile = payload['fileBase64'];
  const rawMimeType = payload['mimeType'];

  if (typeof rawFile !== 'string' || !rawFile.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Field "fileBase64" is required and must be a non-empty string.',
    };
  }

  if (typeof rawMimeType !== 'string' || !rawMimeType.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Field "mimeType" is required and must be a non-empty string.',
    };
  }

  const explicitMime = rawMimeType.trim().toLowerCase();
  if (!isSupportedStatementMimeType(explicitMime)) {
    return {
      ok: false,
      status: 400,
      error:
        'Unsupported statement MIME type. Only application/pdf, image/jpeg, image/png, and image/webp are allowed.',
    };
  }

  const trimmedFile = rawFile.trim();
  let base64Body = trimmedFile;

  if (trimmedFile.toLowerCase().startsWith('data:')) {
    const match = DATA_URL_PREFIX_PATTERN.exec(trimmedFile);
    if (!match) {
      return { ok: false, status: 400, error: 'Malformed base64 data URL.' };
    }

    const dataUrlMime = match[1].trim().toLowerCase();
    if (!isSupportedStatementMimeType(dataUrlMime)) {
      return {
        ok: false,
        status: 400,
        error:
          'Unsupported statement MIME type. Only application/pdf, image/jpeg, image/png, and image/webp are allowed.',
      };
    }

    if (dataUrlMime !== explicitMime) {
      return {
        ok: false,
        status: 400,
        error: 'Provided "mimeType" does not match the data URL MIME type.',
      };
    }

    base64Body = match[2];
  }

  const cleanBase64 = base64Body.replace(/\s+/g, '');
  if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !BASE64_PATTERN.test(cleanBase64)) {
    return {
      ok: false,
      status: 400,
      error: 'Field "fileBase64" does not contain valid base64 data.',
    };
  }

  const decodedBytes = calculateDecodedBase64Bytes(cleanBase64);
  if (decodedBytes <= 0) {
    return { ok: false, status: 400, error: 'Decoded statement file cannot be empty.' };
  }

  if (decodedBytes > MAX_STATEMENT_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'Statement file exceeds the maximum allowed limit of 10 MB.',
    };
  }

  return {
    ok: true,
    value: {
      fileBase64: cleanBase64,
      mimeType: explicitMime,
    },
  };
}

/**
 * Parses numeric values or Argentine/standard currency strings into signed 2-decimal numbers.
 * Negative values are preserved for statement refunds, credits, and bonificaciones.
 */
export function parseSignedArgentineAmount(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    const rounded = Math.round(value * 100) / 100;
    return rounded === 0 ? null : rounded;
  }

  if (typeof value !== 'string') {
    return null;
  }

  let working = value.trim().replace(/\u2212/g, '-');
  if (!working) {
    return null;
  }

  let isNegative = false;

  const parensMatch = /^\((.+)\)$/.exec(working);
  if (parensMatch) {
    isNegative = true;
    working = parensMatch[1].trim();
  }

  if (/(?:^|\s|\d)CR$/i.test(working)) {
    isNegative = true;
    working = working.replace(/\s*CR$/i, '').trim();
  }

  working = working.replace(/(?:U\$S|US\$|U\$D|AR\$|ARS|USD|\$|\s)/gi, '');
  if (!working) {
    return null;
  }

  const leadingMinus = working.startsWith('-');
  const trailingMinus = working.endsWith('-');
  if (leadingMinus && trailingMinus) {
    return null;
  }

  if (leadingMinus) {
    isNegative = true;
    working = working.slice(1);
  } else if (trailingMinus) {
    isNegative = true;
    working = working.slice(0, -1);
  } else if (working.startsWith('+')) {
    working = working.slice(1);
  }

  if (!working || !/^[0-9.,]+$/.test(working)) {
    return null;
  }

  const lastComma = working.lastIndexOf(',');
  const lastDot = working.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Argentine style: 87.018,64 -> 87018.64
      working = working.replace(/\./g, '').replace(',', '.');
    } else {
      // US style: 87,018.64 -> 87018.64
      working = working.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    if (/^\d{1,3}(,\d{3})+$/.test(working)) {
      working = working.replace(/,/g, '');
    } else {
      working = working.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    if (/^\d{1,3}(\.\d{3})+$/.test(working)) {
      working = working.replace(/\./g, '');
    }
  }

  if (!/^\d+(\.\d+)?$/.test(working)) {
    return null;
  }

  const parsed = Number(working);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  const rounded = Math.round(parsed * 100) / 100;
  if (rounded === 0) {
    return null;
  }

  return isNegative ? -rounded : rounded;
}

/**
 * Normalizes ISO 8601 (YYYY-MM-DD), Argentine numeric (DD/MM/YYYY, DD/MM/YY),
 * or Argentine Spanish month-name (DD Ago 26 / DD Agosto 2026) date strings
 * and checks calendar validity.
 */
export function normalizeStatementIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const ddmmyyyyMatch = /^(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](\d{4})$/.exec(
      trimmed,
    );
    if (ddmmyyyyMatch) {
      day = Number(ddmmyyyyMatch[1]);
      month = Number(ddmmyyyyMatch[2]);
      year = Number(ddmmyyyyMatch[3]);
    } else {
      const ddmmyyMatch = /^(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](\d{2})$/.exec(trimmed);
      if (ddmmyyMatch) {
        day = Number(ddmmyyMatch[1]);
        month = Number(ddmmyyMatch[2]);
        year = 2000 + Number(ddmmyyMatch[3]);
      } else {
        const spanishMatch =
          /^(0?[1-9]|[12]\d|3[01])[\s/-]+([a-záéíóúñ]+)\.?[\s/-]+(\d{2}|\d{4})$/i.exec(trimmed);
        if (!spanishMatch) {
          return null;
        }
        const resolvedMonth = SPANISH_MONTH_MAP[spanishMatch[2].toLowerCase()];
        if (!resolvedMonth) {
          return null;
        }
        day = Number(spanishMatch[1]);
        month = resolvedMonth;
        year = spanishMatch[3].length === 2 ? 2000 + Number(spanishMatch[3]) : Number(spanishMatch[3]);
      }
    }
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  const paddedMonth = String(month).padStart(2, '0');
  const paddedDay = String(day).padStart(2, '0');
  return `${year}-${paddedMonth}-${paddedDay}`;
}

/**
 * Normalizes optional text fields, mapping empty or placeholder strings to null.
 */
export function normalizeOptionalString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const collapsed = value.trim().replace(/\s+/g, ' ');
  if (!collapsed) {
    return null;
  }

  const lowered = collapsed.toLowerCase();
  if (lowered === 'null' || lowered === 'undefined' || lowered === 'n/a') {
    return null;
  }

  return collapsed.slice(0, maxLength);
}

/**
 * Canonicalizes common credit card network names when recognized.
 */
export function normalizeCardBrand(value: unknown): string | null {
  const normalized = normalizeOptionalString(value, 60);
  if (!normalized) {
    return null;
  }

  const lowered = normalized.toLowerCase();
  if (lowered === 'visa') {
    return 'Visa';
  }
  if (lowered === 'mastercard' || lowered === 'master card') {
    return 'Mastercard';
  }
  if (lowered === 'amex' || lowered === 'american express') {
    return 'Amex';
  }

  return normalized;
}

/**
 * Normalizes the currency code, mapping Argentine symbol variants and defaulting to ARS.
 */
export function normalizeCurrency(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_CURRENCY;
  }

  const normalized = value.trim().toUpperCase();
  if (!normalized) {
    return DEFAULT_CURRENCY;
  }

  if (
    normalized === 'U$S' ||
    normalized === 'US$' ||
    normalized === 'U$D' ||
    normalized === 'DOLARES' ||
    normalized === 'DÓLARES'
  ) {
    return 'USD';
  }

  if (normalized === '$' || normalized === 'AR$' || normalized === 'PESOS') {
    return DEFAULT_CURRENCY;
  }

  return /^[A-Z]{3}$/.test(normalized) ? normalized : DEFAULT_CURRENCY;
}

/**
 * Normalizes optional installment labels (e.g. "01/03"), mapping empty placeholders to null.
 */
export function normalizeInstallment(value: unknown): string | null {
  const normalized = normalizeOptionalString(value, 32);
  if (!normalized) {
    return null;
  }

  const lowered = normalized.toLowerCase();
  if (lowered === '-' || lowered === 'none') {
    return null;
  }

  return normalized;
}

function sanitizeStatementItem(entry: unknown): ExtractedStatementItem | null {
  if (!isPlainRecord(entry)) {
    return null;
  }

  const merchant = normalizeOptionalString(entry['merchant'], 180);
  const amount = parseSignedArgentineAmount(entry['amount']);

  // Drop illegible or incomplete rows rather than fabricating missing fields.
  if (!merchant || amount === null) {
    return null;
  }

  return {
    transaction_date: normalizeStatementIsoDate(entry['transaction_date']),
    merchant,
    amount,
    currency: normalizeCurrency(entry['currency']),
    installment: normalizeInstallment(entry['installment']),
    is_fee_or_tax: entry['is_fee_or_tax'] === true,
  };
}

/**
 * Parses and sanitizes the raw JSON response returned by Gemini into the fixed API contract.
 */
export function sanitizeGeminiStatementResponse(rawText: string): ExtractedStatement {
  const withoutFences = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed: unknown = JSON.parse(withoutFences);
  if (!isPlainRecord(parsed)) {
    throw new Error('Model response must be a JSON object.');
  }

  const rawItems = parsed['items'];
  if (!Array.isArray(rawItems)) {
    throw new Error('Model response must contain an items array.');
  }

  const items: ExtractedStatementItem[] = [];
  for (const entry of rawItems) {
    const sanitized = sanitizeStatementItem(entry);
    if (sanitized !== null) {
      items.push(sanitized);
    }
  }

  const itemDates = items
    .map((item) => item.transaction_date)
    .filter((date): date is string => date !== null)
    .sort();

  const inferredStart = itemDates.length > 0 ? itemDates[0] : null;
  const inferredEnd = itemDates.length > 0 ? itemDates[itemDates.length - 1] : null;

  return {
    statement_period_start:
      normalizeStatementIsoDate(parsed['statement_period_start']) ?? inferredStart,
    statement_period_end: normalizeStatementIsoDate(parsed['statement_period_end']) ?? inferredEnd,
    closing_date: normalizeStatementIsoDate(parsed['closing_date']),
    card_brand: normalizeCardBrand(parsed['card_brand']),
    items,
  };
}
