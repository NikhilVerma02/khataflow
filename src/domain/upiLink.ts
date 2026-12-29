import type { Paise } from './types';

/** Strict validation for Indian UPI virtual payment addresses (e.g. nikhil@ybl, 9876543210@okaxis). */
const UPI_ID_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export function normalizeUpiId(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

export function isValidUpiId(raw: string | null | undefined): boolean {
  const cleaned = normalizeUpiId(raw);
  if (!cleaned || cleaned.length > 120) return false;
  return UPI_ID_RE.test(cleaned);
}

/** Formats integer paise to exact UPI rupee string (e.g. 45000 -> "450.00", 45050 -> "450.50"). */
export function paiseToUpiAmount(paise: Paise): string {
  if (!Number.isInteger(paise) || paise <= 0) {
    throw new Error('UPI amount must be a positive integer in paise.');
  }
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  return `${rupees}.${String(rem).padStart(2, '0')}`;
}

export interface ParsedUpiQr {
  upiId: string;
  payeeName?: string;
}

/**
 * Extracts public receiving UPI ID (`pa`) and optional display name (`pn`)
 * from a scanned PhonePe / GPay / Paytm / BHIM QR payload.
 * Returns null if payload is not a valid `upi://pay` link.
 */
export function extractUpiFromQrPayload(raw: string): ParsedUpiQr | null {
  const text = raw.trim();
  if (!text.toLowerCase().startsWith('upi://pay')) return null;
  try {
    const parsed = new URL(text);
    const pa = normalizeUpiId(parsed.searchParams.get('pa'));
    if (!isValidUpiId(pa)) return null;
    const pn = parsed.searchParams.get('pn')?.trim();
    return {
      upiId: pa,
      payeeName: pn ? pn.slice(0, 60) : undefined,
    };
  } catch {
    return null;
  }
}

export interface UpiPayLinkInput {
  upiId: string;
  payeeName: string;
  amountPaise?: Paise;
  note?: string;
}

/**
 * Builds a standard `upi://pay` deep link that opens GPay, PhonePe, Paytm, or BHIM
 * pre-filled with the payee's UPI ID, name, and exact amount in INR.
 */
export function buildUpiPaymentLink(input: UpiPayLinkInput): string {
  const pa = normalizeUpiId(input.upiId);
  if (!isValidUpiId(pa)) {
    throw new Error('Enter a valid UPI ID (for example: name@ybl).');
  }
  const params = new URLSearchParams();
  params.set('pa', pa);
  const pn = input.payeeName.trim().slice(0, 50) || 'Member';
  params.set('pn', pn);
  if (input.amountPaise !== undefined && input.amountPaise > 0) {
    params.set('am', paiseToUpiAmount(input.amountPaise));
  }
  params.set('cu', 'INR');
  const note = (input.note ?? 'KhataFlow settlement').trim().slice(0, 50);
  if (note) params.set('tn', note);
  return `upi://pay?${params.toString()}`;
}

export type UpiAppId = 'any' | 'gpay' | 'phonepe' | 'paytm' | 'bhim';

export interface UpiAppLinkOption {
  id: UpiAppId;
  label: string;
  href: string;
}

/**
 * Generates per-app UPI payment deep links for Android (`intent://` package targets)
 * and iOS (`tez://`, `phonepe://`, `paytmmp://`, `bhim://`), plus the universal `upi://pay` link.
 */
export function buildUpiAppLinks(
  input: UpiPayLinkInput,
  platform: 'android' | 'ios' | 'other' = 'other',
): UpiAppLinkOption[] {
  const universal = buildUpiPaymentLink(input);
  const query = universal.slice('upi://pay?'.length);

  if (platform === 'ios') {
    return [
      { id: 'any', label: 'Any UPI', href: universal },
      { id: 'gpay', label: 'GPay', href: `tez://upi/pay?${query}` },
      { id: 'phonepe', label: 'PhonePe', href: `phonepe://pay?${query}` },
      { id: 'paytm', label: 'Paytm', href: `paytmmp://pay?${query}` },
      { id: 'bhim', label: 'BHIM', href: `bhim://upi/pay?${query}` },
    ];
  }

  if (platform === 'android') {
    const intentFor = (pkg: string) =>
      `intent://pay?${query}#Intent;scheme=upi;package=${pkg};end`;
    return [
      { id: 'any', label: 'Any UPI', href: universal },
      { id: 'gpay', label: 'GPay', href: intentFor('com.google.android.apps.nbu.paisa.user') },
      { id: 'phonepe', label: 'PhonePe', href: intentFor('com.phonepe.app') },
      { id: 'paytm', label: 'Paytm', href: intentFor('net.one97.paytm') },
      { id: 'bhim', label: 'BHIM', href: intentFor('in.org.npci.upiapp') },
    ];
  }

  return [
    { id: 'any', label: 'Any UPI', href: universal },
    { id: 'gpay', label: 'GPay', href: `tez://upi/pay?${query}` },
    { id: 'phonepe', label: 'PhonePe', href: `phonepe://pay?${query}` },
    { id: 'paytm', label: 'Paytm', href: `paytmmp://pay?${query}` },
    { id: 'bhim', label: 'BHIM', href: `bhim://upi/pay?${query}` },
  ];
}
