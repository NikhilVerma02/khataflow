import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  compareLocalDates,
  compareYearMonths,
  daysInMonth,
  formatDisplayDate,
  formatDisplayMonth,
  getDaysRemainingInMonth,
  getTodayLocalDate,
  getYearMonth,
  isLeapYear,
  isValidLocalDate,
  isValidYearMonth,
  parseLocalDate,
} from './date';

describe('date helpers (local YYYY-MM-DD, no UTC)', () => {
  it('detects leap years accurately', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it('returns correct daysInMonth', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 11)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(() => daysInMonth(2026, 13)).toThrow(RangeError);
  });

  it('validates and parses local dates strictly', () => {
    expect(parseLocalDate('2026-12-14')).toEqual({ year: 2026, month: 12, day: 14 });
    expect(isValidLocalDate('2024-02-29')).toBe(true);
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('2026-04-31')).toBe(false);
    expect(isValidLocalDate('14-12-2026')).toBe(false);
    expect(isValidYearMonth('2026-12')).toBe(true);
    expect(isValidYearMonth('2026-13')).toBe(false);
  });

  it('adds months across year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-06', 14)).toBe('2027-08');
    expect(addMonths('2026-06', -18)).toBe('2024-12');
  });

  it('adds and subtracts days across month, leap-year, and year boundaries', () => {
    expect(addDays('2026-11-14', 1)).toBe('2026-11-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-01-01', 365)).toBe('2027-01-01');
  });

  it('compares and extracts year-month accurately', () => {
    expect(getYearMonth('2026-12-14')).toBe('2026-12');
    expect(compareLocalDates('2026-11-14', '2026-11-15')).toBe(-1);
    expect(compareLocalDates('2026-11-14', '2026-11-14')).toBe(0);
    expect(compareLocalDates('2026-12-01', '2026-11-30')).toBe(1);
    expect(compareYearMonths('2026-12', '2027-01')).toBe(-1);
  });

  it('formats display dates and months like the spec', () => {
    expect(formatDisplayDate('2026-12-14')).toBe('14 Dec 2026');
    expect(formatDisplayDate('2027-01-05')).toBe('5 Jan 2027');
    expect(formatDisplayMonth('2026-11')).toBe('November 2026');
    expect(formatDisplayMonth('2027-01')).toBe('January 2027');
  });

  it('reads local date fields directly from Date without UTC drift', () => {
    const fakeLocal = new Date(2026, 11, 26, 0, 15, 0); // 00:15 local on 26 Dec 2026
    expect(getTodayLocalDate(fakeLocal)).toBe('2026-12-26');
  });

  it('calculates days remaining in month including today', () => {
    expect(getDaysRemainingInMonth('2026-12-26')).toBe(6); // 26, 27, 28, 29, 30, 31
    expect(getDaysRemainingInMonth('2026-12-31')).toBe(1);
    expect(getDaysRemainingInMonth('2026-12-01')).toBe(31);
    expect(getDaysRemainingInMonth('2024-02-28')).toBe(2);
    expect(getDaysRemainingInMonth('2026-02-28')).toBe(1);
  });
});
