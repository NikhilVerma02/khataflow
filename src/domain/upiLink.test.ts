import { describe, expect, it } from 'vitest';
import {
  buildUpiAppLinks,
  buildUpiPaymentLink,
  extractUpiFromQrPayload,
  isValidUpiId,
  paiseToUpiAmount,
} from './upiLink';

describe('UPI link & QR parsing helpers', () => {
  it('validates common Indian UPI IDs and rejects invalid values', () => {
    expect(isValidUpiId('nikhil@ybl')).toBe(true);
    expect(isValidUpiId('  9876543210@okaxis  ')).toBe(true);
    expect(isValidUpiId('ashu.verma-1@oksbi')).toBe(true);
    expect(isValidUpiId('')).toBe(false);
    expect(isValidUpiId('not-an-upi')).toBe(false);
    expect(isValidUpiId('a@b')).toBe(false);
    expect(isValidUpiId('bad id@ybl')).toBe(false);
  });

  it('formats exact integer paise for UPI amount query parameter', () => {
    expect(paiseToUpiAmount(45000)).toBe('450.00');
    expect(paiseToUpiAmount(45050)).toBe('450.50');
    expect(paiseToUpiAmount(5)).toBe('0.05');
    expect(() => paiseToUpiAmount(0)).toThrow();
    expect(() => paiseToUpiAmount(-100)).toThrow();
  });

  it('extracts pa and pn from scanned PhonePe/GPay/Paytm QR payloads', () => {
    expect(
      extractUpiFromQrPayload('upi://pay?pa=Nikhil.V@YBL&pn=Nikhil%20Verma&mc=0000&mode=02'),
    ).toEqual({
      upiId: 'nikhil.v@ybl',
      payeeName: 'Nikhil Verma',
    });
    expect(extractUpiFromQrPayload('upi://pay?pa=karan@okhdfcbank')).toEqual({
      upiId: 'karan@okhdfcbank',
      payeeName: undefined,
    });
    expect(extractUpiFromQrPayload('https://example.com/not-upi')).toBeNull();
    expect(extractUpiFromQrPayload('upi://pay?pa=invalid')).toBeNull();
  });

  it('builds exact upi://pay deep links from integer paise', () => {
    const uri = buildUpiPaymentLink({
      upiId: 'Nikhil@YBL',
      payeeName: 'Nikhil Verma',
      amountPaise: 45050,
      note: 'Flat 302 settlement',
    });
    expect(uri.startsWith('upi://pay?')).toBe(true);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get('pa')).toBe('nikhil@ybl');
    expect(parsed.searchParams.get('pn')).toBe('Nikhil Verma');
    expect(parsed.searchParams.get('am')).toBe('450.50');
    expect(parsed.searchParams.get('cu')).toBe('INR');
    expect(parsed.searchParams.get('tn')).toBe('Flat 302 settlement');

    expect(() =>
      buildUpiPaymentLink({ upiId: 'bad', payeeName: 'Test', amountPaise: 100 }),
    ).toThrow();
  });

  it('builds per-app UPI deep links for Android and iOS', () => {
    const androidLinks = buildUpiAppLinks(
      { upiId: 'nikhil@ybl', payeeName: 'Nikhil', amountPaise: 5000 },
      'android',
    );
    expect(androidLinks.map((l) => l.id)).toEqual(['any', 'gpay', 'phonepe', 'paytm', 'bhim']);
    expect(androidLinks[1]!.href).toContain('package=com.google.android.apps.nbu.paisa.user');
    expect(androidLinks[2]!.href).toContain('package=com.phonepe.app');
    expect(androidLinks[3]!.href).toContain('am=50.00');

    const iosLinks = buildUpiAppLinks(
      { upiId: 'nikhil@ybl', payeeName: 'Nikhil', amountPaise: 5000 },
      'ios',
    );
    expect(iosLinks[1]!.href.startsWith('tez://upi/pay?')).toBe(true);
    expect(iosLinks[2]!.href.startsWith('phonepe://pay?')).toBe(true);
    expect(iosLinks[3]!.href.startsWith('paytmmp://pay?')).toBe(true);
    expect(iosLinks[4]!.href.startsWith('bhim://upi/pay?')).toBe(true);
  });
});
