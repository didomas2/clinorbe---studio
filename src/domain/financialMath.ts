import {
  BasisPoints,
  FinancialAccount,
  FinancialMovement,
  MoneyCents,
} from '@/src/types/models';

export type SupportedCurrencyLocale = 'pt-BR' | 'en-US';

export interface ParseCurrencyOptions {
  allowNegative?: boolean;
  allowZero?: boolean;
  /** Explicit locale — defaults strictly to 'pt-BR' (never guesses ambiguous separators). */
  locale?: SupportedCurrencyLocale;
}

/** Conservative safe upper bound (R$ 90 trillion in cents, well inside Number.MAX_SAFE_INTEGER). */
export const MAX_SAFE_MONEY_CENTS = 9_000_000_000_000_000;

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function isSafeMoneyCents(value: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= MAX_SAFE_MONEY_CENTS
  );
}

/** Formats integer cents as pt-BR BRL currency string (e.g. 15000 -> "R$ 150,00"). */
export function formatCentsBRL(cents: MoneyCents): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  return brlFormatter.format(safe / 100);
}

/** Formats integer cents as plain pt-BR decimal input value (e.g. 15050 -> "150,50"). */
export function centsToInputValue(cents: MoneyCents): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  return (safe / 100).toFixed(2).replace('.', ',');
}

/**
 * Parses a currency string into integer cents using an explicit locale format without guessing.
 *
 * For 'pt-BR':
 * - Thousand separator: '.' (strict groups of 3 digits when present)
 * - Decimal separator: ',' (1 or 2 decimal digits when present)
 * - Optional leading 'R$' prefix and whitespace
 * - Examples:
 *   "1250" -> 125000
 *   "1.250" -> 125000
 *   "1.250,50" -> 125050
 *   "1250,50" -> 125050
 *   "R$ 1.250,50" -> 125050
 *   "0,01" -> 1
 *   "1.250.000,00" -> 125000000
 * - Rejects malformed inputs like "1.25", "10,123", "10,", "1..250", "abc", "".
 *
 * For 'en-US':
 * - Thousand separator: ',' (strict groups of 3 digits when present)
 * - Decimal separator: '.' (1 or 2 decimal digits when present)
 * - Optional leading '$' or 'USD' prefix
 */
export function parseCurrencyInputForLocale(
  raw: string,
  locale: SupportedCurrencyLocale,
  options?: Omit<ParseCurrencyOptions, 'locale'>
): MoneyCents | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;

  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1).trim();
  } else if (text.startsWith('+')) {
    // Reject implicit '+' to keep monetary inputs strict and unambiguous
    return null;
  }

  if (locale === 'pt-BR') {
    if (/^R\$/i.test(text)) {
      text = text.slice(2).trim();
    }
    if (text.startsWith('-')) {
      if (negative) return null;
      negative = true;
      text = text.slice(1).trim();
    }
  } else {
    if (/^(US\$|\$|USD)/i.test(text)) {
      text = text.replace(/^(US\$|\$|USD)/i, '').trim();
    }
    if (text.startsWith('-')) {
      if (negative) return null;
      negative = true;
      text = text.slice(1).trim();
    }
  }

  if (!text) return null;

  const thousandSep = locale === 'pt-BR' ? '.' : ',';
  const decimalSep = locale === 'pt-BR' ? ',' : '.';

  // Reject any characters other than digits and the two locale separators
  if (!/^[\d.,]+$/.test(text)) return null;

  const decimalParts = text.split(decimalSep);
  if (decimalParts.length > 2) return null;

  const rawIntPart = decimalParts[0];
  const rawFracPart = decimalParts.length === 2 ? decimalParts[1] : null;

  // Reject empty integer part (e.g., ",50") or empty/invalid decimal part (e.g., "10," or "10,123")
  if (!rawIntPart) return null;
  if (rawFracPart !== null) {
    if (!/^\d{1,2}$/.test(rawFracPart)) return null;
  }

  // Validate integer part: either plain digits OR strict 3-digit thousand grouping
  let digitsInt: string;
  if (rawIntPart.includes(thousandSep)) {
    const groupedRegex =
      thousandSep === '.' ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+$/;
    if (!groupedRegex.test(rawIntPart)) return null;
    digitsInt = rawIntPart.replaceAll(thousandSep, '');
  } else {
    if (!/^\d+$/.test(rawIntPart)) return null;
    digitsInt = rawIntPart;
  }

  // Exact string-to-BigInt integer conversion to prevent any IEEE-754 floating-point drift
  const fracPadded = rawFracPart === null ? '00' : rawFracPart.padEnd(2, '0');
  let centsBig: bigint;
  try {
    centsBig = BigInt(digitsInt) * 100n + BigInt(fracPadded);
    if (negative && centsBig > 0n) {
      centsBig = -centsBig;
    }
  } catch {
    return null;
  }

  const maxBig = BigInt(MAX_SAFE_MONEY_CENTS);
  if (centsBig > maxBig || centsBig < -maxBig) {
    return null;
  }

  const cents = Number(centsBig);
  if (!Number.isSafeInteger(cents)) return null;

  if (!options?.allowNegative && (negative && cents < 0)) return null;
  if (!options?.allowNegative && negative && cents === 0) return null;
  if (options?.allowZero === false && cents === 0) return null;

  return cents;
}

