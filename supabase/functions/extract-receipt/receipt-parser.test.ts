import {
  MAX_IMAGE_BYTES,
  normalizeCurrency,
  normalizeIsoDate,
  parseArgentineNumber,
  sanitizeGeminiReceiptResponse,
  validateAndNormalizeInput,
} from './receipt-parser.ts';

function assertEquals<T>(actual: T, expected: T, message?: string): void {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${expectedJson}, received ${actualJson}`,
    );
  }
}

function assertThrows(fn: () => unknown, message?: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }

  if (!threw) {
    throw new Error(message ?? 'Expected function to throw, but it did not.');
  }
}

const SAMPLE_BASE64 = btoa('sample-jpeg-bytes');

Deno.test('validateAndNormalizeInput accepts raw base64 and defaults mimeType to image/jpeg', () => {
  const result = validateAndNormalizeInput({ imageBase64: SAMPLE_BASE64 });
  assertEquals(result, {
    ok: true,
    value: {
      imageBase64: SAMPLE_BASE64,
      mimeType: 'image/jpeg',
    },
  });
});

Deno.test('validateAndNormalizeInput strips data URL prefix for JPEG and PNG', () => {
  const result = validateAndNormalizeInput({
    imageBase64: `data:image/png;base64,${SAMPLE_BASE64}`,
  });
  assertEquals(result, {
    ok: true,
    value: {
      imageBase64: SAMPLE_BASE64,
      mimeType: 'image/png',
    },
  });
});

Deno.test('validateAndNormalizeInput accepts application/pdf as raw base64 and data URL', () => {
  const rawPdf = validateAndNormalizeInput({
    imageBase64: SAMPLE_BASE64,
    mimeType: 'application/pdf',
  });
  assertEquals(rawPdf, {
    ok: true,
    value: {
      imageBase64: SAMPLE_BASE64,
      mimeType: 'application/pdf',
    },
  });

  const dataUrlPdf = validateAndNormalizeInput({
    imageBase64: `data:application/pdf;base64,${SAMPLE_BASE64}`,
  });
  assertEquals(dataUrlPdf, {
    ok: true,
    value: {
      imageBase64: SAMPLE_BASE64,
      mimeType: 'application/pdf',
    },
  });
});

Deno.test('validateAndNormalizeInput rejects unsupported MIME types and oversized payloads', () => {
  const unsupportedMime = validateAndNormalizeInput({
    imageBase64: SAMPLE_BASE64,
    mimeType: 'text/plain',
  });
  assertEquals(unsupportedMime.ok, false);

  const oversizedBase64Length = Math.ceil((MAX_IMAGE_BYTES + 3) / 3) * 4;
  const oversized = validateAndNormalizeInput({
    imageBase64: 'A'.repeat(oversizedBase64Length),
    mimeType: 'image/jpeg',
  });
  assertEquals(oversized.ok, false);

  const invalidBase64 = validateAndNormalizeInput({
    imageBase64: 'not-valid-base64!!!',
  });
  assertEquals(invalidBase64.ok, false);
});

Deno.test('parseArgentineNumber parses Argentine strings and numbers cleanly', () => {
  assertEquals(parseArgentineNumber(87018.64), 87018.64);
  assertEquals(parseArgentineNumber('87.018,64'), 87018.64);
  assertEquals(parseArgentineNumber('$ 1.250,50'), 1250.5);
  assertEquals(parseArgentineNumber('1500'), 1500);
  assertEquals(parseArgentineNumber(0), null);
  assertEquals(parseArgentineNumber(-120), null);
  assertEquals(parseArgentineNumber('invalid'), null);
});

Deno.test('normalizeIsoDate validates ISO dates and converts DD/MM/YYYY', () => {
  assertEquals(normalizeIsoDate('2026-11-22'), '2026-11-22');
  assertEquals(normalizeIsoDate('22/11/2026'), '2026-11-22');
  assertEquals(normalizeIsoDate('2026-02-30'), null);
  assertEquals(normalizeIsoDate('not-a-date'), null);
});

Deno.test('normalizeCurrency preserves valid 3-letter codes and defaults to ARS', () => {
  assertEquals(normalizeCurrency('usd'), 'USD');
  assertEquals(normalizeCurrency(''), 'ARS');
  assertEquals(normalizeCurrency(null), 'ARS');
});

Deno.test('sanitizeGeminiReceiptResponse normalizes structured and fenced JSON responses', () => {
  const sanitized = sanitizeGeminiReceiptResponse(
    '```json\n{"merchant":"  YPF   S.A. ","purchase_date":"15/11/2026","receipt_number":"0004-00012345","total_amount":"87.018,64","currency":"","suggested_concept":"Combustible"}\n```',
  );

  assertEquals(sanitized, {
    merchant: 'YPF S.A.',
    purchase_date: '2026-11-15',
    receipt_number: '0004-00012345',
    total_amount: 87018.64,
    currency: 'ARS',
    suggested_concept: 'Combustible',
  });

  const partial = sanitizeGeminiReceiptResponse(
    JSON.stringify({
      merchant: 'null',
      purchase_date: null,
      receipt_number: '',
      total_amount: null,
      currency: null,
      suggested_concept: 'Almuerzo',
    }),
  );

  assertEquals(partial, {
    merchant: null,
    purchase_date: null,
    receipt_number: null,
    total_amount: null,
    currency: 'ARS',
    suggested_concept: 'Almuerzo',
  });

  assertThrows(() => sanitizeGeminiReceiptResponse('not json'));
});
