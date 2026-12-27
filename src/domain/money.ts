import type { Paise } from './types';

export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function assertSafeIntegerPaise(value: Paise, label = 'amountPaise'): Paise {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in paise, got ${String(value)}.`);
  }
  return normalizeZero(value);
}

/**
 * Safely parses a rupee string (e.g. "420", "1,234.5", "₹1,000.50") into integer paise.
 * Never uses floating point math. Rejects negative values, >2 decimal digits, and invalid text.
 */
export function parseRupeesToPaise(raw: string): Paise {
  const cleaned = raw.trim().replace(/₹/g, '').replace(/,/g, '').replace(/\s+/g, '');
  if (!cleaned) {
    throw new RangeError('Amount cannot be empty.');
  }

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new RangeError(`Invalid rupee amount: "${raw}". Use a non-negative number with up to 2 decimals.`);
  }

  const rupeesPart = match[1] ?? '0';
  const paiseRaw = match[2] ?? '';
  const paisePart = paiseRaw.padEnd(2, '0');

  const bigPaise = BigInt(rupeesPart) * 100n + BigInt(paisePart);
  if (bigPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`Amount is too large: "${raw}".`);
  }

  return Number(bigPaise);
}

function formatIndianInteger(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

export interface FormatPaiseOptions {
  /** Always show ".00" even for whole rupees (default: false). */
  alwaysShowDecimals?: boolean;
  /** Prefix positive non-zero values with "+" (default: false). */
  showPlusSign?: boolean;
  /** Include the "₹" currency symbol (default: true). */
  includeSymbol?: boolean;
}

/**
 * Formats integer paise in Indian number format (e.g. ₹1,23,456 or ₹1,000.50).
 * Omits ".00" for whole rupees by default. Uses pure integer math (no floats).
 */
export function formatPaise(paise: Paise, options: FormatPaiseOptions = {}): string {
  const safe = assertSafeIntegerPaise(paise, 'paise');
  const {
    alwaysShowDecimals = false,
    showPlusSign = false,
    includeSymbol = true,
  } = options;

  const isNegative = safe < 0;
  const absBig = BigInt(safe < 0 ? -safe : safe);
  const rupees = absBig / 100n;
  const remPaise = Number(absBig % 100n);

  const groupedRupees = formatIndianInteger(rupees.toString());
  const decimals =
    alwaysShowDecimals || remPaise !== 0 ? `.${String(remPaise).padStart(2, '0')}` : '';

  const sign = isNegative ? '-' : showPlusSign && safe > 0 ? '+' : '';
  const symbol = includeSymbol ? '₹' : '';

  return `${sign}${symbol}${groupedRupees}${decimals}`;
}
