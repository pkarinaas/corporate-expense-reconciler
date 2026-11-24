import {
  MAX_STATEMENT_BYTES,
  normalizeCardBrand,
  normalizeCurrency,
  normalizeInstallment,
  normalizeStatementIsoDate,
  parseSignedArgentineAmount,
  sanitizeGeminiStatementResponse,
  SUPPORTED_STATEMENT_MIME_TYPES,
  validateAndNormalizeStatementInput,
} from './statement-parser.ts';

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

const SAMPLE_PDF_BASE64 = btoa('%PDF-1.4 sample statement content');
const SAMPLE_IMAGE_BASE64 = btoa('sample-image-bytes');

Deno.test('validateAndNormalizeStatementInput accepts all supported MIME types', () => {
  for (const mimeType of SUPPORTED_STATEMENT_MIME_TYPES) {
    const raw = mimeType === 'application/pdf' ? SAMPLE_PDF_BASE64 : SAMPLE_IMAGE_BASE64;
    const result = validateAndNormalizeStatementInput({
      fileBase64: raw,
      mimeType,
    });

    assertEquals(result, {
      ok: true,
      value: {
        fileBase64: raw,
        mimeType,
      },
    });
  }
});

Deno.test('validateAndNormalizeStatementInput strips matching data URL prefix', () => {
  const result = validateAndNormalizeStatementInput({
    fileBase64: `data:application/pdf;base64,${SAMPLE_PDF_BASE64}`,
    mimeType: 'application/pdf',
  });

  assertEquals(result, {
    ok: true,
    value: {
      fileBase64: SAMPLE_PDF_BASE64,
      mimeType: 'application/pdf',
    },
  });
});

Deno.test('validateAndNormalizeStatementInput rejects invalid MIME types, mismatches, and malformed inputs', () => {
  const nonObject = validateAndNormalizeStatementInput(null);
  assertEquals(nonObject, {
    ok: false,
    status: 400,
    error: 'Request body must be a JSON object.',
  });

  const missingMime = validateAndNormalizeStatementInput({
    fileBase64: SAMPLE_PDF_BASE64,
  });
  assertEquals(missingMime.ok, false);
  if (!missingMime.ok) {
    assertEquals(missingMime.status, 400);
  }

  const unsupportedMime = validateAndNormalizeStatementInput({
    fileBase64: SAMPLE_PDF_BASE64,
    mimeType: 'text/plain',
  });
  assertEquals(unsupportedMime.ok, false);
  if (!unsupportedMime.ok) {
    assertEquals(unsupportedMime.status, 400);
  }

  const mismatchedMime = validateAndNormalizeStatementInput({
    fileBase64: `data:image/png;base64,${SAMPLE_IMAGE_BASE64}`,
    mimeType: 'application/pdf',
  });
  assertEquals(mismatchedMime, {
    ok: false,
    status: 400,
    error: 'Provided "mimeType" does not match the data URL MIME type.',
  });

  const invalidBase64 = validateAndNormalizeStatementInput({
    fileBase64: 'not-valid-base64!!!',
    mimeType: 'application/pdf',
  });
  assertEquals(invalidBase64.ok, false);
  if (!invalidBase64.ok) {
    assertEquals(invalidBase64.status, 400);
  }
});

Deno.test('validateAndNormalizeStatementInput returns 413 when decoded file exceeds 10 MB', () => {
  const oversizedBase64Length = Math.ceil((MAX_STATEMENT_BYTES + 3) / 3) * 4;
  const oversized = validateAndNormalizeStatementInput({
    fileBase64: 'A'.repeat(oversizedBase64Length),
    mimeType: 'application/pdf',
  });

  assertEquals(oversized, {
    ok: false,
    status: 413,
    error: 'Statement file exceeds the maximum allowed limit of 10 MB.',
  });
});

