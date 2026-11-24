import { Expense } from '../models/expense.model';
import { CreditCardStatement, StatementLine } from '../models/statement.model';

export type MatchConfidenceLevel = 'high' | 'medium';

export type MatchReasonCode =
  | 'exact_amount_and_date'
  | 'exact_amount_and_merchant'
  | 'exact_amount_close_date'
  | 'close_amount_and_date';

export interface MatchSuggestion {
  readonly statementLineId: string;
  readonly expenseId: string;
  readonly confidence: MatchConfidenceLevel;
  readonly score: number;
  readonly amountDiff: number;
  readonly dateDiffDays: number;
  readonly merchantScore: number;
  readonly reasonCode: MatchReasonCode;
  readonly reason: string;
}

export interface ReconciliationDateWindow {
  readonly fromDate: string;
  readonly toDate: string;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const BILLING_PERIOD_PATTERN = /^(\d{4})-(\d{2})$/;
const MAX_AMOUNT_DIFF = 0.01;
const MAX_DATE_DIFF_DAYS = 5;
const PERIOD_PADDING_DAYS = 7;
const LINES_FALLBACK_PADDING_DAYS = 10;
const MS_PER_DAY = 86_400_000;

const MERCHANT_NOISE_TOKENS = new Set([
  'SA',
  'SRL',
  'SAS',
  'SH',
  'AR',
  'ARG',
  'MERPAGO',
  'MERCADOPAGO',
  'PAYU',
  'TACATACA',
  'DLOCAL',
  'FISERV',
  'PRISMA',
  'MODO',
  'DE',
  'LA',
  'EL',
  'LOS',
  'LAS',
]);

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseIsoDateToUtcMs(isoDate: string): number | null {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return utcMs;
}

function formatUtcMsToIsoDate(utcMs: number): string {
  const date = new Date(utcMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLineCurrency(line: StatementLine): string {
  const raw = line.metadata.currency;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase() : 'ARS';
}

function extractMeaningfulTokens(normalizedText: string): string[] {
  const allTokens = normalizedText.split(' ').filter((token) => token.length >= 2);
  const filtered = allTokens.filter((token) => !MERCHANT_NOISE_TOKENS.has(token));
  return filtered.length > 0 ? filtered : allTokens;
}

/**
 * Normalizes a merchant string to uppercase ASCII alphanumeric words.
 */
export function normalizeMerchantText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Computes normalized merchant similarity in [0, 1] supporting compact substring and token matching.
 */
export function computeMerchantSimilarity(
  statementMerchant: string,
  expenseMerchant: string,
): number {
  const normalizedA = normalizeMerchantText(statementMerchant);
  const normalizedB = normalizeMerchantText(expenseMerchant);
  if (!normalizedA || !normalizedB) {
    return 0;
  }

  if (normalizedA === normalizedB) {
    return 1;
  }

  const compactA = normalizedA.replace(/\s+/g, '');
  const compactB = normalizedB.replace(/\s+/g, '');
  const shorterCompactLength = Math.min(compactA.length, compactB.length);
  if (
    shorterCompactLength >= 3 &&
    (compactA.includes(compactB) || compactB.includes(compactA))
  ) {
    return 0.85;
  }

  const tokensA = extractMeaningfulTokens(normalizedA);
  const tokensB = extractMeaningfulTokens(normalizedB);
  if (tokensA.length === 0 || tokensB.length === 0) {
    return 0;
  }

  let matchedCount = 0;
  for (const tokenA of tokensA) {
    const hasMatch = tokensB.some(
      (tokenB) =>
        tokenA === tokenB ||
        (Math.min(tokenA.length, tokenB.length) >= 4 &&
          (tokenA.includes(tokenB) || tokenB.includes(tokenA))),
    );
    if (hasMatch) {
      matchedCount++;
    }
  }

  if (matchedCount === 0) {
    return 0;
  }

  const overlapRatio = matchedCount / Math.min(tokensA.length, tokensB.length);
  return Math.round(Math.min(0.8, overlapRatio * 0.8) * 100) / 100;
}

/**
 * Computes absolute calendar-day difference between two ISO dates (YYYY-MM-DD).
 */
export function calculateDateDiffDays(isoDateA: string, isoDateB: string): number | null {
  const utcA = parseIsoDateToUtcMs(isoDateA);
  const utcB = parseIsoDateToUtcMs(isoDateB);
  if (utcA === null || utcB === null) {
    return null;
  }

  return Math.round(Math.abs(utcA - utcB) / MS_PER_DAY);
}

/**
 * Adds a signed number of days to an ISO date string (YYYY-MM-DD) using UTC calendar arithmetic.
 */
export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const utcMs = parseIsoDateToUtcMs(isoDate);
  if (utcMs === null) {
    return isoDate;
  }
  return formatUtcMsToIsoDate(utcMs + deltaDays * MS_PER_DAY);
}

/**
 * Derives the inclusive candidate expense date window around a credit card statement.
 */
export function calculateReconciliationDateWindow(
  statement: CreditCardStatement,
): ReconciliationDateWindow {
  const rawStart = statement.metadata.statement_period_start?.trim() ?? '';
  const rawEnd = statement.metadata.statement_period_end?.trim() ?? '';

  if (parseIsoDateToUtcMs(rawStart) !== null && parseIsoDateToUtcMs(rawEnd) !== null) {
    const start = rawStart <= rawEnd ? rawStart : rawEnd;
    const end = rawStart <= rawEnd ? rawEnd : rawStart;
    return {
      fromDate: addDaysToIsoDate(start, -PERIOD_PADDING_DAYS),
      toDate: addDaysToIsoDate(end, PERIOD_PADDING_DAYS),
    };
  }

  const lineDates = statement.lines
    .map((line) => line.transaction_date.trim())
    .filter((date) => parseIsoDateToUtcMs(date) !== null)
    .sort();

  if (lineDates.length > 0) {
    return {
      fromDate: addDaysToIsoDate(lineDates[0], -LINES_FALLBACK_PADDING_DAYS),
      toDate: addDaysToIsoDate(lineDates[lineDates.length - 1], LINES_FALLBACK_PADDING_DAYS),
    };
  }

  const periodMatch = BILLING_PERIOD_PATTERN.exec(statement.billing_period.trim());
  if (periodMatch) {
    const year = Number(periodMatch[1]);
    const month = Number(periodMatch[2]);
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return {
      fromDate: addDaysToIsoDate(monthStart, -LINES_FALLBACK_PADDING_DAYS),
      toDate: addDaysToIsoDate(monthEnd, LINES_FALLBACK_PADDING_DAYS),
    };
  }

  const closing = statement.metadata.closing_date?.trim() ?? statement.uploaded_at.slice(0, 10);
  return {
    fromDate: addDaysToIsoDate(closing, -40),
    toDate: addDaysToIsoDate(closing, LINES_FALLBACK_PADDING_DAYS),
  };
}

function buildReasonDetails(
  amountDiff: number,
  dateDiffDays: number,
  merchantScore: number,
): { readonly reasonCode: MatchReasonCode; readonly reason: string } {
  if (amountDiff === 0 && dateDiffDays === 0) {
    return {
      reasonCode: 'exact_amount_and_date',
      reason: 'Exact amount and date match',
    };
  }

  if (amountDiff === 0 && merchantScore >= 0.4) {
    return {
      reasonCode: 'exact_amount_and_merchant',
      reason: `Exact amount and merchant match (${dateDiffDays}d gap)`,
    };
  }

  if (amountDiff === 0) {
    return {
      reasonCode: 'exact_amount_close_date',
      reason: `Exact amount within ${dateDiffDays} day(s)`,
    };
  }

  return {
    reasonCode: 'close_amount_and_date',
    reason: `Amount within 0.01 and ${dateDiffDays} day(s) gap`,
  };
}

/**
 * Computes deterministic 1-to-1 match suggestions between unmatched statement lines
 * (excluding fees/taxes) and unmatched credit card expenses.
 */
export function findStatementMatches(
  lines: readonly StatementLine[],
  expenses: readonly Expense[],
): MatchSuggestion[] {
  const alreadyLinkedExpenseIds = new Set<string>();
  for (const line of lines) {
    if (line.matched_expense_id) {
      alreadyLinkedExpenseIds.add(line.matched_expense_id);
    }
  }

  const candidateLines = lines.filter(
    (line) => line.matched_expense_id === null && line.metadata.is_fee_or_tax !== true,
  );
  const candidateExpenses = expenses.filter(
    (expense) =>
      expense.payment_method === 'credit_card' &&
      expense.status !== 'matched' &&
      !alreadyLinkedExpenseIds.has(expense.id),
  );

  const allCandidates: MatchSuggestion[] = [];

  for (const line of candidateLines) {
    const lineCurrency = getLineCurrency(line);

    for (const expense of candidateExpenses) {
      const expenseCurrency = (expense.currency || 'ARS').trim().toUpperCase();
      if (lineCurrency !== expenseCurrency) {
        continue;
      }

      const amountDiff = roundTwoDecimals(Math.abs(line.amount - expense.total_amount));
      if (amountDiff > MAX_AMOUNT_DIFF) {
        continue;
      }

      const dateDiffDays = calculateDateDiffDays(line.transaction_date, expense.purchase_date);
      if (dateDiffDays === null || dateDiffDays > MAX_DATE_DIFF_DAYS) {
        continue;
      }

      const merchantScore = computeMerchantSimilarity(line.merchant_raw, expense.merchant);
      const amountPoints = amountDiff === 0 ? 50 : 45;
      const datePoints = 30 - dateDiffDays * 5;
      const merchantPoints = Math.round(merchantScore * 20);
      const score = amountPoints + datePoints + merchantPoints;

      const confidence: MatchConfidenceLevel =
        (dateDiffDays <= 2 && merchantScore >= 0.4) ||
        (dateDiffDays === 0 && amountDiff === 0) ||
        (dateDiffDays <= 3 && merchantScore >= 0.75)
          ? 'high'
          : 'medium';

      const { reasonCode, reason } = buildReasonDetails(amountDiff, dateDiffDays, merchantScore);

      allCandidates.push({
        statementLineId: line.id,
        expenseId: expense.id,
        confidence,
        score,
        amountDiff,
        dateDiffDays,
        merchantScore,
        reasonCode,
        reason,
      });
    }
  }

  allCandidates.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.amountDiff !== b.amountDiff) {
      return a.amountDiff - b.amountDiff;
    }
    if (a.dateDiffDays !== b.dateDiffDays) {
      return a.dateDiffDays - b.dateDiffDays;
    }
    if (b.merchantScore !== a.merchantScore) {
      return b.merchantScore - a.merchantScore;
    }
    const lineOrder = a.statementLineId.localeCompare(b.statementLineId);
    return lineOrder !== 0 ? lineOrder : a.expenseId.localeCompare(b.expenseId);
  });

  const usedLineIds = new Set<string>();
  const usedExpenseIds = new Set<string>();
  const selectedMatches: MatchSuggestion[] = [];

  for (const candidate of allCandidates) {
    if (usedLineIds.has(candidate.statementLineId) || usedExpenseIds.has(candidate.expenseId)) {
      continue;
    }
    usedLineIds.add(candidate.statementLineId);
    usedExpenseIds.add(candidate.expenseId);
    selectedMatches.push(candidate);
  }

  return selectedMatches.sort((a, b) => {
    if (a.confidence !== b.confidence) {
      return a.confidence === 'high' ? -1 : 1;
    }
    return b.score - a.score;
  });
}
