import { z } from 'zod';
import {
  db,
  ensureSeeded,
  markSeeded,
  type ExpenseTrackerDB,
  type MerchantMemory,
  type StoredSettings,
} from './db';
import { SETTINGS_ID } from './seed';
import {
  localDateSchema,
  paidBySchema,
  paiseNonNegativeSchema,
  paisePositiveSchema,
  paymentSourceTypeSchema,
  recurringFrequencySchema,
  splitModeSchema,
  themePreferenceSchema,
  transactionTypeSchema,
  yearMonthSchema,
} from './validation';

export const BACKUP_VERSION = 1;
export const BACKUP_REMINDER_DAYS = 14;

const paymentSourceRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: paymentSourceTypeSchema,
  statementDay: z.number().int().min(1).max(31).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  archived: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const paymentAppRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  archived: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const categoryRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  monthlyLimitPaise: paisePositiveSchema.optional(),
  archived: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const transactionRecordSchema = z.object({
  id: z.string().min(1),
  type: transactionTypeSchema,
  date: localDateSchema,
  amountPaise: paiseNonNegativeSchema,
  merchant: z.string(),
  categoryId: z.string().optional(),
  paidBy: paidBySchema,
  appId: z.string().optional(),
  sourceId: z.string().optional(),
  splitMode: splitModeSchema,
  sharedPaise: paiseNonNegativeSchema,
  statementOverride: yearMonthSchema.optional(),
  refundOf: z.string().optional(),
  splitWithId: z.string().optional(),
  note: z.string(),
  sharedFromPartner: z.boolean().optional(),
  sharedPartnerEmail: z.string().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const cardStatementMetaRecordSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  statementMonth: yearMonthSchema,
  dueDate: localDateSchema,
  updatedAt: z.string().min(1),
});

const storedSettingsSchema = z.object({
  id: z.string().min(1),
  monthlyBudgetPaise: paiseNonNegativeSchema.nullable(),
  flatmateName: z.string().min(1),
  theme: themePreferenceSchema,
  updatedAt: z.string().min(1),
  lastBackupAt: z.string().optional(),
});

const merchantMemorySchema = z.object({
  merchantKey: z.string().min(1),
  merchant: z.string().min(1),
  categoryId: z.string().optional(),
  appId: z.string().optional(),
  sourceId: z.string().optional(),
  paidBy: paidBySchema.optional(),
  splitMode: splitModeSchema.optional(),
  updatedAt: z.string().min(1),
});

const recurringExpenseRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  merchant: z.string().min(1),
  amountPaise: paisePositiveSchema,
  categoryId: z.string().optional(),
  paidBy: paidBySchema,
  appId: z.string().optional(),
  sourceId: z.string().optional(),
  splitMode: splitModeSchema,
  sharedPaise: paiseNonNegativeSchema,
  frequency: recurringFrequencySchema,
  dayOfMonth: z.number().int().min(1).max(31),
  nextDueDate: localDateSchema,
  lastLoggedDate: localDateSchema.optional(),
  note: z.string(),
  active: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const savingsGoalRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  targetPaise: paisePositiveSchema,
  savedPaise: paiseNonNegativeSchema,
  targetDate: localDateSchema.optional(),
  note: z.string(),
  archived: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

const personRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().optional(),
  linkedUserId: z.string().optional(),
  connectionId: z.string().optional(),
  note: z.string(),
  archived: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().optional(),
});

export const backupFileSchema = z.object({
  app: z.literal('KhataFlow'),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string().min(1),
  data: z.object({
    paymentSources: z.array(paymentSourceRecordSchema),
    paymentApps: z.array(paymentAppRecordSchema),
    categories: z.array(categoryRecordSchema),
    transactions: z.array(transactionRecordSchema),
    cardStatementMeta: z.array(cardStatementMetaRecordSchema),
    settings: storedSettingsSchema,
    merchantMemory: z.array(merchantMemorySchema).default([]),
    recurringExpenses: z.array(recurringExpenseRecordSchema).default([]),
    savingsGoals: z.array(savingsGoalRecordSchema).default([]),
    people: z.array(personRecordSchema).default([]),
  }),
});

export type BackupFile = z.infer<typeof backupFileSchema>;

