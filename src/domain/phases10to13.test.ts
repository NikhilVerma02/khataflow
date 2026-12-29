import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computeBuyOrWaitImpact,
  computeEmiReality,
  computeGroupAllocations,
  computeGroupNetBalances,
  computeItemizedReceiptSplit,
  computeStatementPaymentStatus,
  detectSpendingAnomalies,
  getBudgetCycleWindow,
  parseNaturalHistoryFilter,
  predictCategoryId,
  rankCardsForPurchase,
  simplifyGroupDebts,
  simulateGoalTimeline,
  type Category,
  type GroupEntry,
  type GroupMember,
  type PaymentSource,
  type Person,
  type RecurringExpense,
  type Transaction,
} from './index';

const sampleCardA: PaymentSource = {
  id: 'card-14',
  name: 'HDFC 14th',
  type: 'credit_card',
  statementDay: 14,
  dueDay: 2,
  creditLimitPaise: 5000000,
  annualFeeWaiverPaise: 10000000,
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const sampleCardB: PaymentSource = {
  id: 'card-20',
  name: 'ICICI 20th',
  type: 'credit_card',
  statementDay: 20,
  dueDay: 5,
  creditLimitPaise: 5000000,
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const bankSrc: PaymentSource = {
  id: 'bank-1',
  name: 'Kotak Bank',
  type: 'bank',
  openingBalancePaise: 2000000,
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('Phase 10: balances, bill-paid, card picker & salary cycle', () => {
  it('computes live bank balances, card utilization, and bill-paid status', () => {
    const txs: Transaction[] = [
      {
        id: 't1',
        type: 'expense',
        date: '2026-12-10',
        amountPaise: 1200000,
        merchant: 'Electronics',
        paidBy: 'me',
        sourceId: 'card-14',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 't2',
        type: 'transfer',
        date: '2026-12-20',
        amountPaise: 1200000,
        merchant: 'HDFC Bill Pay',
        paidBy: 'me',
        sourceId: 'bank-1',
        paysStatementSourceId: 'card-14',
        paysStatementMonth: '2026-12',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      },
    ];

    const bals = computeAccountBalances([sampleCardA, bankSrc], txs, 2026);
    expect(bals.find((b) => b.sourceId === 'bank-1')?.currentBalancePaise).toBe(800000);
    expect(bals.find((b) => b.sourceId === 'card-14')?.currentBalancePaise).toBe(0);

    const status = computeStatementPaymentStatus(1200000, 'card-14', '2026-12', txs);
    expect(status.status).toBe('paid');
    expect(status.remainingDuePaise).toBe(0);
  });

  it('ranks card with just-closed statement highest for longest interest-free float', () => {
    const recs = rankCardsForPurchase([sampleCardA, sampleCardB], [], '2026-12-15', 500000);
    expect(recs[0]?.sourceId).toBe('card-14');
    expect(recs[0]!.interestFreeDays).toBeGreaterThan(recs[1]!.interestFreeDays);
  });

  it('handles custom salary cycle across year boundary', () => {
    const w = getBudgetCycleWindow('2026-12-29', 28);
    expect(w.startDate).toBe('2026-12-28');
    expect(w.endDate).toBe('2027-01-27');
    expect(w.daysRemainingInclusive).toBe(30);
  });
});

describe('Phase 11: N-way group splits & debt simplification', () => {
  it('distributes prime remainders deterministically so shares sum exactly', () => {
    const allocs = computeGroupAllocations(101, 'equal', [
      { memberId: 'a', value: 1 },
      { memberId: 'b', value: 1 },
      { memberId: 'c', value: 1 },
    ]);
    expect(allocs.reduce((s, a) => s + a.amountPaise, 0)).toBe(101);
    expect(allocs.map((a) => a.amountPaise)).toEqual([34, 34, 33]);

    const away = computeGroupAllocations(3000, 'away_days', [
      { memberId: 'a', value: 20 },
      { memberId: 'b', value: 10 },
    ]);
    expect(away.map((a) => a.amountPaise)).toEqual([2000, 1000]);
  });

  it('simplifies circular debts to zero transfers', () => {
    const members: GroupMember[] = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ];
    const entries: GroupEntry[] = [
      {
        id: 'e1',
        groupId: 'g1',
        type: 'expense',
        date: '2026-12-01',
        title: '1',
        amountPaise: 50000,
        paidByMemberId: 'a',
        splitMode: 'exact',
        allocations: [{ memberId: 'b', amountPaise: 50000 }],
        note: '',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e2',
        groupId: 'g1',
        type: 'expense',
        date: '2026-12-02',
        title: '2',
        amountPaise: 50000,
        paidByMemberId: 'b',
        splitMode: 'exact',
        allocations: [{ memberId: 'c', amountPaise: 50000 }],
        note: '',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e3',
        groupId: 'g1',
        type: 'expense',
        date: '2026-12-03',
        title: '3',
        amountPaise: 50000,
        paidByMemberId: 'c',
        splitMode: 'exact',
        allocations: [{ memberId: 'a', amountPaise: 50000 }],
        note: '',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const nets = computeGroupNetBalances(members, entries);
    expect(simplifyGroupDebts(nets)).toEqual([]);
  });
});

describe('Phase 12: itemized receipts, anomalies, auto-categorizer, NL filter & what-if', () => {
  it('splits itemized receipt with proportional tax and discount in exact paise', () => {
    const res = computeItemizedReceiptSplit(
      [
        { id: '1', name: 'Paneer', amountPaise: 60000, owner: 'me' },
        { id: '2', name: 'Drinks', amountPaise: 40000, owner: 'friend' },
      ],
      5000,
      10000,
    );
    expect(res.grandTotalPaise).toBe(95000);
    expect(res.myPaise + res.friendPaise).toBe(95000);
    expect(res.friendPaise).toBe(38000);
  });

  it('detects duplicate charges and recurring bill hikes', () => {
    const cats: Category[] = [
      { id: 'cat-g', name: 'Groceries', archived: false, createdAt: '', updatedAt: '' },
    ];
    const txs: Transaction[] = [
      {
        id: 'd1',
        type: 'expense',
        date: '2026-12-14',
        amountPaise: 42000,
        merchant: 'Zepto',
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'd2',
        type: 'expense',
        date: '2026-12-14',
        amountPaise: 42000,
        merchant: 'Zepto',
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const recurring: RecurringExpense[] = [
      {
        id: 'r1',
        name: 'Zepto Pass',
        merchant: 'Zepto',
        amountPaise: 30000,
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
        frequency: 'monthly',
        dayOfMonth: 14,
        nextDueDate: '2027-01-14',
        note: '',
        active: true,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const alerts = detectSpendingAnomalies(txs, cats, recurring, '2026-12-15');
    expect(alerts.some((a) => a.kind === 'duplicate')).toBe(true);
    expect(alerts.some((a) => a.kind === 'bill_hike')).toBe(true);
  });

  it('predicts category offline, parses NL history filter, and simulates goal ETA', () => {
    const cats: Category[] = [
      { id: 'cat-food', name: 'Food', archived: false, createdAt: '', updatedAt: '' },
      { id: 'cat-groc', name: 'Groceries', archived: false, createdAt: '', updatedAt: '' },
    ];
    const people: Person[] = [
      { id: 'p-ashu', name: 'Ashu', note: '', archived: false, createdAt: '', updatedAt: '' },
    ];
    expect(predictCategoryId('Blinkit Instant', [], cats)).toBe('cat-groc');

    const parsed = parseNaturalHistoryFilter('ashu food > 500 last month', cats, people, '2026-12-29');
    expect(parsed.personId).toBe('p-ashu');
    expect(parsed.categoryId).toBe('cat-food');
    expect(parsed.minAmountPaise).toBe(50000);
    expect(parsed.month).toBe('2026-11');

    const sim = simulateGoalTimeline({
      targetPaise: 5000000,
      currentSavedPaise: 0,
      monthlySavingPaise: 500000,
      monthlyCategorySpendPaise: 1000000,
      cutPercent: 50,
      currentMonth: '2026-12',
    });
    expect(sim.baselineMonths).toBe(10);
    expect(sim.simulatedMonths).toBe(5);
    expect(sim.monthsSaved).toBe(5);
  });
});

describe('Phase 13: EMI reality & Buy-or-Wait cooldown', () => {
  it('computes reducing-balance EMI, GST on interest, and 48h cooldown impact', () => {
    const emi = computeEmiReality({
      principalPaise: 6000000,
      annualInterestBps: 1500,
      tenureMonths: 12,
      paidMonths: 2,
      processingFeePaise: 19900,
      gstOnInterestBps: 1800,
      noCostDiscountPaise: 0,
    });
    expect(emi.monthlyEmiPaise).toBeGreaterThan(500000);
    expect(emi.totalGstOnInterestPaise).toBeGreaterThan(0);
    expect(emi.remainingMonths).toBe(10);

    const wait = computeBuyOrWaitImpact({
      pricePaise: 450000,
      safeToSpendPerDayPaise: 100000,
      monthlySavingPaise: 900000,
      nowMs: 0,
    });
    expect(wait.safeSpendDaysCost).toBe(4.5);
    expect(wait.goalDelayDays).toBe(15);
  });
});
