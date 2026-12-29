import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_PERSON_ID,
  type CardStatementMeta,
  type Category,
  type EmiPlan,
  type Group,
  type GroupEntry,
  type PaidBy,
  type PaymentApp,
  type PaymentSource,
  type Person,
  type ReceiptAttachment,
  type RecurringExpense,
  type SavingsGoal,
  type Settings,
  type SplitActivityItem,
  type SplitMode,
  type Transaction,
  type WishlistCooldown,
} from '../domain';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PAYMENT_APPS,
  DEFAULT_PAYMENT_SOURCES,
  DEFAULT_SETTINGS,
  SETTINGS_ID,
} from './seed';

export interface StoredSettings extends Settings {
  id: string;
  updatedAt: string;
  lastBackupAt?: string;
}

export interface MerchantMemory {
  merchantKey: string;
  merchant: string;
  categoryId?: string;
  appId?: string;
  sourceId?: string;
  paidBy?: PaidBy;
  splitMode?: SplitMode;
  updatedAt: string;
}

export class ExpenseTrackerDB extends Dexie {
  paymentSources!: Table<PaymentSource, string>;
  paymentApps!: Table<PaymentApp, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  cardStatementMeta!: Table<CardStatementMeta, string>;
  settings!: Table<StoredSettings, string>;
  merchantMemory!: Table<MerchantMemory, string>;
  recurringExpenses!: Table<RecurringExpense, string>;
  savingsGoals!: Table<SavingsGoal, string>;
  people!: Table<Person, string>;
  groups!: Table<Group, string>;
  groupEntries!: Table<GroupEntry, string>;
  receiptAttachments!: Table<ReceiptAttachment, string>;
  splitActivity!: Table<SplitActivityItem, string>;
  emiPlans!: Table<EmiPlan, string>;
  wishlistCooldowns!: Table<WishlistCooldown, string>;

  constructor(name = 'expense-tracker-db') {
    super(name);
    this.version(1).stores({
      paymentSources: 'id, type, archived, updatedAt, deletedAt',
      paymentApps: 'id, archived, updatedAt, deletedAt',
      categories: 'id, archived, updatedAt, deletedAt',
      transactions: 'id, type, date, paidBy, categoryId, appId, sourceId, refundOf, updatedAt, deletedAt',
      cardStatementMeta: 'id, &[sourceId+statementMonth], sourceId, statementMonth, updatedAt',
      settings: 'id',
      merchantMemory: 'merchantKey, updatedAt',
    });
    // Version 2: add recurringExpenses table without modifying or losing v1 data
    this.version(2).stores({
      recurringExpenses: 'id, active, nextDueDate, updatedAt, deletedAt',
    });
    // Version 3: add savingsGoals table without modifying or losing v1/v2 data
    this.version(3).stores({
      savingsGoals: 'id, archived, updatedAt, deletedAt',
    });
    // Version 4: add people table for multi-person split selection
    this.version(4).stores({
      people: 'id, archived, updatedAt, deletedAt',
    });
    // Version 5: additive schema bump for optional receive UPI ID / QR & scheduled reminder prefs
    // (no index change needed; existing v1-v4 records remain completely untouched)
    this.version(5).stores({
      people: 'id, archived, updatedAt, deletedAt',
    });
    // Version 6: additive Phase 11 & 13 tables (groups, entries, receipts, activity, EMI, cooldowns)
    this.version(6).stores({
      groups: 'id, archived, updatedAt, deletedAt',
      groupEntries: 'id, groupId, date, paidByMemberId, updatedAt, deletedAt',
      receiptAttachments: 'id, targetId, createdAt',
      splitActivity: 'id, targetId, createdAt',
      emiPlans: 'id, active, updatedAt, deletedAt',
      wishlistCooldowns: 'id, status, unlockAt, updatedAt, deletedAt',
    });
  }
}

export const db = new ExpenseTrackerDB();

const seedPromises = new WeakMap<ExpenseTrackerDB, Promise<void>>();
const seededDatabases = new WeakSet<ExpenseTrackerDB>();

/**
 * Idempotently seeds starter apps, Cash source, starter categories, and default settings.
 * Safe to invoke multiple times (e.g. React StrictMode). Returns immediately once seeded
 * so read-only Dexie liveQuery observers never open an unnecessary rw transaction.
 */
export function ensureSeeded(database: ExpenseTrackerDB = db): Promise<void> {
  if (seededDatabases.has(database)) {
    return Promise.resolve();
  }
  const existing = seedPromises.get(database);
  if (existing) {
    return existing;
  }

  const run = database
    .transaction(
      'rw',
      [
        database.paymentApps,
        database.paymentSources,
        database.categories,
        database.settings,
        database.people,
      ],
      async () => {
        let settingsRow = await database.settings.get(SETTINGS_ID);
        if (!settingsRow) {
          settingsRow = {
            id: SETTINGS_ID,
            ...DEFAULT_SETTINGS,
            updatedAt: new Date().toISOString(),
          };
          await database.settings.put(settingsRow);
        }

        const appCount = await database.paymentApps.count();
        if (appCount === 0) {
          await database.paymentApps.bulkPut(DEFAULT_PAYMENT_APPS);
        }

        const sourceCount = await database.paymentSources.count();
        if (sourceCount === 0) {
          await database.paymentSources.bulkPut(DEFAULT_PAYMENT_SOURCES);
        }

        const categoryCount = await database.categories.count();
        if (categoryCount === 0) {
          await database.categories.bulkPut(DEFAULT_CATEGORIES);
        }

        const peopleCount = await database.people.count();
        if (peopleCount === 0) {
          const ts = new Date().toISOString();
          await database.people.put({
            id: DEFAULT_PERSON_ID,
            name: settingsRow.flatmateName || 'Flatmate',
            note: 'Default split partner',
            archived: false,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      },
    )
    .then(() => {
      seededDatabases.add(database);
    });

  seedPromises.set(database, run);
  run.catch(() => {
    seedPromises.delete(database);
  });
  return run;
}

export function markSeeded(database: ExpenseTrackerDB = db): void {
  seededDatabases.add(database);
  seedPromises.delete(database);
}

export function resetSeedGuard(database: ExpenseTrackerDB = db): void {
  seededDatabases.delete(database);
  seedPromises.delete(database);
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