/**
 * Parses a pt-BR currency string (or explicitly configured locale) into integer cents.
 * Never guesses ambiguous international formats.
 */
export function parseCurrencyInputToCents(
  raw: string,
  options?: ParseCurrencyOptions
): MoneyCents | null {
  const locale = options?.locale ?? 'pt-BR';
  return parseCurrencyInputForLocale(raw, locale, options);
}

/**
 * Parses an optional currency field:
 * - empty/whitespace string -> 0
 * - non-empty valid pt-BR string -> integer cents
 * - non-empty malformed string -> null (caller must reject instead of silently coercing to 0)
 */
export function parseOptionalCurrencyInputToCents(
  raw: string,
  options?: ParseCurrencyOptions
): MoneyCents | null {
  if (typeof raw !== 'string') return null;
  if (raw.trim() === '') return 0;
  return parseCurrencyInputToCents(raw, { allowZero: true, ...options });
}

/** Formats basis points as pt-BR percentage string (e.g. 250 -> "2,50%"). */
export function formatBasisPointsPct(bp: BasisPoints): string {
  const safe = Number.isFinite(bp) ? Math.round(bp) : 0;
  return `${(safe / 100).toFixed(2).replace('.', ',')}%`;
}

export const formatBasisPointsPercent = formatBasisPointsPct;

/** Parses pt-BR percentage input (e.g. "2,5" or "2,50") to basis points (250). */
export function parsePctInputToBasisPoints(raw: string): BasisPoints | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/%$/, '').trim();
  if (!trimmed) return null;
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(trimmed)) return null;
  const normalized = trimmed.replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  const bp = Math.round(num * 100);
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 10000) return null;
  return bp;
}

/** Deterministic percentage calculation from integer cents and integer basis points. */
export function calculateBasisPointsCents(baseCents: MoneyCents, bp: BasisPoints): MoneyCents {
  if (!Number.isFinite(baseCents) || !Number.isFinite(bp)) return 0;
  const safeBase = Math.round(baseCents);
  const safeBp = Math.round(bp);
  if (!Number.isSafeInteger(safeBase) || !Number.isSafeInteger(safeBp)) {
    throw new RangeError('Valores fora do limite seguro de inteiros para cálculo de percentual.');
  }
  // Use BigInt half-up rounding to avoid overflow for large bases * basis points
  const baseBig = BigInt(safeBase);
  const bpBig = BigInt(safeBp);
  const product = baseBig * bpBig;
  const sign = product < 0n ? -1n : 1n;
  const absProd = product < 0n ? -product : product;
  const rounded = ((absProd + 5000n) / 10000n) * sign;
  const result = Number(rounded);
  if (!isSafeMoneyCents(result)) {
    throw new RangeError('Resultado de cálculo percentual excede o limite seguro de centavos.');
  }
  return result;
}

