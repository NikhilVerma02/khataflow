import { describe, expect, it } from 'vitest';
import {
  computeBudgetStatus,
  computeCalendarMonthSummary,
  computeCardStatementSummary,
  computeRunningBalance,
} from './totals';
import type { CardStatementMeta, PaymentSource, Transaction } from './types';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    type: 'expense',
    date: '2026-12-10',
    amountPaise: 10000,
    merchant: 'Zepto',
    categoryId: 'cat-groceries',
    paidBy: 'me',
    appId: 'app-gpay',
    sourceId: 'card-rupay',
    splitMode: 'only_mine',
    sharedPaise: 0,
    note: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

const rupayCard: PaymentSource = {
  id: 'card-rupay',
  name: 'RuPay Coral',
  type: 'credit_card',
  statementDay: 14,
  dueDay: 2,
  archived: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('totals, summaries, and budget (AGENTS.md sections 3.4 & 8)', () => {
  it('passes the end-to-end acceptance check flow', () => {
    // 1. ₹1,000 paid by me with ₹600 shared -> my expense ₹700, to collect ₹300
    const tx1 = makeTx({
      id: 't1',
      date: '2026-12-05',
      amountPaise: 100000,
      splitMode: 'partial',
      sharedPaise: 60000,
    });
    const after1 = computeCalendarMonthSummary([tx1], '2026-12');
    expect(after1.myExpensePaise).toBe(70000);
    expect(after1.expenseBalancePaise).toBe(30000);
    expect(computeRunningBalance([tx1])).toBe(30000);

    // 2. Flatmate pays ₹400 split 50/50 -> my expense rises by ₹200 (to ₹900), balance ₹100 owed to me
    const tx2 = makeTx({
      id: 't2',
      date: '2026-12-06',
      amountPaise: 40000,
      paidBy: 'flatmate',
      appId: undefined,
      sourceId: undefined,
      splitMode: 'half',
      sharedPaise: 40000,
    });
    const after2 = computeCalendarMonthSummary([tx1, tx2], '2026-12');
    expect(after2.myExpensePaise).toBe(90000);
    expect(after2.expenseBalancePaise).toBe(10000);
    expect(computeRunningBalance([tx1, tx2])).toBe(10000);

    // 3. Settling ₹100 (flatmate pays me) makes balance 0 and leaves expense unchanged
    const settlement = makeTx({
      id: 't3',
      type: 'settlement',
      date: '2026-12-07',
      amountPaise: 10000,
      paidBy: 'flatmate',
      merchant: '',
      categoryId: undefined,
      appId: undefined,
      sourceId: undefined,
      splitMode: 'only_mine',
      sharedPaise: 0,
    });
    const after3 = computeCalendarMonthSummary([tx1, tx2, settlement], '2026-12');
    expect(after3.myExpensePaise).toBe(90000);
    expect(after3.expenseBalancePaise).toBe(10000);
    expect(after3.settlementBalancePaise).toBe(-10000);
    expect(after3.settlements).toHaveLength(1);
    expect(computeRunningBalance([tx1, tx2, settlement])).toBe(0);
  });

  it('excludes flatmate-paid, transfers, and soft-deleted entries from card statement & app/source breakdowns', () => {
    const txs: Transaction[] = [
      // Nov 14 -> belongs to Nov 2026 statement
      makeTx({
        id: 'nov-in',
        date: '2026-11-14',
        amountPaise: 50000,
        appId: 'app-phonepe',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
      // Nov 15 -> belongs to Dec 2026 statement
      makeTx({
        id: 'dec-in-1',
        date: '2026-11-15',
        amountPaise: 100000,
        appId: 'app-gpay',
        splitMode: 'half',
        sharedPaise: 100000,
      }),
      // Refund inside Dec 2026 statement
      makeTx({
        id: 'dec-refund',
        type: 'refund',
        date: '2026-12-02',
        amountPaise: 20000,
        appId: 'app-gpay',
        splitMode: 'half',
        sharedPaise: 20000,
        refundOf: 'dec-in-1',
      }),
      // Flatmate paid -> must be excluded from my cards & app/source breakdowns
      makeTx({
        id: 'flatmate-tx',
        date: '2026-12-03',
        amountPaise: 30000,
        paidBy: 'flatmate',
        appId: undefined,
        sourceId: 'card-rupay', // even if accidentally set, must still be excluded
        splitMode: 'half',
        sharedPaise: 30000,
      }),
      // Card bill payment transfer -> excluded from expenses and card statement
      makeTx({
        id: 'bill-transfer',
        type: 'transfer',
        date: '2026-12-01',
        amountPaise: 500000,
        sourceId: 'card-rupay',
      }),
      // Soft-deleted -> ignored everywhere
      makeTx({
        id: 'deleted-tx',
        date: '2026-12-04',
        amountPaise: 99999,
        deletedAt: '2026-12-05T00:00:00.000Z',
      }),
      // Moved manually from Dec cycle into Jan cycle via statementOverride
      makeTx({
        id: 'moved-to-jan',
        date: '2026-12-10',
        amountPaise: 40000,
        statementOverride: '2027-01',
      }),
    ];

    const meta: CardStatementMeta = {
      id: 'meta-1',
      sourceId: 'card-rupay',
      statementMonth: '2026-12',
      dueDate: '2027-01-06',
      updatedAt: '2026-12-15T00:00:00.000Z',
    };

    const decStmt = computeCardStatementSummary({
      card: rupayCard,
      statementMonth: '2026-12',
      transactions: txs,
      statementMeta: meta,
    });

    expect(decStmt.cycleStartDate).toBe('2026-11-15');
    expect(decStmt.cycleEndDate).toBe('2026-12-14');
    expect(decStmt.dueDate).toBe('2027-01-06');
    expect(decStmt.isDueDateOverridden).toBe(true);
    // ₹1,000 - ₹200 refund = ₹800 to pay bank
    expect(decStmt.totalToPayBankPaise).toBe(80000);
    // Half of ₹1,000 minus half of ₹200 = ₹400 flatmate share
    expect(decStmt.flatmateSharePaise).toBe(40000);
    expect(decStmt.mySharePaise).toBe(40000);
    expect(decStmt.transactions.map((t) => t.id)).toEqual(['dec-in-1', 'dec-refund']);

    // Calendar month December still includes `moved-to-jan` (by transaction date)
    const decCal = computeCalendarMonthSummary(txs, '2026-12');
    // Dec txs: -₹200 refund (my exp -₹100), flatmate ₹300 half (my exp +₹150), moved-to-jan ₹400 (my exp +₹400)
    expect(decCal.myExpensePaise).toBe(45000);
    // Paid by me in Dec: -₹200 refund + ₹400 = ₹200
    expect(decCal.totalPaidByMePaise).toBe(20000);
    // Flatmate-paid excluded from byApp and bySource
    expect(decCal.byApp.reduce((sum, entry) => sum + entry.amountPaise, 0)).toBe(20000);
    expect(decCal.bySource.reduce((sum, entry) => sum + entry.amountPaise, 0)).toBe(20000);
  });

  it('computes budget status and safe-to-spend-per-day properly', () => {
    // Current month on track: budget ₹30,000, spent ₹12,000, left ₹18,000, 6 days left -> ₹3,000/day
    expect(
      computeBudgetStatus({
        monthlyBudgetPaise: 3000000,
        myExpensePaise: 1200000,
        month: '2026-12',
        today: '2026-12-26',
      }),
    ).toEqual({
      hasBudget: true,
      monthlyBudgetPaise: 3000000,
      myExpensePaise: 1200000,
      leftPaise: 1800000,
      percentUsed: 40,
      isOverBudget: false,
      daysRemaining: 6,
      safeToSpendPerDayPaise: 300000,
    });

    // Overspent -> safe to spend clamped to 0
    expect(
      computeBudgetStatus({
        monthlyBudgetPaise: 1000000,
        myExpensePaise: 1200000,
        month: '2026-12',
        today: '2026-12-26',
      }),
    ).toEqual({
      hasBudget: true,
      monthlyBudgetPaise: 1000000,
      myExpensePaise: 1200000,
      leftPaise: -200000,
      percentUsed: 120,
      isOverBudget: true,
      daysRemaining: 6,
      safeToSpendPerDayPaise: 0,
    });

    // Safe to spend is floored (1000 / 3 = 333, never 334)
    expect(
      computeBudgetStatus({
        monthlyBudgetPaise: 1000,
        myExpensePaise: 0,
        month: '2026-12',
        today: '2026-12-29', // 29, 30, 31 -> 3 days
      }).safeToSpendPerDayPaise,
    ).toBe(333);

    // Past month -> safeToSpendPerDayPaise is null
    const past = computeBudgetStatus({
      monthlyBudgetPaise: 3000000,
      myExpensePaise: 1500000,
      month: '2026-11',
      today: '2026-12-26',
    });
    expect(past.daysRemaining).toBeNull();
    expect(past.safeToSpendPerDayPaise).toBeNull();

    // Unset budget -> hasBudget false
    const unset = computeBudgetStatus({
      monthlyBudgetPaise: null,
      myExpensePaise: 50000,
      month: '2026-12',
      today: '2026-12-26',
    });
    expect(unset.hasBudget).toBe(false);
    expect(unset.leftPaise).toBeNull();
    expect(unset.safeToSpendPerDayPaise).toBeNull();
  });

  it('keeps running balance across multiple months', () => {
    const nov = makeTx({
      id: 'nov',
      date: '2026-11-20',
      amountPaise: 80000,
      splitMode: 'half',
      sharedPaise: 80000, // +₹400 owed
    });
    const dec = makeTx({
      id: 'dec',
      date: '2026-12-05',
      amountPaise: 30000,
      paidBy: 'flatmate',
      splitMode: 'half',
      sharedPaise: 30000, // -₹150 owed
    });

    expect(computeCalendarMonthSummary([nov, dec], '2026-12').expenseBalancePaise).toBe(-15000);
    expect(computeRunningBalance([nov, dec])).toBe(25000);
  });

  it('rejects non-credit-card sources in computeCardStatementSummary', () => {
    const bank: PaymentSource = {
      id: 'bank-1',
      name: 'Kotak Bank',
      type: 'bank',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(() =>
      computeCardStatementSummary({
        card: bank,
        statementMonth: '2026-12',
        transactions: [],
      }),
    ).toThrow(RangeError);
  });
});