export async function createBackupPayload(
  database: ExpenseTrackerDB = db,
): Promise<BackupFile> {
  await ensureSeeded(database);
  const [
    paymentSources,
    paymentApps,
    categories,
    transactions,
    cardStatementMeta,
    settings,
    merchantMemory,
    recurringExpenses,
    savingsGoals,
    people,
  ] = await Promise.all([
    database.paymentSources.toArray(),
    database.paymentApps.toArray(),
    database.categories.toArray(),
    database.transactions.toArray(),
    database.cardStatementMeta.toArray(),
    database.settings.get(SETTINGS_ID),
    database.merchantMemory.toArray(),
    database.recurringExpenses.toArray(),
    database.savingsGoals.toArray(),
    database.people.toArray(),
  ]);

  if (!settings) {
    throw new Error('App settings could not be loaded for backup.');
  }

  return {
    app: 'KhataFlow',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      paymentSources,
      paymentApps,
      categories,
      transactions,
      cardStatementMeta,
      settings,
      merchantMemory,
      recurringExpenses,
      savingsGoals,
      people,
    },
  };
}

export async function markBackupCompleted(
  database: ExpenseTrackerDB = db,
  timestamp = new Date().toISOString(),
): Promise<void> {
  await ensureSeeded(database);
  const settings = await database.settings.get(SETTINGS_ID);
  if (settings) {
    await database.settings.put({ ...settings, lastBackupAt: timestamp, updatedAt: timestamp });
  }
}

export function parseAndValidateBackup(jsonText: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const result = backupFileSchema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new Error(
      first
        ? `Invalid backup file (${first.path.join('.') || 'root'}): ${first.message}`
        : 'Backup file format is invalid or unsupported.',
    );
  }
  return result.data;
}

export async function restoreFromBackup(
  backup: BackupFile,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const validated = backupFileSchema.parse(backup);
  const { data } = validated;
  const restoredSettings: StoredSettings = {
    ...data.settings,
    id: SETTINGS_ID,
  };
  const restoredMemory: MerchantMemory[] = data.merchantMemory;

  await database.transaction(
    'rw',
    [
      database.paymentSources,
      database.paymentApps,
      database.categories,
      database.transactions,
      database.cardStatementMeta,
      database.settings,
      database.merchantMemory,
      database.recurringExpenses,
      database.savingsGoals,
      database.people,
    ],
    async () => {
      await Promise.all([
        database.paymentSources.clear(),
        database.paymentApps.clear(),
        database.categories.clear(),
        database.transactions.clear(),
        database.cardStatementMeta.clear(),
        database.settings.clear(),
        database.merchantMemory.clear(),
        database.recurringExpenses.clear(),
        database.savingsGoals.clear(),
        database.people.clear(),
      ]);

      if (data.paymentSources.length > 0) {
        await database.paymentSources.bulkPut(data.paymentSources);
      }
      if (data.paymentApps.length > 0) {
        await database.paymentApps.bulkPut(data.paymentApps);
      }
      if (data.categories.length > 0) {
        await database.categories.bulkPut(data.categories);
      }
      if (data.transactions.length > 0) {
        await database.transactions.bulkPut(data.transactions);
      }
      if (data.cardStatementMeta.length > 0) {
        await database.cardStatementMeta.bulkPut(data.cardStatementMeta);
      }
      await database.settings.put(restoredSettings);
      if (restoredMemory.length > 0) {
        await database.merchantMemory.bulkPut(restoredMemory);
      }
      if (data.recurringExpenses.length > 0) {
        await database.recurringExpenses.bulkPut(data.recurringExpenses);
      }
      if (data.savingsGoals.length > 0) {
        await database.savingsGoals.bulkPut(data.savingsGoals);
      }
      if (data.people.length > 0) {
        await database.people.bulkPut(data.people);
      }
    },
  );

  markSeeded(database);
}

/**
 * Returns true if the user has transactions and hasn't backed up in more than 14 days.
 */
export function isBackupOverdue(input: {
  lastBackupAt?: string;
  oldestTransactionCreatedAt?: string;
  transactionCount: number;
  nowMs?: number;
}): boolean {
  if (input.transactionCount === 0) return false;
  const nowMs = input.nowMs ?? Date.now();
  const thresholdMs = BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;

  if (input.lastBackupAt) {
    const lastMs = Date.parse(input.lastBackupAt);
    if (Number.isNaN(lastMs)) return true;
    return nowMs - lastMs > thresholdMs;
  }

  if (input.oldestTransactionCreatedAt) {
    const firstMs = Date.parse(input.oldestTransactionCreatedAt);
    if (!Number.isNaN(firstMs)) {
      return nowMs - firstMs > thresholdMs;
    }
  }

  return false;
}

export function triggerFileDownload(content: Blob | string, filename: string, mimeType: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
