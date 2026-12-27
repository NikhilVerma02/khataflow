import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ExpenseTrackerDB,
  createPaymentApp,
  createPaymentSource,
  createTransaction,
  deleteAllData,
  ensureSeeded,
  getMerchantMemory,
  getSettings,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listTransactions,
  resetSeedGuard,
  restoreTransaction,
  setPaymentSourceArchived,
  softDeleteTransaction,
  updatePaymentSource,
  updateSettings,
  updateTransaction,
  upsertCardStatementDueDate,
  listCardStatementMeta,
} from './index';

let testDb: ExpenseTrackerDB;

beforeEach(async () => {
  testDb = new ExpenseTrackerDB(`test-db-${crypto.randomUUID()}`);
  resetSeedGuard(testDb);
  await ensureSeeded(testDb);
});

describe('Dexie data layer & repositories', () => {
  it('seeds starter apps, Cash source, categories, and settings idempotently', async () => {
    await ensureSeeded(testDb); // second call must not duplicate
    const apps = await listPaymentApps({}, testDb);
    const sources = await listPaymentSources({}, testDb);
    const categories = await listCategories({}, testDb);
    const settings = await getSettings(testDb);

    expect(apps.map((a) => a.name)).toContain('PhonePe');
    expect(apps.map((a) => a.name)).toContain('Google Pay');
    expect(apps.map((a) => a.name)).toContain('Kotak UPI');
    expect(sources.map((s) => s.name)).toEqual(['Cash wallet']);
    expect(categories.length).toBeGreaterThanOrEqual(8);
    expect(settings.flatmateName).toBe('Flatmate');
    expect(settings.theme).toBe('system');
  });

  it('creates, updates, and archives credit cards and rejects card numbers in nickname', async () => {
    await expect(
      createPaymentSource(
        { name: '4111 2222 3333 4444', type: 'credit_card', statementDay: 14, dueDay: 2 },
        testDb,
      ),
    ).rejects.toThrow();

    await expect(
      createPaymentSource({ name: 'Missing cycle', type: 'credit_card' }, testDb),
    ).rejects.toThrow();

    const card = await createPaymentSource(
      { name: 'RuPay Coral', type: 'credit_card', statementDay: 14, dueDay: 2 },
      testDb,
    );
    const updated = await updatePaymentSource(
      card.id,
      { name: 'ICICI RuPay', type: 'credit_card', statementDay: 15, dueDay: 5 },
      testDb,
    );
    expect(updated.name).toBe('ICICI RuPay');
    expect(updated.statementDay).toBe(15);

    await setPaymentSourceArchived(card.id, true, testDb);
    const activeOnly = await listPaymentSources({ includeArchived: false }, testDb);
    const withArchived = await listPaymentSources({ includeArchived: true }, testDb);
    expect(activeOnly.some((s) => s.id === card.id)).toBe(false);
    expect(withArchived.some((s) => s.id === card.id && s.archived)).toBe(true);
  });

  it('saves merchant memory and clears my payment app/source when flatmate paid', async () => {
    const app = await createPaymentApp({ name: 'Paytm' }, testDb);
    const card = await createPaymentSource(
      { name: 'Kotak RuPay', type: 'credit_card', statementDay: 14, dueDay: 2 },
      testDb,
    );

    const tx1 = await createTransaction(
      {
        type: 'expense',
        date: '2026-12-20',
        amountPaise: 100000,
        merchant: 'Zepto',
        categoryId: 'cat-groceries',
        paidBy: 'me',
        appId: app.id,
        sourceId: card.id,
        splitMode: 'partial',
        sharedPaise: 60000,
        note: 'Weekly groceries',
      },
      testDb,
    );

    expect(tx1.sharedPaise).toBe(60000);
    const mem = await getMerchantMemory('zepto', testDb);
    expect(mem?.appId).toBe(app.id);
    expect(mem?.sourceId).toBe(card.id);
    expect(mem?.categoryId).toBe('cat-groceries');
    expect(mem?.splitMode).toBe('partial');

    const flatmateTx = await createTransaction(
      {
        type: 'expense',
        date: '2026-12-21',
        amountPaise: 40000,
        merchant: 'BigBasket',
        categoryId: 'cat-groceries',
        paidBy: 'flatmate',
        appId: app.id, // must be stripped
        sourceId: card.id, // must be stripped
        splitMode: 'half',
        sharedPaise: 40000,
        note: '',
      },
      testDb,
    );
    expect(flatmateTx.appId).toBeUndefined();
    expect(flatmateTx.sourceId).toBeUndefined();
  });

  it('supports edit, soft delete, undo restore, statement meta upsert, and deleteAllData', async () => {
    const tx = await createTransaction(
      {
        type: 'expense',
        date: '2026-12-10',
        amountPaise: 50000,
        merchant: 'Flipkart',
        categoryId: 'cat-shopping',
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
        note: '',
      },
      testDb,
    );

    const edited = await updateTransaction(
      tx.id,
      {
        type: 'expense',
        date: '2026-12-10',
        amountPaise: 60000,
        merchant: 'Flipkart',
        categoryId: 'cat-shopping',
        paidBy: 'me',
        splitMode: 'half',
        sharedPaise: 60000,
        note: 'Split gift',
      },
      testDb,
    );
    expect(edited.amountPaise).toBe(60000);
    expect(edited.splitMode).toBe('half');

    await softDeleteTransaction(tx.id, testDb);
    expect(await listTransactions(testDb)).toHaveLength(0);

    await restoreTransaction(tx.id, testDb);
    expect(await listTransactions(testDb)).toHaveLength(1);

    await upsertCardStatementDueDate('card-1', '2026-12', '2027-01-06', testDb);
    await upsertCardStatementDueDate('card-1', '2026-12', '2027-01-08', testDb);
    const metas = await listCardStatementMeta(testDb);
    expect(metas).toHaveLength(1);
    expect(metas[0]?.dueDate).toBe('2027-01-08');

    await updateSettings({ monthlyBudgetPaise: 2500000, flatmateName: 'Rohan', theme: 'dark' }, testDb);
    expect((await getSettings(testDb)).flatmateName).toBe('Rohan');

    await deleteAllData(testDb);
    expect(await listTransactions(testDb)).toHaveLength(0);
    expect((await getSettings(testDb)).flatmateName).toBe('Flatmate');
    expect((await listPaymentApps({}, testDb)).length).toBeGreaterThan(0);
  });
});
