import { createJsonResponse, handleCorsPreflight } from '../_shared/cors.ts';
import {
  ExtractedReceipt,
  sanitizeGeminiReceiptResponse,
  validateAndNormalizeInput,
} from './receipt-parser.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const AUTH_TIMEOUT_MS = 10_000;
const GEMINI_TIMEOUT_MS = 55_000;

const RECEIPT_EXTRACTION_PROMPT = [
  'You are an Argentine accounting OCR assistant extracting structured fields from purchase receipts and invoices (tickets, Factura A/B/C).',
  'Analyze the provided receipt image or PDF document and extract only clearly legible values.',
  'Formatting rules:',
  '- Argentine receipts often format numbers with dots for thousands and commas for decimals (e.g., "87.018,64" -> 87018.64). Return total_amount as a standard decimal number.',
  '- Dates on Argentine receipts are usually DD/MM/YYYY or DD/MM/YY. Convert purchase_date strictly to ISO 8601 format YYYY-MM-DD.',
  '- merchant: Legal business name (Razón Social) or merchant name at the top of the receipt.',
  '- receipt_number: Invoice or ticket number (N° de Comprobante / Punto de Venta + Número, e.g., "0004-00012345").',
  '- currency: Use "ARS" unless another 3-letter currency code (e.g., "USD") is explicitly printed.',
  '- suggested_concept: Provide a concise category/reason in Spanish (1 to 3 words, e.g., "Almuerzo", "Combustible", "Ferretería", "Transporte", "Peaje", "Supermercado", "Librería").',
  '- Never guess or fabricate illegible values. If any field cannot be read with confidence, return null for that field.',
].join('\n');

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    merchant: { type: 'STRING', nullable: true },
    purchase_date: { type: 'STRING', nullable: true },
    receipt_number: { type: 'STRING', nullable: true },
    total_amount: { type: 'NUMBER', nullable: true },
    currency: { type: 'STRING' },
    suggested_concept: { type: 'STRING', nullable: true },
  },
  required: [
    'merchant',
    'purchase_date',
    'receipt_number',
    'total_amount',
    'currency',
    'suggested_concept',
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
    return createJsonResponse({ error: 'Receipt extraction service is not configured.' }, 500);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return createJsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const validation = validateAndNormalizeInput(body);
  if (!validation.ok) {
    return createJsonResponse({ error: validation.error }, 400);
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
              { text: RECEIPT_EXTRACTION_PROMPT },
              {
                inlineData: {
                  mimeType: validation.value.mimeType,
                  data: validation.value.imageBase64,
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
      console.error('[extract-receipt] Gemini API error', {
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
        return createJsonResponse({ error: 'Receipt file could not be processed.' }, 400);
      }

      return createJsonResponse({ error: 'Failed to process receipt with AI service.' }, 502);
    }

    const geminiPayload: unknown = await geminiResponse.json();
    const rawCandidateText = extractCandidateText(geminiPayload);
    if (!rawCandidateText) {
      return createJsonResponse({ error: 'AI service returned an empty extraction result.' }, 502);
    }

    let extractedReceipt: ExtractedReceipt;
    try {
      extractedReceipt = sanitizeGeminiReceiptResponse(rawCandidateText);
    } catch {
      return createJsonResponse({ error: 'AI service returned malformed receipt data.' }, 502);
    }

    return createJsonResponse(extractedReceipt, 200);
  } catch (error: unknown) {
    if (isTimeoutError(error)) {
      return createJsonResponse(
        { error: 'Receipt extraction request timed out. Please try again.' },
        504,
      );
    }

    return createJsonResponse({ error: 'Unable to reach AI extraction service.' }, 502);
  }
});