Deno.test('parseSignedArgentineAmount handles positive, negative, refund, and invalid values', () => {
  assertEquals(parseSignedArgentineAmount(87018.64), 87018.64);
  assertEquals(parseSignedArgentineAmount('87.018,64'), 87018.64);
  assertEquals(parseSignedArgentineAmount('$ 1.250,50'), 1250.5);
  assertEquals(parseSignedArgentineAmount('87.018'), 87018);

  // Refunds, credits, and bonificaciones must preserve negative sign
  assertEquals(parseSignedArgentineAmount(-250.75), -250.75);
  assertEquals(parseSignedArgentineAmount('-12.500,50'), -12500.5);
  assertEquals(parseSignedArgentineAmount('1.200,00-'), -1200);
  assertEquals(parseSignedArgentineAmount('(450,25)'), -450.25);
  assertEquals(parseSignedArgentineAmount('ARS 300,00 CR'), -300);
  assertEquals(parseSignedArgentineAmount('U$S -19,99'), -19.99);

  // Zero and non-numeric values are rejected
  assertEquals(parseSignedArgentineAmount(0), null);
  assertEquals(parseSignedArgentineAmount('0,00'), null);
  assertEquals(parseSignedArgentineAmount(Number.NaN), null);
  assertEquals(parseSignedArgentineAmount(Number.POSITIVE_INFINITY), null);
  assertEquals(parseSignedArgentineAmount('invalid'), null);
  assertEquals(parseSignedArgentineAmount('-10-'), null);
});

Deno.test('normalizeStatementIsoDate normalizes YYYY-MM-DD, DD/MM/YYYY, DD/MM/YY, and Spanish month-name dates', () => {
  assertEquals(normalizeStatementIsoDate('2026-10-25'), '2026-10-25');
  assertEquals(normalizeStatementIsoDate('25/10/2026'), '2026-10-25');
  assertEquals(normalizeStatementIsoDate('25-10-2026'), '2026-10-25');
  assertEquals(normalizeStatementIsoDate('25/10/26'), '2026-10-25');
  assertEquals(normalizeStatementIsoDate('5/1/26'), '2026-01-05');
  assertEquals(normalizeStatementIsoDate('20 Ago 26'), '2026-08-20');
  assertEquals(normalizeStatementIsoDate('20 Agosto 2026'), '2026-08-20');
  assertEquals(normalizeStatementIsoDate('05-Dic-25'), '2025-12-05');
  assertEquals(normalizeStatementIsoDate('15 Set 26'), '2026-09-15');

  // Invalid calendar dates and non-date strings
  assertEquals(normalizeStatementIsoDate('2026-02-30'), null);
  assertEquals(normalizeStatementIsoDate('31/04/26'), null);
  assertEquals(normalizeStatementIsoDate('31 Abr 26'), null);
  assertEquals(normalizeStatementIsoDate('not-a-date'), null);
  assertEquals(normalizeStatementIsoDate(null), null);
});

Deno.test('normalizeCurrency, normalizeCardBrand, and normalizeInstallment clean metadata cleanly', () => {
  assertEquals(normalizeCurrency('usd'), 'USD');
  assertEquals(normalizeCurrency('U$S'), 'USD');
  assertEquals(normalizeCurrency(''), 'ARS');
  assertEquals(normalizeCurrency(null), 'ARS');
  assertEquals(normalizeCurrency('INVALID'), 'ARS');

  assertEquals(normalizeCardBrand('  VISA '), 'Visa');
  assertEquals(normalizeCardBrand('master card'), 'Mastercard');
  assertEquals(normalizeCardBrand('american express'), 'Amex');
  assertEquals(normalizeCardBrand(''), null);

  assertEquals(normalizeInstallment(' 01/03 '), '01/03');
  assertEquals(normalizeInstallment('-'), null);
  assertEquals(normalizeInstallment('N/A'), null);
});

