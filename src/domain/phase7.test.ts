import { describe, expect, it } from 'vitest';
import { computeCategoryLimitStatuses } from './categoryLimits';
import { computeGoalProgress } from './goals';
import { detectDuplicateImports, parseStatementCsv } from './importMatch';
import type { Category, SavingsGoal, Transaction } from './types';

describe('Phase 7 extras: category limits, savings goals, CSV import & duplicate detection', () => {
  it('computes category monthly limit statuses with 80% warning and 100% exceeded', () => {
    const categories: Category[] = [
      { id: 'c1', name: 'Groceries', monthlyLimitPaise: 500000, archived: false, createdAt: '', updatedAt: '' },
      { id: 'c2', name: 'Dining', monthlyLimitPaise: 200000, archived: false, createdAt: '', updatedAt: '' },
      { id: 'c3', name: 'Travel', monthlyLimitPaise: 300000, archived: false, createdAt: '', updatedAt: '' },
      { id: 'c4', name: 'Other', archived: false, createdAt: '', updatedAt: '' },
    ];
    const byCategory = [
      { key: 'c1', amountPaise: 420000, myExpensePaise: 420000, count: 4 }, // 84% warning
      { key: 'c2', amountPaise: 240000, myExpensePaise: 240000, count: 3 }, // 120% exceeded
      { key: 'c3', amountPaise: 50000, myExpensePaise: 50000, count: 1 }, // 16% ok
    ];
    const statuses = computeCategoryLimitStatuses(categories, byCategory);
    expect(statuses).toHaveLength(3);
    expect(statuses.map((s) => [s.categoryName, s.level])).toEqual([
      ['Dining', 'exceeded'],
      ['Groceries', 'warning'],
      ['Travel', 'ok'],
    ]);
  });

  it('computes savings goal progress and suggested monthly saving', () => {
    const goal: SavingsGoal = {
      id: 'g1',
      name: 'Goa Trip',
      targetPaise: 3000000,
      savedPaise: 1200000,
      targetDate: '2027-03-26', // ~90 days left -> ~3 months -> ₹6,000/mo
      note: '',
      archived: false,
      createdAt: '',
      updatedAt: '',
    };
    const prog = computeGoalProgress(goal, '2026-12-26');
    expect(prog.percentComplete).toBe(40);
    expect(prog.remainingPaise).toBe(1800000);
    expect(prog.isComplete).toBe(false);
    expect(prog.suggestedPerMonthPaise).toBe(600000);
  });

  it('parses bank/card CSV statements (debit/credit and signed amount) and detects duplicates', () => {
    const csv = [
      'Date,Description,Debit,Credit',
      '26/12/2026,"Zepto Groceries",1000.00,',
      '25/12/2026,"Swiggy Refund",,250.50',
      '20/12/2026,"Netflix India",649.00,',
    ].join('\n');

    const rows = parseStatementCsv(csv);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ date: '2026-12-26', merchant: 'Zepto Groceries', amountPaise: 100000, type: 'expense' });
    expect(rows[1]).toMatchObject({ date: '2026-12-25', merchant: 'Swiggy Refund', amountPaise: 25050, type: 'refund' });

    const existing: Transaction[] = [
      {
        id: 'existing-1',
        type: 'expense',
        date: '2026-12-25', // within ±2 days of 2026-12-26
        amountPaise: 100000,
        merchant: 'Zepto',
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const checked = detectDuplicateImports(rows, existing);
    expect(checked[0]?.isDuplicate).toBe(true);
    expect(checked[0]?.matchedTransactionId).toBe('existing-1');
    expect(checked[1]?.isDuplicate).toBe(false);
    expect(checked[2]?.isDuplicate).toBe(false);
  });
});