/**
 * Splits totalCents across `count` installments deterministically in integer cents,
 * guaranteeing that the sum of returned cents equals `totalCents` exactly.
 * Remainder cents (+1 or -1) are distributed one by one starting from installment 0.
 */
export function allocateInstallmentsCents(totalCents: MoneyCents, count: number): MoneyCents[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const safeTotal = Math.round(totalCents);
  if (!isSafeMoneyCents(safeTotal)) return [];
  const base = Math.trunc(safeTotal / count);
  const remainder = safeTotal - base * count;
  const step = remainder >= 0 ? 1 : -1;
  const absRem = Math.abs(remainder);

  const result: MoneyCents[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(i < absRem ? base + step : base);
  }
  return result;
}

/**
 * Applies discount and addition to gross amount in integer cents.
 * Validates safe integer arithmetic bounds.
 */
export function computeNetAmountCents(
  grossCents: MoneyCents,
  discountCents: MoneyCents,
  additionCents: MoneyCents
): MoneyCents {
  const g = Math.round(grossCents);
  const d = Math.round(discountCents);
  const a = Math.round(additionCents);
  const net = g - d + a;
  if (!isSafeMoneyCents(net)) {
    throw new RangeError('Resultado líquido excede o limite seguro de centavos.');
  }
  return net;
}

/**
 * Derives the balance of a financial account up to `upToDateIso` (inclusive),
 * strictly honoring `account.initialBalanceDate`:
 * - `initialBalanceCents` represents the opening balance at the start of `initialBalanceDate`.
 * - If `upToDateIso` is strictly before `account.initialBalanceDate`, returns 0 (opening balance not yet in effect).
 * - Movements with `occurredAt < account.initialBalanceDate` are excluded so prior activity already incorporated
 *   into `initialBalanceCents` is never double-counted.
 * - Movements with `occurredAt >= account.initialBalanceDate` (and `<= upToDateIso` if provided) are applied.
 */
export function deriveFinancialAccountBalanceCents(
  account: FinancialAccount,
  movements: FinancialMovement[],
  upToDateIso?: string
): MoneyCents {
  const refDate = account.initialBalanceDate;
  if (refDate && upToDateIso && upToDateIso < refDate) {
    return 0;
  }

  let balance = Math.round(account.initialBalanceCents);
  for (const mov of movements) {
    if (mov.accountId !== account.id) continue;
    if (refDate && mov.occurredAt < refDate) continue;
    if (upToDateIso && mov.occurredAt > upToDateIso) continue;
    const amt = Math.round(mov.amountCents);
    balance += mov.direction === 'in' ? amt : -amt;
  }
  return balance;
}

/**
 * Derives the opening balance of a financial account at the START of `startDateIso`
 * (i.e. before any movements occurring on `startDateIso` itself).
 */
export function deriveFinancialAccountOpeningBalanceAtStartCents(
  account: FinancialAccount,
  movements: FinancialMovement[],
  startDateIso: string
): MoneyCents {
  const refDate = account.initialBalanceDate;
  if (refDate && startDateIso < refDate) {
    return 0;
  }

  let balance = Math.round(account.initialBalanceCents);
  for (const mov of movements) {
    if (mov.accountId !== account.id) continue;
    if (refDate && mov.occurredAt < refDate) continue;
    if (mov.occurredAt >= startDateIso) continue;
    const amt = Math.round(mov.amountCents);
    balance += mov.direction === 'in' ? amt : -amt;
  }
  return balance;
}
