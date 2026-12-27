import { describe, expect, it } from 'vitest';
import {
  advanceDueDate,
  computeMonthlyRecurringEquivalent,
  getDueRecurringExpenses,
} from './recurring';
import type { RecurringExpense } from './types';

function makeRule(overrides: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    name: 'Flat Rent',
    merchant: 'Landlord',
    amountPaise: 1800000,
    categoryId: 'cat-rent',
    paidBy: 'me',
    splitMode: 'half',
    sharedPaise: 1800000,
    frequency: 'monthly',
    dayOfMonth: 1,
    nextDueDate: '2026-12-01',
    note: '',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('recurring expenses domain helpers', () => {
  it('advances monthly due dates and clamps day 31 in February without drifting afterward', () => {
    expect(advanceDueDate('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(advanceDueDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(advanceDueDate('2026-03-31', 'monthly', 31)).toBe('2026-04-30');
    expect(advanceDueDate('2024-01-31', 'monthly', 31)).toBe('2024-02-29');
    expect(advanceDueDate('2026-12-15', 'monthly', 15)).toBe('2027-01-15');
  });

  it('advances weekly and yearly (including leap day) due dates', () => {
    expect(advanceDueDate('2026-12-26', 'weekly', 26)).toBe('2027-01-02');
    expect(advanceDueDate('2024-02-29', 'yearly', 29)).toBe('2025-02-28');
    expect(advanceDueDate('2026-06-10', 'yearly', 10)).toBe('2027-06-10');
  });

  it('filters active, non-deleted due recurring expenses sorted earliest first', () => {
    const dueLate = makeRule({ id: 'r1', name: 'Wifi', nextDueDate: '2026-12-26' });
    const dueEarly = makeRule({ id: 'r2', name: 'Rent', nextDueDate: '2026-12-01' });
    const future = makeRule({ id: 'r3', name: 'Netflix', nextDueDate: '2026-12-27' });
    const paused = makeRule({ id: 'r4', name: 'Gym', nextDueDate: '2026-12-01', active: false });
    const deleted = makeRule({
      id: 'r5',
      name: 'Old',
      nextDueDate: '2026-12-01',
      deletedAt: '2026-12-05T00:00:00.000Z',
    });

    const due = getDueRecurringExpenses([dueLate, future, paused, deleted, dueEarly], '2026-12-26');
    expect(due.map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  it('computes monthly recurring equivalent using my split share in integer paise', () => {
    const rent = makeRule({
      id: 'rent',
      amountPaise: 1800000, // ₹18,000 half -> ₹9,000/mo
      splitMode: 'half',
      sharedPaise: 1800000,
      frequency: 'monthly',
    });
    const yearlyPrime = makeRule({
      id: 'prime',
      amountPaise: 120000, // ₹1,200/yr -> ₹100/mo
      splitMode: 'only_mine',
      sharedPaise: 0,
      frequency: 'yearly',
    });
    const weeklyMaid = makeRule({
      id: 'maid',
      amountPaise: 60000, // ₹600/wk -> floor(60000*52/12) = ₹2,600/mo
      splitMode: 'only_mine',
      sharedPaise: 0,
      frequency: 'weekly',
    });

    expect(computeMonthlyRecurringEquivalent([rent, yearlyPrime, weeklyMaid])).toBe(
      900000 + 10000 + 260000,
    );
  });
});
