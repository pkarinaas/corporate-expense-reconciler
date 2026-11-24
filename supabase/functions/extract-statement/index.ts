import { createJsonResponse, handleCorsPreflight } from '../_shared/cors.ts';
import {
  ExtractedStatement,
  sanitizeGeminiStatementResponse,
  validateAndNormalizeStatementInput,
} from './statement-parser.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const AUTH_TIMEOUT_MS = 10_000;
const GEMINI_TIMEOUT_MS = 55_000;

const STATEMENT_EXTRACTION_PROMPT = [
  'You are an Argentine accounting OCR assistant extracting structured data from corporate credit card statements (Visa, Mastercard, American Express / Amex).',
  'Analyze the provided PDF or image statement and extract the statement metadata and every individual transaction, refund, fee, and tax line item.',
  'Extraction and formatting rules:',
  '- Dates on Argentine statements may appear either as DD/MM/YYYY or DD/MM/YY (e.g., "25/10/26" -> "2026-10-25"), OR in grouped tabular Visa/bank format where the left-hand date column prints "<YY> <Month>" once at the top of a group (e.g., "26 Agosto" = year 2026, month 08; "25 Dic" = year 2025, month 12) or "<Month>" alone (inheriting the active year), while each subsequent row prints only the 2-digit day ("20", "21", "27").',
  '- Carry-forward rule: The active year and month from a group header MUST carry forward to every following transaction row until a new month or year header appears. Example: group header "26 Agosto" with day "20" -> "2026-08-20"; the next row without a month header and day "21" -> "2026-08-21".',
  '- Supported Spanish month names (full and abbreviated): Enero/Ene (01), Febrero/Feb (02), Marzo/Mar (03), Abril/Abr (04), Mayo/May (05), Junio/Jun (06), Julio/Jul (07), Agosto/Ago (08), Septiembre/Sep/Set (09), Octubre/Oct (10), Noviembre/Nov (11), Diciembre/Dic (12). Convert all extracted dates strictly to ISO 8601 format YYYY-MM-DD, or null only if genuinely illegible.',
  '- The 6-digit number immediately following the day in tabular statements (e.g., "225037", "127315") is the coupon/voucher number (N° de Cupón) and MUST NOT be confused with part of the date or the transaction amount.',
  '- statement_period_start / statement_period_end / closing_date: Extract the billing cycle start date, end date, and closing date (Fecha de Cierre) if printed. If the file is a cropped excerpt without formal header dates, infer statement_period_start from the earliest extracted transaction date and statement_period_end from the latest extracted transaction date when possible, and leave closing_date as null if not explicitly shown.',
  '- card_brand: Extract the card network brand (e.g., "Visa", "Mastercard", "Amex"), or null if unclear.',
  '- Argentine numbers often use dots for thousands and commas for decimals (e.g., "87.018,64" -> 87018.64). Return amount as a standard decimal number.',
  '- Extract both ARS and USD charges. Set currency to "ARS" or "USD" (e.g., when labeled U$S / US$ / USD) for each item, defaulting to "ARS".',
  '- Refunds, credits, and bonificaciones (e.g., "DEVOLUCION", "BONIF.", "-1.500,00", "1.500,00 CR") MUST keep a negative sign on amount (e.g., -1500).',
  '- Include bank taxes, fees, and interest lines (e.g., IVA, Impuesto de Sellos, Mantenimiento de Cuenta, Percepciones RG/AFIP, Intereses, Comisiones) and set is_fee_or_tax to true for those rows; set is_fee_or_tax to false for regular merchant purchases and refunds.',
  '- installment: Extract installment indicator when printed (e.g., "01/03", "03/06", "C.02/06" -> "02/06"), or null if single-payment or not applicable.',
  '- Exclude summary total, subtotal, minimum payment, previous balance, and statement payment lines ("SALDO ANTERIOR", "SU PAGO", "TOTAL A PAGAR", "PAGO MINIMO") unless it is a merchant refund or credit adjustment.',
  '- Never guess or fabricate illegible rows or values. Skip any row whose merchant name or amount cannot be read with confidence.',
].join('\n');

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    statement_period_start: { type: 'STRING', nullable: true },
    statement_period_end: { type: 'STRING', nullable: true },
    closing_date: { type: 'STRING', nullable: true },
    card_brand: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          transaction_date: { type: 'STRING', nullable: true },
          merchant: { type: 'STRING' },
          amount: { type: 'NUMBER' },
          currency: { type: 'STRING' },
          installment: { type: 'STRING', nullable: true },
          is_fee_or_tax: { type: 'BOOLEAN' },
        },
        required: [
          'transaction_date',
          'merchant',
          'amount',
          'currency',
          'installment',
          'is_fee_or_tax',
        ],
      },
    },
  },
  required: [
    'statement_period_start',
    'statement_period_end',
    'closing_date',
    'card_brand',
    'items',
  ],
};

