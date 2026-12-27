import { describe, expect, it } from 'vitest';
import { getCycleRange, getDueDate, getStatementDate, getStatementMonthForDate } from './cycle';

describe('card statement cycle rules (AGENTS.md section 3.2)', () => {
  it('matches all 4 required rows for statement day D = 14', () => {
    expect(getStatementMonthForDate('2026-11-14', 14)).toBe('2026-11');
    expect(getStatementMonthForDate('2026-11-15', 14)).toBe('2026-12');
    expect(getStatementMonthForDate('2026-12-14', 14)).toBe('2026-12');
    expect(getStatementMonthForDate('2026-12-15', 14)).toBe('2027-01');
  });

  it('computes inclusive cycle date ranges for D = 14', () => {
    expect(getCycleRange(14, '2026-11')).toEqual({
      statementMonth: '2026-11',
      startDate: '2026-10-15',
      endDate: '2026-11-14',
    });
    expect(getCycleRange(14, '2026-12')).toEqual({
      statementMonth: '2026-12',
      startDate: '2026-11-15',
      endDate: '2026-12-14',
    });
    expect(getCycleRange(14, '2027-01')).toEqual({
      statementMonth: '2027-01',
      startDate: '2026-12-15',
      endDate: '2027-01-14',
    });
  });

  it('handles statement day 31 in February (non-leap and leap) and across the new year', () => {
    // Non-leap year 2026
    expect(getStatementDate(31, '2026-01')).toBe('2026-01-31');
    expect(getStatementDate(31, '2026-02')).toBe('2026-02-28');
    expect(getStatementDate(31, '2026-03')).toBe('2026-03-31');
    expect(getStatementDate(31, '2026-04')).toBe('2026-04-30');

    expect(getCycleRange(31, '2026-02')).toEqual({
      statementMonth: '2026-02',
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });
    expect(getCycleRange(31, '2026-03')).toEqual({
      statementMonth: '2026-03',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
    });
    expect(getStatementMonthForDate('2026-02-28', 31)).toBe('2026-02');
    expect(getStatementMonthForDate('2026-03-01', 31)).toBe('2026-03');
    expect(getStatementMonthForDate('2026-12-31', 31)).toBe('2026-12');
    expect(getStatementMonthForDate('2027-01-01', 31)).toBe('2027-01');

    // Leap year 2024
    expect(getStatementDate(31, '2024-02')).toBe('2024-02-29');
    expect(getCycleRange(31, '2024-02')).toEqual({
      statementMonth: '2024-02',
      startDate: '2024-02-01',
      endDate: '2024-02-29',
    });
    expect(getStatementMonthForDate('2024-02-29', 31)).toBe('2024-02');
    expect(getStatementMonthForDate('2024-03-01', 31)).toBe('2024-03');
  });

  it('respects statementOverride when a bank posts a transaction late', () => {
    expect(getStatementMonthForDate('2026-11-14', 14, '2026-12')).toBe('2026-12');
    expect(() => getStatementMonthForDate('2026-11-14', 14, '2026-13')).toThrow(RangeError);
  });

  it('computes due date as the first due day strictly after statement date, with clamping', () => {
    // dueDay < statementDay -> next month
    expect(getDueDate(14, 2, '2026-11')).toBe('2026-12-02');
    expect(getDueDate(14, 2, '2026-12')).toBe('2027-01-02');
    // dueDay === statementDay -> strictly after -> next month
    expect(getDueDate(14, 14, '2026-11')).toBe('2026-12-14');
    // dueDay > statementDay -> same month
    expect(getDueDate(14, 28, '2026-11')).toBe('2026-11-28');
    // Clamping dueDay 31 in Feb
    expect(getDueDate(31, 31, '2026-01')).toBe('2026-02-28');
    expect(getDueDate(31, 31, '2024-01')).toBe('2024-02-29');
    // Single-statement override
    expect(getDueDate(14, 2, '2026-12', '2027-01-05')).toBe('2027-01-05');
  });

  it('rejects out-of-range statementDay or dueDay', () => {
    expect(() => getStatementDate(0, '2026-12')).toThrow(RangeError);
    expect(() => getStatementDate(32, '2026-12')).toThrow(RangeError);
    expect(() => getDueDate(14, 0, '2026-12')).toThrow(RangeError);
    expect(() => getCycleRange(15.5, '2026-12')).toThrow(RangeError);
  });
});
