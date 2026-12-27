import { getStatementMonthForDate, getCycleRange, getDueDate } from './cycle';
import { compareLocalDates, getDaysRemainingInMonth, getYearMonth, parseYearMonth } from './date';
import { assertSafeIntegerPaise, normalizeZero } from './money';
import { computeTransactionImpact } from './split';
import type {
  CardStatementMeta,
  LocalDate,
  Paise,
  PaymentSource,
  Transaction,
  YearMonth,
} from './types';

export interface BreakdownEntry {
  key: string;
  /** Gross amount paid (expenses minus refunds) in paise. */
  amountPaise: Paise;
  /** My actual expense (after split & refunds) in paise. */
  myExpensePaise: Paise;
  count: number;
}

export interface CalendarMonthSummary {
  yearMonth: YearMonth;
  /** Sum of expenses minus refunds paid by me (across all sources: bank, card, cash). */
  totalPaidByMePaise: Paise;
  /** Sum of my actual expense (excluding flatmate's share, settlements, transfers). */
  myExpensePaise: Paise;
  /** Balance delta from this month's expenses & refunds only (+ flatmate owes me). */
  expenseBalancePaise: Paise;
  /** Balance delta from settlements recorded in this month (+ I paid flatmate). */
  settlementBalancePaise: Paise;
  byMerchant: BreakdownEntry[];
  byCategory: BreakdownEntry[];
  /** Excludes flatmate-paid transactions (no appId). */
  byApp: BreakdownEntry[];
  /** Excludes flatmate-paid transactions (no sourceId). */
  bySource: BreakdownEntry[];
  /** Shared expenses/refunds (split != only_mine, or paid by flatmate). */
  sharedItems: Transaction[];
  /** Settlements recorded in this month. */
  settlements: Transaction[];
  /** All active (non-deleted) transactions in this month, newest date first. */
  transactions: Transaction[];
}

export interface CardStatementSummary {
  sourceId: string;
  cardName: string;
  statementMonth: YearMonth;
  cycleStartDate: LocalDate;
  cycleEndDate: LocalDate;
  dueDate: LocalDate;
  isDueDateOverridden: boolean;
  /** Total to pay the bank for this statement (expenses - refunds paid by me on this card). */
  totalToPayBankPaise: Paise;
  /** Flatmate's net share included inside this statement total. */
  flatmateSharePaise: Paise;
  /** My net expense share inside this statement total. */
  mySharePaise: Paise;
  /** Active transactions included in this statement, chronological order. */
  transactions: Transaction[];
}

export interface BudgetStatus {
  hasBudget: boolean;
  monthlyBudgetPaise: Paise | null;
  myExpensePaise: Paise;
  leftPaise: Paise | null;
  /** Whole percentage used (0+; clamped below at 0, can exceed 100 when over budget). */
  percentUsed: number | null;
  isOverBudget: boolean;
  /** Days remaining in the month including today (current month only). */
  daysRemaining: number | null;
  /** Floor(max(0, left) / daysRemaining) in paise (current month only when budget > 0). */
  safeToSpendPerDayPaise: Paise | null;
}

function isActive(tx: Transaction): boolean {
  return tx.deletedAt === undefined || tx.deletedAt === null || tx.deletedAt === '';
}

function accumulateBreakdown(
  map: Map<string, BreakdownEntry>,
  key: string,
  amountPaise: Paise,
  myExpensePaise: Paise,
): void {
  const existing = map.get(key);
  if (existing) {
    existing.amountPaise = normalizeZero(existing.amountPaise + amountPaise);
    existing.myExpensePaise = normalizeZero(existing.myExpensePaise + myExpensePaise);
    existing.count += 1;
  } else {
    map.set(key, {
      key,
      amountPaise: normalizeZero(amountPaise),
      myExpensePaise: normalizeZero(myExpensePaise),
      count: 1,
    });
  }
}

function sortedBreakdown(map: Map<string, BreakdownEntry>): BreakdownEntry[] {
  return Array.from(map.values()).sort((a, b) => {
    if (b.myExpensePaise !== a.myExpensePaise) {
      return b.myExpensePaise - a.myExpensePaise;
    }
    if (b.amountPaise !== a.amountPaise) {
      return b.amountPaise - a.amountPaise;
    }
    return a.key.localeCompare(b.key);
  });
}