interface GeminiCandidateResponse {
  readonly candidates?: readonly {
    readonly content?: {
      readonly parts?: readonly { readonly text?: string }[];
    };
  }[];
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')
  );
}

/**
 * Verifies the caller's Bearer JWT against Supabase Auth.
 */
async function authenticateRequest(request: Request): Promise<boolean | null> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) {
    return false;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const supabaseAuthKey =
    Deno.env.get('SUPABASE_ANON_KEY')?.trim() ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')?.trim();

  if (!supabaseUrl || !supabaseAuthKey) {
    return null;
  }

  try {
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        apikey: supabaseAuthKey,
      },
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });

    if (!authResponse.ok) {
      return false;
    }

    const userPayload: unknown = await authResponse.json();
    return (
      typeof userPayload === 'object' &&
      userPayload !== null &&
      typeof (userPayload as Record<string, unknown>)['id'] === 'string'
    );
  } catch {
    return false;
  }
}

function extractCandidateText(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const candidateResponse = payload as GeminiCandidateResponse;
  const parts = candidateResponse.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return null;
  }

  const text = parts
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();

  return text || null;
}

Deno.serve(async (request: Request): Promise<Response> => {
  const preflightResponse = handleCorsPreflight(request);
  if (preflightResponse) {
    return preflightResponse;
  }

  if (request.method !== 'POST') {
    return createJsonResponse({ error: 'Method not allowed. Use POST.' }, 405);
  }

  const authStatus = await authenticateRequest(request);
  if (authStatus === null) {
    return createJsonResponse({ error: 'Authentication service is not configured.' }, 500);
  }
  if (!authStatus) {
    return createJsonResponse({ error: 'Unauthorized.' }, 401);
  }

  const geminiApiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!geminiApiKey) {
    return createJsonResponse({ error: 'Statement extraction service is not configured.' }, 500);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return createJsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const validation = validateAndNormalizeStatementInput(body);
  if (!validation.ok) {
    return createJsonResponse({ error: validation.error }, validation.status);
  }

  const geminiModel = Deno.env.get('GEMINI_MODEL')?.trim() || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    geminiModel,
  )}:generateContent`;

  try {
    const geminiResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: STATEMENT_EXTRACTION_PROMPT },
              {
                inlineData: {
                  mimeType: validation.value.mimeType,
                  data: validation.value.fileBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    });

    if (!geminiResponse.ok) {
      const errorBody = await geminiResponse.text().catch(() => '');
      console.error('[extract-statement] Gemini API error', {
        model: geminiModel,
        status: geminiResponse.status,
        body: errorBody.slice(0, 1000),
      });

      if (geminiResponse.status === 429) {
        return createJsonResponse(
          { error: 'AI service quota or rate limit exceeded. Please try again later.' },
          429,
        );
      }

      if (geminiResponse.status === 400) {
        return createJsonResponse({ error: 'Statement file could not be processed.' }, 400);
      }

      return createJsonResponse({ error: 'Failed to process statement with AI service.' }, 502);
    }

    const geminiPayload: unknown = await geminiResponse.json();
    const rawCandidateText = extractCandidateText(geminiPayload);
    if (!rawCandidateText) {
      return createJsonResponse({ error: 'AI service returned an empty extraction result.' }, 502);
    }

    let extractedStatement: ExtractedStatement;
    try {
      extractedStatement = sanitizeGeminiStatementResponse(rawCandidateText);
    } catch {
      return createJsonResponse({ error: 'AI service returned malformed statement data.' }, 502);
    }

    return createJsonResponse(extractedStatement, 200);
  } catch (error: unknown) {
    if (isTimeoutError(error)) {
      return createJsonResponse(
        { error: 'Statement extraction request timed out. Please try again.' },
        504,
      );
    }

    return createJsonResponse({ error: 'Unable to reach AI extraction service.' }, 502);
  }
});
