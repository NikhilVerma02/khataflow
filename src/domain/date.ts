import type { LocalDate, YearMonth } from './types';

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export interface YearMonthParts {
  year: number;
  month: number; // 1-12
}

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid month: ${month}. Expected 1-12.`);
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseLocalDate(value: LocalDate): DateParts {
  const match = LOCAL_DATE_RE.exec(value);
  if (!match) {
    throw new RangeError(`Invalid local date format: "${value}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid month in date: "${value}".`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new RangeError(`Invalid day in date: "${value}". Max day for ${pad4(year)}-${pad2(month)} is ${maxDay}.`);
  }
  return { year, month, day };
}

export function isValidLocalDate(value: string): value is LocalDate {
  try {
    parseLocalDate(value);
    return true;
  } catch {
    return false;
  }
}

export function formatLocalDateISO(parts: DateParts): LocalDate {
  const maxDay = daysInMonth(parts.year, parts.month);
  if (parts.day < 1 || parts.day > maxDay) {
    throw new RangeError(
      `Invalid day ${parts.day} for ${pad4(parts.year)}-${pad2(parts.month)} (max ${maxDay}).`,
    );
  }
  return `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function parseYearMonth(value: YearMonth): YearMonthParts {
  const match = YEAR_MONTH_RE.exec(value);
  if (!match) {
    throw new RangeError(`Invalid year-month format: "${value}". Expected YYYY-MM.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid month in year-month: "${value}".`);
  }
  return { year, month };
}

export function isValidYearMonth(value: string): value is YearMonth {
  try {
    parseYearMonth(value);
    return true;
  } catch {
    return false;
  }
}

export function formatYearMonthISO(parts: YearMonthParts): YearMonth {
  if (!Number.isInteger(parts.month) || parts.month < 1 || parts.month > 12) {
    throw new RangeError(`Invalid month: ${parts.month}.`);
  }
  return `${pad4(parts.year)}-${pad2(parts.month)}`;
}

export function getYearMonth(date: LocalDate): YearMonth {
  const { year, month } = parseLocalDate(date);
  return formatYearMonthISO({ year, month });
}

export function addMonths(yearMonth: YearMonth, delta: number): YearMonth {
  if (!Number.isInteger(delta)) {
    throw new RangeError(`Month delta must be an integer, got ${delta}.`);
  }
  const { year, month } = parseYearMonth(yearMonth);
  const totalMonths = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return formatYearMonthISO({ year: nextYear, month: nextMonth });
}

export function addDays(date: LocalDate, delta: number): LocalDate {
  if (!Number.isInteger(delta)) {
    throw new RangeError(`Day delta must be an integer, got ${delta}.`);
  }
  let { year, month, day } = parseLocalDate(date);
  day += delta;

  while (day > daysInMonth(year, month)) {
    day -= daysInMonth(year, month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  while (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day += daysInMonth(year, month);
  }

  return formatLocalDateISO({ year, month, day });
}

export function compareLocalDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  parseLocalDate(a);
  parseLocalDate(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compareYearMonths(a: YearMonth, b: YearMonth): -1 | 0 | 1 {
  parseYearMonth(a);
  parseYearMonth(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Formats YYYY-MM-DD as e.g. "14 Dec 2026". */
export function formatDisplayDate(date: LocalDate): string {
  const { year, month, day } = parseLocalDate(date);
  const monthLabel = SHORT_MONTHS[month - 1];
  return `${day} ${monthLabel} ${year}`;
}

/** Formats YYYY-MM as e.g. "December 2026". */
export function formatDisplayMonth(yearMonth: YearMonth): string {
  const { year, month } = parseYearMonth(yearMonth);
  const monthLabel = FULL_MONTHS[month - 1];
  return `${monthLabel} ${year}`;
}

/** Returns local YYYY-MM-DD from a Date instance without using UTC conversion. */
export function getTodayLocalDate(now: Date = new Date()): LocalDate {
  return formatLocalDateISO({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

/** Number of days remaining in `today`'s month, including `today` itself. */
export function getDaysRemainingInMonth(today: LocalDate): number {
  const { year, month, day } = parseLocalDate(today);
  return daysInMonth(year, month) - day + 1;
}
