export type SupportedReceiptMimeType = 'image/jpeg' | 'image/png' | 'application/pdf';

export interface ExtractReceiptInput {
  readonly imageBase64: string;
  readonly mimeType: SupportedReceiptMimeType;
}

export interface ExtractedReceipt {
  readonly merchant: string | null;
  readonly purchase_date: string | null;
  readonly receipt_number: string | null;
  readonly total_amount: number | null;
  readonly currency: string;
  readonly suggested_concept: string | null;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_CURRENCY = 'ARS';

const SUPPORTED_MIME_TYPES = new Set<SupportedReceiptMimeType>([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);
const DATA_URL_PREFIX_PATTERN = /^data:([^;,]+);base64,(.+)$/is;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSupportedMimeType(value: string): value is SupportedReceiptMimeType {
  return SUPPORTED_MIME_TYPES.has(value as SupportedReceiptMimeType);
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
 * Validates and normalizes the JSON body sent to the extract-receipt Edge Function.
 */
export function validateAndNormalizeInput(payload: unknown): ValidationResult<ExtractReceiptInput> {
  if (!isPlainRecord(payload)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const rawImage = payload['imageBase64'];
  const rawMimeType = payload['mimeType'];

  if (typeof rawImage !== 'string' || !rawImage.trim()) {
    return { ok: false, error: 'Field "imageBase64" is required and must be a non-empty string.' };
  }

  if (rawMimeType !== undefined && typeof rawMimeType !== 'string') {
    return { ok: false, error: 'Field "mimeType" must be a string when provided.' };
  }

  const explicitMime = rawMimeType?.trim().toLowerCase();
  if (explicitMime !== undefined && explicitMime !== '' && !isSupportedMimeType(explicitMime)) {
    return {
      ok: false,
      error:
        'Unsupported receipt MIME type. Only image/jpeg, image/png, and application/pdf are allowed.',
    };
  }

  const trimmedImage = rawImage.trim();
  let detectedMime: SupportedReceiptMimeType | undefined;
  let base64Body = trimmedImage;

  if (trimmedImage.toLowerCase().startsWith('data:')) {
    const match = DATA_URL_PREFIX_PATTERN.exec(trimmedImage);
    if (!match) {
      return { ok: false, error: 'Malformed base64 data URL.' };
    }

    const dataUrlMime = match[1].trim().toLowerCase();
    if (!isSupportedMimeType(dataUrlMime)) {
      return {
        ok: false,
        error:
          'Unsupported receipt MIME type. Only image/jpeg, image/png, and application/pdf are allowed.',
      };
    }

    detectedMime = dataUrlMime;
    base64Body = match[2];
  }

  if (
    explicitMime !== undefined &&
    explicitMime !== '' &&
    detectedMime !== undefined &&
    explicitMime !== detectedMime
  ) {
    return {
      ok: false,
      error: 'Provided "mimeType" does not match the data URL MIME type.',
    };
  }

  const resolvedMime: SupportedReceiptMimeType =
    (explicitMime && isSupportedMimeType(explicitMime) ? explicitMime : undefined) ??
    detectedMime ??
    'image/jpeg';

  const cleanBase64 = base64Body.replace(/\s+/g, '');
  if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !BASE64_PATTERN.test(cleanBase64)) {
    return { ok: false, error: 'Field "imageBase64" does not contain valid base64 data.' };
  }

  const decodedBytes = calculateDecodedBase64Bytes(cleanBase64);
  if (decodedBytes <= 0) {
    return { ok: false, error: 'Decoded image cannot be empty.' };
  }

  if (decodedBytes > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image size exceeds the maximum allowed limit of 5 MB.' };
  }

  return {
    ok: true,
    value: {
      imageBase64: cleanBase64,
      mimeType: resolvedMime,
    },
  };
}

/**
 * Parses numeric values or Argentine/standard currency strings into positive 2-decimal numbers.
 */
export function parseArgentineNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return Math.round(value * 100) / 100;
  }

  if (typeof value !== 'string') {
    return null;
  }

  let cleaned = value.trim().replace(/(?:ARS|\$|\s)/gi, '');
  if (!cleaned) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Argentine style: 87.018,64 -> 87018.64
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US style: 87,018.64 -> 87018.64
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const commaMatches = cleaned.match(/,/g) ?? [];
    if (commaMatches.length > 1 && /^\d{1,3}(,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    const dotMatches = cleaned.match(/\./g) ?? [];
    if (dotMatches.length > 1 && /^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.round(parsed * 100) / 100;
}

/**
 * Normalizes ISO 8601 (YYYY-MM-DD) or Argentine (DD/MM/YYYY) date strings and checks calendar validity.
 */
export function normalizeIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const argMatch = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
    if (!argMatch) {
      return null;
    }
    day = Number(argMatch[1]);
    month = Number(argMatch[2]);
    year = Number(argMatch[3]);
  }

  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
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
 * Normalizes the currency code, defaulting to ARS when missing or invalid.
 */
export function normalizeCurrency(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_CURRENCY;
  }

  const normalized = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : DEFAULT_CURRENCY;
}

/**
 * Parses and sanitizes the raw JSON response returned by Gemini into the fixed API contract.
 */
export function sanitizeGeminiReceiptResponse(rawText: string): ExtractedReceipt {
  const withoutFences = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed: unknown = JSON.parse(withoutFences);
  if (!isPlainRecord(parsed)) {
    throw new Error('Model response must be a JSON object.');
  }

  return {
    merchant: normalizeOptionalString(parsed['merchant'], 160),
    purchase_date: normalizeIsoDate(parsed['purchase_date']),
    receipt_number: normalizeOptionalString(parsed['receipt_number'], 64),
    total_amount: parseArgentineNumber(parsed['total_amount']),
    currency: normalizeCurrency(parsed['currency']),
    suggested_concept: normalizeOptionalString(parsed['suggested_concept'], 60),
  };
}
