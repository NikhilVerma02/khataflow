import { describe, expect, it } from 'vitest';
import { computeBudgetAlert, computeCardDueReminders, diffDaysLocal } from './alerts';
import { computeBudgetStatus, type CardStatementSummary } from './totals';

function makeStmt(overrides: Partial<CardStatementSummary>): CardStatementSummary {
  return {
    sourceId: 'card-1',
    cardName: 'RuPay Coral',
    statementMonth: '2026-12',
    cycleStartDate: '2026-11-15',
    cycleEndDate: '2026-12-14',
    dueDate: '2027-01-02',
    isDueDateOverridden: false,
    totalToPayBankPaise: 500000,
    flatmateSharePaise: 0,
    mySharePaise: 500000,
    transactions: [],
    ...overrides,
  };
}

describe('budget alerts & card due reminders', () => {
  it('computes exact local day differences across month and leap-year boundaries', () => {
    expect(diffDaysLocal('2026-12-26', '2026-12-26')).toBe(0);
    expect(diffDaysLocal('2026-12-26', '2027-01-02')).toBe(7);
    expect(diffDaysLocal('2026-12-26', '2026-12-24')).toBe(-2);
    expect(diffDaysLocal('2024-02-28', '2024-03-01')).toBe(2);
    expect(diffDaysLocal('2026-02-28', '2026-03-01')).toBe(1);
  });

  it('triggers budget alerts at 80% (warning) and 100% (exceeded)', () => {
    const at79 = computeBudgetStatus({
      monthlyBudgetPaise: 100000,
      myExpensePaise: 79000,
      month: '2026-12',
      today: '2026-12-26',
    });
    expect(computeBudgetAlert(at79)).toBeNull();

    const at80 = computeBudgetStatus({
      monthlyBudgetPaise: 100000,
      myExpensePaise: 80000,
      month: '2026-12',
      today: '2026-12-26',
    });
    expect(computeBudgetAlert(at80)?.level).toBe('warning');

    const at100 = computeBudgetStatus({
      monthlyBudgetPaise: 100000,
      myExpensePaise: 100000,
      month: '2026-12',
      today: '2026-12-26',
    });
    expect(computeBudgetAlert(at100)?.level).toBe('exceeded');

    const at120 = computeBudgetStatus({
      monthlyBudgetPaise: 100000,
      myExpensePaise: 120000,
      month: '2026-12',
      today: '2026-12-26',
    });
    const exceeded = computeBudgetAlert(at120);
    expect(exceeded?.level).toBe('exceeded');
    expect(exceeded?.message).toContain('₹200 over');
  });

  it('filters and sorts card due reminders within window, skipping zero-balance cards', () => {
    const overdue = makeStmt({ sourceId: 'c1', cardName: 'Overdue Card', dueDate: '2026-12-24' });
    const dueToday = makeStmt({ sourceId: 'c2', cardName: 'Today Card', dueDate: '2026-12-26' });
    const dueIn7 = makeStmt({ sourceId: 'c3', cardName: 'Soon Card', dueDate: '2027-01-02' });
    const dueIn8 = makeStmt({ sourceId: 'c4', cardName: 'Later Card', dueDate: '2027-01-03' });
    const zero = makeStmt({
      sourceId: 'c5',
      cardName: 'Empty Card',
      dueDate: '2026-12-27',
      totalToPayBankPaise: 0,
    });

    const reminders = computeCardDueReminders(
      [dueIn7, dueIn8, zero, dueToday, overdue],
      '2026-12-26',
      7,
    );
    expect(reminders.map((r) => r.sourceId)).toEqual(['c1', 'c2', 'c3']);
    expect(reminders.map((r) => r.urgency)).toEqual(['overdue', 'today', 'upcoming']);
  });
});
