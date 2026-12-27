import { describe, expect, it } from 'vitest';
import { formatPaise, parseRupeesToPaise } from './money';

describe('money helpers (integer paise & Indian formatting)', () => {
  it('parses rupee strings safely to integer paise without floats', () => {
    expect(parseRupeesToPaise('0')).toBe(0);
    expect(parseRupeesToPaise('420')).toBe(42000);
    expect(parseRupeesToPaise('1,000')).toBe(100000);
    expect(parseRupeesToPaise('₹1,23,456.5')).toBe(12345650);
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('0.01')).toBe(1);
    expect(parseRupeesToPaise(' 250.50 ')).toBe(25050);
  });

  it('rejects invalid rupee inputs', () => {
    expect(() => parseRupeesToPaise('')).toThrow(RangeError);
    expect(() => parseRupeesToPaise('-10')).toThrow(RangeError);
    expect(() => parseRupeesToPaise('10.123')).toThrow(RangeError);
    expect(() => parseRupeesToPaise('abc')).toThrow(RangeError);
    expect(() => parseRupeesToPaise('1e5')).toThrow(RangeError);
    expect(() => parseRupeesToPaise('99999999999999999')).toThrow(RangeError);
  });

  it('formats paise in Indian grouping, omitting .00 for whole rupees', () => {
    expect(formatPaise(0)).toBe('₹0');
    expect(formatPaise(50)).toBe('₹0.50');
    expect(formatPaise(101)).toBe('₹1.01');
    expect(formatPaise(100000)).toBe('₹1,000');
    expect(formatPaise(100050)).toBe('₹1,000.50');
    expect(formatPaise(12345600)).toBe('₹1,23,456');
    expect(formatPaise(1234567890)).toBe('₹1,23,45,678.90');
    expect(formatPaise(-30000)).toBe('-₹300');
    expect(formatPaise(30000, { showPlusSign: true })).toBe('+₹300');
    expect(formatPaise(100000, { alwaysShowDecimals: true })).toBe('₹1,000.00');
    expect(formatPaise(100000, { includeSymbol: false })).toBe('1,000');
  });

  it('rejects non-integer paise', () => {
    expect(() => formatPaise(10.5)).toThrow(RangeError);
    expect(() => formatPaise(Number.NaN)).toThrow(RangeError);
  });
});
