import {
  addDays,
  addMonths,
  compareLocalDates,
  daysInMonth,
  formatLocalDateISO,
  parseLocalDate,
  parseYearMonth,
} from './date';
import type { LocalDate, YearMonth } from './types';

export interface CycleRange {
  statementMonth: YearMonth;
  startDate: LocalDate;
  endDate: LocalDate;
}

export function assertValidDayOfMonth(day: number, label = 'statementDay'): number {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError(`${label} must be an integer between 1 and 31, got ${day}.`);
  }
  return day;
}

function getClampedDateInMonth(dayOfMonth: number, yearMonth: YearMonth): LocalDate {
  const { year, month } = parseYearMonth(yearMonth);
  const clampedDay = Math.min(dayOfMonth, daysInMonth(year, month));
  return formatLocalDateISO({ year, month, day: clampedDay });
}

/**
 * statementDate(M) = day D of M, or the last day of M if M is shorter.
 */
export function getStatementDate(statementDay: number, yearMonth: YearMonth): LocalDate {
  assertValidDayOfMonth(statementDay, 'statementDay');
  return getClampedDateInMonth(statementDay, yearMonth);
}

/**
 * Cycle starts the day after statementDate(M-1) and ends on statementDate(M), both inclusive.
 */
export function getCycleRange(statementDay: number, yearMonth: YearMonth): CycleRange {
  assertValidDayOfMonth(statementDay, 'statementDay');
  const prevMonth = addMonths(yearMonth, -1);
  const prevStatementDate = getStatementDate(statementDay, prevMonth);
  const startDate = addDays(prevStatementDate, 1);
  const endDate = getStatementDate(statementDay, yearMonth);

  return {
    statementMonth: yearMonth,
    startDate,
    endDate,
  };
}

/**
 * Determines which statement month (YYYY-MM) a transaction date belongs to.
 * If `statementOverride` is provided, it wins (used when a bank posts late).
 */
export function getStatementMonthForDate(
  txDate: LocalDate,
  statementDay: number,
  statementOverride?: YearMonth,
): YearMonth {
  assertValidDayOfMonth(statementDay, 'statementDay');
  const { year, month, day } = parseLocalDate(txDate);

  if (statementOverride !== undefined) {
    parseYearMonth(statementOverride);
    return statementOverride;
  }

  const currentMonth: YearMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const clampedStatementDay = Math.min(statementDay, daysInMonth(year, month));

  return day <= clampedStatementDay ? currentMonth : addMonths(currentMonth, 1);
}

/**
 * First due day strictly after statementDate(yearMonth).
 * Clamps `dueDay` to the last day of shorter months (e.g. Feb).
 * If `overrideDueDate` is provided for that single statement, returns it directly.
 */
export function getDueDate(
  statementDay: number,
  dueDay: number,
  yearMonth: YearMonth,
  overrideDueDate?: LocalDate,
): LocalDate {
  assertValidDayOfMonth(statementDay, 'statementDay');
  assertValidDayOfMonth(dueDay, 'dueDay');

  if (overrideDueDate !== undefined) {
    parseLocalDate(overrideDueDate);
    return overrideDueDate;
  }

  const statementDate = getStatementDate(statementDay, yearMonth);
  const sameMonthDue = getClampedDateInMonth(dueDay, yearMonth);

  if (compareLocalDates(sameMonthDue, statementDate) > 0) {
    return sameMonthDue;
  }

  const nextMonth = addMonths(yearMonth, 1);
  return getClampedDateInMonth(dueDay, nextMonth);
}