Deno.test('sanitizeGeminiStatementResponse parses structured statements, drops illegible rows, and rejects malformed payloads', () => {
  const sanitized = sanitizeGeminiStatementResponse(
    '```json\n' +
      JSON.stringify({
        statement_period_start: '25/09/26',
        statement_period_end: '24/10/26',
        closing_date: '24/10/2026',
        card_brand: 'VISA',
        items: [
          {
            transaction_date: '02/10/26',
            merchant: '  YPF   FULL  ',
            amount: '87.018,64',
            currency: 'ARS',
            installment: null,
            is_fee_or_tax: false,
          },
          {
            transaction_date: '10/10/26',
            merchant: 'AMAZON WEB SERVICES',
            amount: '15,50',
            currency: 'U$S',
            installment: '',
            is_fee_or_tax: false,
          },
          {
            transaction_date: '12/10/26',
            merchant: 'BONIFICACION CONSUMO',
            amount: '-5.400,00',
            currency: '',
            installment: null,
            is_fee_or_tax: false,
          },
          {
            transaction_date: '15/10/26',
            merchant: 'MERCADO LIBRE',
            amount: 12000,
            currency: 'ARS',
            installment: '01/03',
            is_fee_or_tax: false,
          },
          {
            transaction_date: '24/10/26',
            merchant: 'IMPUESTO DE SELLOS',
            amount: '1.850,25',
            currency: null,
            installment: '-',
            is_fee_or_tax: true,
          },
          {
            transaction_date: '24/10/26',
            merchant: 'null',
            amount: '100,00',
            currency: 'ARS',
            installment: null,
            is_fee_or_tax: false,
          },
          {
            transaction_date: '24/10/26',
            merchant: 'ILLEGIBLE AMOUNT ROW',
            amount: null,
            currency: 'ARS',
            installment: null,
            is_fee_or_tax: false,
          },
        ],
      }) +
      '\n```',
  );

  assertEquals(sanitized, {
    statement_period_start: '2026-09-25',
    statement_period_end: '2026-10-24',
    closing_date: '2026-10-24',
    card_brand: 'Visa',
    items: [
      {
        transaction_date: '2026-10-02',
        merchant: 'YPF FULL',
        amount: 87018.64,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-10-10',
        merchant: 'AMAZON WEB SERVICES',
        amount: 15.5,
        currency: 'USD',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-10-12',
        merchant: 'BONIFICACION CONSUMO',
        amount: -5400,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-10-15',
        merchant: 'MERCADO LIBRE',
        amount: 12000,
        currency: 'ARS',
        installment: '01/03',
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-10-24',
        merchant: 'IMPUESTO DE SELLOS',
        amount: 1850.25,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: true,
      },
    ],
  });

  assertThrows(() => sanitizeGeminiStatementResponse('not json'));
  assertThrows(() => sanitizeGeminiStatementResponse('[]'));
  assertThrows(() => sanitizeGeminiStatementResponse(JSON.stringify({ card_brand: 'Visa' })));
});

Deno.test('sanitizeGeminiStatementResponse preserves carry-forward Argentine dates and infers cropped statement period bounds', () => {
  const croppedVisaStatement = sanitizeGeminiStatementResponse(
    JSON.stringify({
      statement_period_start: null,
      statement_period_end: null,
      closing_date: null,
      card_brand: 'Visa',
      items: [
        {
          transaction_date: '2026-08-20',
          merchant: 'ESTACION DE SERVICIO',
          amount: '45.200,00',
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-08-21',
          merchant: 'LIBRERIA COMERCIAL',
          amount: '12.350,50',
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-08-27',
          merchant: 'PEAJE AUTOPISTA',
          amount: '2.100,00',
          currency: 'ARS',
          installment: null,
          is_fee_or_tax: false,
        },
        {
          transaction_date: '2026-09-01',
          merchant: 'SUPERMERCADO NORTE',
          amount: '64.890,10',
          currency: 'ARS',
          installment: '01/03',
          is_fee_or_tax: false,
        },
      ],
    }),
  );

  assertEquals(croppedVisaStatement, {
    statement_period_start: '2026-08-20',
    statement_period_end: '2026-09-01',
    closing_date: null,
    card_brand: 'Visa',
    items: [
      {
        transaction_date: '2026-08-20',
        merchant: 'ESTACION DE SERVICIO',
        amount: 45200,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-08-21',
        merchant: 'LIBRERIA COMERCIAL',
        amount: 12350.5,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-08-27',
        merchant: 'PEAJE AUTOPISTA',
        amount: 2100,
        currency: 'ARS',
        installment: null,
        is_fee_or_tax: false,
      },
      {
        transaction_date: '2026-09-01',
        merchant: 'SUPERMERCADO NORTE',
        amount: 64890.1,
        currency: 'ARS',
        installment: '01/03',
        is_fee_or_tax: false,
      },
    ],
  });
});
