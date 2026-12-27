import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ExpenseTrackerDB,
  createRecurringExpense,
  ensureSeeded,
  listRecurringExpenses,
  listTransactions,
  logRecurringExpenseNow,
  resetSeedGuard,
  skipRecurringOccurrence,
  softDeleteRecurringExpense,
} from './index';

let testDb: ExpenseTrackerDB;

beforeEach(async () => {
  testDb = new ExpenseTrackerDB(`recurring-test-${crypto.randomUUID()}`);
  resetSeedGuard(testDb);
  await ensureSeeded(testDb);
});

describe('recurring expenses repository', () => {
  it('creates, logs atomically into transactions, advances due date, skips, and deletes', async () => {
    const rule = await createRecurringExpense(
      {
        name: 'Flat Rent',
        merchant: 'Landlord',
        amountPaise: 1800000,
        categoryId: 'cat-rent',
        paidBy: 'me',
        appId: 'app-kotak-upi',
        sourceId: 'src-cash',
        splitMode: 'half',
        sharedPaise: 1800000,
        frequency: 'monthly',
        dayOfMonth: 31,
        nextDueDate: '2026-01-31',
        note: 'Monthly rent',
        active: true,
      },
      testDb,
    );

    const logged = await logRecurringExpenseNow(rule.id, testDb);
    expect(logged.transaction.date).toBe('2026-01-31');
    expect(logged.transaction.amountPaise).toBe(1800000);
    expect(logged.transaction.sharedPaise).toBe(1800000);
    expect(logged.rule.lastLoggedDate).toBe('2026-01-31');
    expect(logged.rule.nextDueDate).toBe('2026-02-28'); // Feb clamped!

    const txs = await listTransactions(testDb);
    expect(txs).toHaveLength(1);

    const skipped = await skipRecurringOccurrence(rule.id, testDb);
    expect(skipped.nextDueDate).toBe('2026-03-31'); // snaps back to 31!
    expect(await listTransactions(testDb)).toHaveLength(1); // skip does not log a tx

    await softDeleteRecurringExpense(rule.id, testDb);
    expect(await listRecurringExpenses(testDb)).toHaveLength(0);
  });
});
