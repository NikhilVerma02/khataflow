import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ExpenseTrackerDB,
  createBackupPayload,
  createPaymentSource,
  createTransaction,
  deleteAllData,
  ensureSeeded,
  isBackupOverdue,
  listPaymentSources,
  listTransactions,
  parseAndValidateBackup,
  resetSeedGuard,
  restoreFromBackup,
} from './index';

let testDb: ExpenseTrackerDB;

beforeEach(async () => {
  testDb = new ExpenseTrackerDB(`backup-test-${crypto.randomUUID()}`);
  resetSeedGuard(testDb);
  await ensureSeeded(testDb);
});

describe('JSON backup & restore', () => {
  it('round-trips cards, transactions, and rejects invalid/corrupted files', async () => {
    const card = await createPaymentSource(
      { name: 'RuPay Coral', type: 'credit_card', statementDay: 14, dueDay: 2 },
      testDb,
    );
    await createTransaction(
      {
        type: 'expense',
        date: '2026-12-10',
        amountPaise: 100000,
        merchant: 'Zepto',
        categoryId: 'cat-groceries',
        paidBy: 'me',
        appId: 'app-gpay',
        sourceId: card.id,
        splitMode: 'partial',
        sharedPaise: 60000,
        note: 'Test note',
      },
      testDb,
    );

    const payload = await createBackupPayload(testDb);
    const json = JSON.stringify(payload);
    const parsed = parseAndValidateBackup(json);

    expect(parsed.version).toBe(1);
    expect(parsed.data.transactions).toHaveLength(1);

    await deleteAllData(testDb);
    expect(await listTransactions(testDb)).toHaveLength(0);

    await restoreFromBackup(parsed, testDb);
    expect(await listTransactions(testDb)).toHaveLength(1);
    expect((await listPaymentSources({}, testDb)).some((s) => s.name === 'RuPay Coral')).toBe(true);

    expect(() => parseAndValidateBackup('not-json')).toThrow();
    expect(() => parseAndValidateBackup('{"app":"Other","version":99}')).toThrow();
  });

  it('triggers 14-day backup reminder accurately', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z');
    // Empty ledger never nags
    expect(isBackupOverdue({ transactionCount: 0, nowMs: now })).toBe(false);
    // Recent backup (10 days ago) -> ok
    expect(
      isBackupOverdue({
        transactionCount: 3,
        lastBackupAt: '2026-12-16T12:00:00.000Z',
        nowMs: now,
      }),
    ).toBe(false);
    // Old backup (15 days ago) -> overdue
    expect(
      isBackupOverdue({
        transactionCount: 3,
        lastBackupAt: '2026-12-11T11:59:59.000Z',
        nowMs: now,
      }),
    ).toBe(true);
    // Never backed up, oldest tx 20 days ago -> overdue
    expect(
      isBackupOverdue({
        transactionCount: 2,
        oldestTransactionCreatedAt: '2026-12-06T12:00:00.000Z',
        nowMs: now,
      }),
    ).toBe(true);
  });
});
