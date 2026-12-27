import {
  addDays,
  addMonths,
  compareLocalDates,
  daysInMonth,
  formatLocalDateISO,
  getYearMonth,
  parseLocalDate,
  parseYearMonth,
} from './date';
import { computeSplit } from './split';
import type { LocalDate, Paise, RecurringExpense, RecurringFrequency } from './types';

function clampDayInYearMonth(yearMonth: string, dayOfMonth: number): LocalDate {
  const { year, month } = parseYearMonth(yearMonth);
  const clampedDay = Math.min(dayOfMonth, daysInMonth(year, month));
  return formatLocalDateISO({ year, month, day: clampedDay });
}

/**
 * Advances a recurring rule's due date by one interval, clamping dayOfMonth
 * for shorter months (e.g. day 31 -> Feb 28 / Feb 29, then Mar 31 again).
 */
export function advanceDueDate(
  currentDueDate: LocalDate,
  frequency: RecurringFrequency,
  dayOfMonth: number,
): LocalDate {
  parseLocalDate(currentDueDate);
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    throw new RangeError(`dayOfMonth must be between 1 and 31, got ${dayOfMonth}.`);
  }

  switch (frequency) {
    case 'weekly':
      return addDays(currentDueDate, 7);
    case 'monthly': {
      const nextMonth = addMonths(getYearMonth(currentDueDate), 1);
      return clampDayInYearMonth(nextMonth, dayOfMonth);
    }
    case 'yearly': {
      const nextYearSameMonth = addMonths(getYearMonth(currentDueDate), 12);
      return clampDayInYearMonth(nextYearSameMonth, dayOfMonth);
    }
  }
}

/**
 * Returns active, non-deleted recurring rules that are due on or before `today`,
 * sorted with the earliest due date first.
 */
export function getDueRecurringExpenses(
  rules: readonly RecurringExpense[],
  today: LocalDate,
): RecurringExpense[] {
  parseLocalDate(today);
  return rules
    .filter(
      (r) =>
        r.active &&
        !r.deletedAt &&
        compareLocalDates(r.nextDueDate, today) <= 0,
    )
    .sort((a, b) => {
      const cmp = compareLocalDates(a.nextDueDate, b.nextDueDate);
      if (cmp !== 0) return cmp;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Computes my estimated monthly commitment across all active recurring rules in integer paise.
 * Accounts for flatmate splits (only counts my actual expense share).
 */
export function computeMonthlyRecurringEquivalent(
  rules: readonly RecurringExpense[],
): Paise {
  let total = 0;
  for (const r of rules) {
    if (!r.active || r.deletedAt) continue;
    const myShare = computeSplit({
      amountPaise: r.amountPaise,
      paidBy: r.paidBy,
      splitMode: r.splitMode,
      sharedPaise: r.sharedPaise,
    }).myExpensePaise;

    switch (r.frequency) {
      case 'monthly':
        total += myShare;
        break;
      case 'weekly':
        total += Math.floor((myShare * 52) / 12);
        break;
      case 'yearly':
        total += Math.floor(myShare / 12);
        break;
    }
  }
  return total;
}
