import { daysInMonth, parseLocalDate } from './date';
import { formatPaise } from './money';
import type { BudgetStatus, CardStatementSummary } from './totals';
import type { LocalDate } from './types';

export interface BudgetAlert {
  level: 'warning' | 'exceeded';
  percentUsed: number;
  title: string;
  message: string;
}

export interface CardDueReminder {
  sourceId: string;
  cardName: string;
  statementMonth: string;
  dueDate: LocalDate;
  daysUntilDue: number;
  totalToPayBankPaise: number;
  urgency: 'overdue' | 'today' | 'upcoming';
}

function toDayNumber(date: LocalDate): number {
  const { year, month, day } = parseLocalDate(date);
  let total = 0;
  if (year >= 1970) {
    for (let y = 1970; y < year; y += 1) {
      total += (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
    }
  } else {
    for (let y = year; y < 1970; y += 1) {
      total -= (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
    }
  }
  for (let m = 1; m < month; m += 1) {
    total += daysInMonth(year, m);
  }
  return total + (day - 1);
}

/**
 * Pure local calendar day difference: positive when `toDate` is after `fromDate`.
 * Zero UTC conversion.
 */
export function diffDaysLocal(fromDate: LocalDate, toDate: LocalDate): number {
  return toDayNumber(toDate) - toDayNumber(fromDate);
}

/**
 * Returns an alert when monthly budget usage reaches 80% (warning) or 100% (exceeded).
 */
export function computeBudgetAlert(status: BudgetStatus): BudgetAlert | null {
  if (!status.hasBudget || status.percentUsed === null || status.leftPaise === null) {
    return null;
  }

  if (status.percentUsed >= 100) {
    const overBy = Math.abs(Math.min(0, status.leftPaise));
    return {
      level: 'exceeded',
      percentUsed: status.percentUsed,
      title: `Budget reached (${status.percentUsed}%)`,
      message:
        overBy > 0
          ? `You are ${formatPaise(overBy)} over your monthly budget.`
          : 'You have used 100% of your monthly budget.',
    };
  }

  if (status.percentUsed >= 80) {
    return {
      level: 'warning',
      percentUsed: status.percentUsed,
      title: `Budget alert: ${status.percentUsed}% used`,
      message: `${formatPaise(status.leftPaise)} remaining for the rest of the month.`,
    };
  }

  return null;
}

/**
 * Returns upcoming, due-today, or overdue card bill reminders within `windowDays`.
 * Ignores statements with ₹0 or negative total (already credited).
 */
export function computeCardDueReminders(
  statements: readonly CardStatementSummary[],
  today: LocalDate,
  windowDays = 7,
): CardDueReminder[] {
  const reminders: CardDueReminder[] = [];

  for (const stmt of statements) {
    if (stmt.totalToPayBankPaise <= 0) continue;
    const daysUntilDue = diffDaysLocal(today, stmt.dueDate);
    if (daysUntilDue > windowDays) continue;

    reminders.push({
      sourceId: stmt.sourceId,
      cardName: stmt.cardName,
      statementMonth: stmt.statementMonth,
      dueDate: stmt.dueDate,
      daysUntilDue,
      totalToPayBankPaise: stmt.totalToPayBankPaise,
      urgency: daysUntilDue < 0 ? 'overdue' : daysUntilDue === 0 ? 'today' : 'upcoming',
    });
  }

  return reminders.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}