/**
 * Running flatmate balance across ALL non-deleted transactions (expenses, refunds, settlements).
 * Positive = flatmate owes me. Negative = I owe flatmate.
 */
export function computeRunningBalance(transactions: readonly Transaction[]): Paise {
  let balance = 0;
  for (const tx of transactions) {
    if (!isActive(tx)) continue;
    balance += computeTransactionImpact(tx).balanceDeltaPaise;
  }
  return normalizeZero(balance);
}

/**
 * Calendar month summary for `yearMonth` (uses transaction `date`, never `statementOverride`).
 */
export function computeCalendarMonthSummary(
  transactions: readonly Transaction[],
  yearMonth: YearMonth,
): CalendarMonthSummary {
  parseYearMonth(yearMonth);

  const monthTxs = transactions
    .filter((tx) => isActive(tx) && getYearMonth(tx.date) === yearMonth)
    .sort((a, b) => {
      const dateCmp = compareLocalDates(b.date, a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });

  let totalPaidByMePaise = 0;
  let myExpensePaise = 0;
  let expenseBalancePaise = 0;
  let settlementBalancePaise = 0;

  const merchantMap = new Map<string, BreakdownEntry>();
  const categoryMap = new Map<string, BreakdownEntry>();
  const appMap = new Map<string, BreakdownEntry>();
  const sourceMap = new Map<string, BreakdownEntry>();
  const sharedItems: Transaction[] = [];
  const settlements: Transaction[] = [];

  for (const tx of monthTxs) {
    const impact = computeTransactionImpact(tx);

    if (tx.type === 'settlement') {
      settlementBalancePaise += impact.balanceDeltaPaise;
      settlements.push(tx);
      continue;
    }

    if (tx.type === 'transfer') {
      continue;
    }

    const signedAmount = tx.type === 'refund' ? -tx.amountPaise : tx.amountPaise;

    if (tx.paidBy === 'me') {
      totalPaidByMePaise += signedAmount;
      accumulateBreakdown(appMap, tx.appId ?? 'unspecified', signedAmount, impact.myExpensePaise);
      accumulateBreakdown(
        sourceMap,
        tx.sourceId ?? 'unspecified',
        signedAmount,
        impact.myExpensePaise,
      );
    }

    myExpensePaise += impact.myExpensePaise;
    expenseBalancePaise += impact.balanceDeltaPaise;

    accumulateBreakdown(
      merchantMap,
      tx.merchant.trim() || 'Unspecified',
      signedAmount,
      impact.myExpensePaise,
    );
    accumulateBreakdown(
      categoryMap,
      tx.categoryId ?? 'uncategorized',
      signedAmount,
      impact.myExpensePaise,
    );

    if (tx.splitMode !== 'only_mine' || tx.paidBy === 'flatmate') {
      sharedItems.push(tx);
    }
  }

  return {
    yearMonth,
    totalPaidByMePaise: normalizeZero(totalPaidByMePaise),
    myExpensePaise: normalizeZero(myExpensePaise),
    expenseBalancePaise: normalizeZero(expenseBalancePaise),
    settlementBalancePaise: normalizeZero(settlementBalancePaise),
    byMerchant: sortedBreakdown(merchantMap),
    byCategory: sortedBreakdown(categoryMap),
    byApp: sortedBreakdown(appMap),
    bySource: sortedBreakdown(sourceMap),
    sharedItems,
    settlements,
    transactions: monthTxs,
  };
}

export interface CardStatementInput {
  card: PaymentSource;
  statementMonth: YearMonth;
  transactions: readonly Transaction[];
  statementMeta?: CardStatementMeta;
}

/**
 * Credit card statement summary for a specific card and statement month.
 * Includes RuPay UPI payments funded by this card (via `sourceId`).
 * Excludes flatmate-paid transactions, settlements, transfers, and soft-deleted entries.
 */
export function computeCardStatementSummary(input: CardStatementInput): CardStatementSummary {
  const { card, statementMonth, transactions, statementMeta } = input;

  if (card.type !== 'credit_card') {
    throw new RangeError(`Source "${card.name}" is not a credit card (type: ${card.type}).`);
  }
  if (card.statementDay === undefined || card.dueDay === undefined) {
    throw new RangeError(`Credit card "${card.name}" must define statementDay and dueDay.`);
  }

  const cycle = getCycleRange(card.statementDay, statementMonth);
  const overrideDueDate =
    statementMeta &&
    statementMeta.sourceId === card.id &&
    statementMeta.statementMonth === statementMonth
      ? statementMeta.dueDate
      : undefined;

  const dueDate = getDueDate(card.statementDay, card.dueDay, statementMonth, overrideDueDate);

  const statementTxs = transactions
    .filter((tx) => {
      if (!isActive(tx)) return false;
      if (tx.type !== 'expense' && tx.type !== 'refund') return false;
      if (tx.paidBy !== 'me') return false;
      if (tx.sourceId !== card.id) return false;
      return (
        getStatementMonthForDate(tx.date, card.statementDay!, tx.statementOverride) ===
        statementMonth
      );
    })
    .sort((a, b) => {
      const dateCmp = compareLocalDates(a.date, b.date);
      if (dateCmp !== 0) return dateCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

  let totalToPayBankPaise = 0;
  let flatmateSharePaise = 0;

  for (const tx of statementTxs) {
    const impact = computeTransactionImpact(tx);
    totalToPayBankPaise += impact.cardImpactPaise;
    flatmateSharePaise += impact.balanceDeltaPaise;
  }

  const normalizedTotal = normalizeZero(totalToPayBankPaise);
  const normalizedFlatmateShare = normalizeZero(flatmateSharePaise);

  return {
    sourceId: card.id,
    cardName: card.name,
    statementMonth,
    cycleStartDate: cycle.startDate,
    cycleEndDate: cycle.endDate,
    dueDate,
    isDueDateOverridden: overrideDueDate !== undefined,
    totalToPayBankPaise: normalizedTotal,
    flatmateSharePaise: normalizedFlatmateShare,
    mySharePaise: normalizeZero(normalizedTotal - normalizedFlatmateShare),
    transactions: statementTxs,
  };
}

export interface BudgetStatusInput {
  monthlyBudgetPaise: Paise | null;
  myExpensePaise: Paise;
  month: YearMonth;
  today: LocalDate;
}

/**
 * Computes monthly budget progress and safe-to-spend-per-day.
 * `safeToSpendPerDayPaise` is only calculated for the current month when budget > 0.
 * Floored to avoid promising more than what remains.
 */
export function computeBudgetStatus(input: BudgetStatusInput): BudgetStatus {
  const { monthlyBudgetPaise, myExpensePaise, month, today } = input;
  const spent = assertSafeIntegerPaise(myExpensePaise, 'myExpensePaise');
  parseYearMonth(month);

  if (monthlyBudgetPaise === null || monthlyBudgetPaise === 0) {
    return {
      hasBudget: false,
      monthlyBudgetPaise: null,
      myExpensePaise: spent,
      leftPaise: null,
      percentUsed: null,
      isOverBudget: false,
      daysRemaining: null,
      safeToSpendPerDayPaise: null,
    };
  }

  const budget = assertSafeIntegerPaise(monthlyBudgetPaise, 'monthlyBudgetPaise');
  if (budget < 0) {
    throw new RangeError(`monthlyBudgetPaise must be non-negative, got ${budget}.`);
  }

  const leftPaise = normalizeZero(budget - spent);
  const percentUsed = Math.floor((Math.max(0, spent) * 100) / budget);
  const isOverBudget = leftPaise < 0;

  const isCurrentMonth = getYearMonth(today) === month;
  if (!isCurrentMonth) {
    return {
      hasBudget: true,
      monthlyBudgetPaise: budget,
      myExpensePaise: spent,
      leftPaise,
      percentUsed,
      isOverBudget,
      daysRemaining: null,
      safeToSpendPerDayPaise: null,
    };
  }

  const daysRemaining = getDaysRemainingInMonth(today);
  const safeToSpendPerDayPaise = Math.floor(Math.max(0, leftPaise) / daysRemaining);

  return {
    hasBudget: true,
    monthlyBudgetPaise: budget,
    myExpensePaise: spent,
    leftPaise,
    percentUsed,
    isOverBudget,
    daysRemaining,
    safeToSpendPerDayPaise,
  };
}
