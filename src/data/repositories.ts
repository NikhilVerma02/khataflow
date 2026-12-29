import {
  advanceDueDate,
  resolveSharedPaise,
  type CardStatementMeta,
  type Category,
  type LocalDate,
  type PaymentApp,
  type PaymentSource,
  type Person,
  type RecurringExpense,
  type SavingsGoal,
  type Transaction,
  type YearMonth,
} from '../domain';
import {
  db,
  ensureSeeded,
  resetSeedGuard,
  type ExpenseTrackerDB,
  type MerchantMemory,
  type StoredSettings,
} from './db';
import { DEFAULT_SETTINGS, SETTINGS_ID, STARTER_MERCHANTS } from './seed';
import { notifyLocalDataChanged } from './events';
import {
  categoryInputSchema,
  localDateSchema,
  paymentAppInputSchema,
  paymentSourceInputSchema,
  personInputSchema,
  recurringExpenseInputSchema,
  savingsGoalInputSchema,
  settingsInputSchema,
  transactionInputSchema,
  yearMonthSchema,
  type CategoryInput,
  type PaymentAppInput,
  type PaymentSourceInput,
  type PersonInput,
  type RecurringExpenseInput,
  type SavingsGoalInput,
  type SettingsInput,
  type TransactionInput,
} from './validation';

function nowISO(): string {
  return new Date().toISOString();
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function merchantKeyOf(merchant: string): string {
  return merchant.trim().toLowerCase();
}

function isActive<T extends { deletedAt?: string }>(item: T): boolean {
  return !item.deletedAt;
}

export async function getSettings(database: ExpenseTrackerDB = db): Promise<StoredSettings> {
  await ensureSeeded(database);
  const row = await database.settings.get(SETTINGS_ID);
  if (row) return row;
  const fallback: StoredSettings = {
    id: SETTINGS_ID,
    ...DEFAULT_SETTINGS,
    updatedAt: nowISO(),
  };
  await database.settings.put(fallback);
  return fallback;
}

export async function updateSettings(
  patch: Partial<SettingsInput>,
  database: ExpenseTrackerDB = db,
): Promise<StoredSettings> {
  const current = await getSettings(database);
  const parsed = settingsInputSchema.parse({
    monthlyBudgetPaise:
      patch.monthlyBudgetPaise !== undefined ? patch.monthlyBudgetPaise : current.monthlyBudgetPaise,
    flatmateName: patch.flatmateName !== undefined ? patch.flatmateName : current.flatmateName,
    theme: patch.theme !== undefined ? patch.theme : current.theme,
    upiId: patch.upiId !== undefined ? patch.upiId : current.upiId,
    upiQrDataUrl: patch.upiQrDataUrl !== undefined ? patch.upiQrDataUrl : current.upiQrDataUrl,
    scheduledReminders:
      patch.scheduledReminders !== undefined
        ? patch.scheduledReminders
        : current.scheduledReminders,
    budgetCycleStartDay:
      patch.budgetCycleStartDay !== undefined
        ? patch.budgetCycleStartDay
        : current.budgetCycleStartDay,
    reserveUpcomingBills:
      patch.reserveUpcomingBills !== undefined
        ? patch.reserveUpcomingBills
        : current.reserveUpcomingBills,
  });
  const next: StoredSettings = {
    ...current,
    ...parsed,
    monthlyBudgetPaise: parsed.monthlyBudgetPaise === 0 ? null : parsed.monthlyBudgetPaise,
    upiId: parsed.upiId ? parsed.upiId : undefined,
    upiQrDataUrl: parsed.upiQrDataUrl ? parsed.upiQrDataUrl : undefined,
    updatedAt: nowISO(),
  };
  await database.settings.put(next);
  if (database === db) notifyLocalDataChanged();
  return next;
}

export async function listPaymentSources(
  options: { includeArchived?: boolean } = {},
  database: ExpenseTrackerDB = db,
): Promise<PaymentSource[]> {
  await ensureSeeded(database);
  const rows = await database.paymentSources.toArray();
  return rows
    .filter((row) => isActive(row) && (options.includeArchived ? true : !row.archived))
    .sort((a, b) => {
      if (a.type !== b.type) {
        const order = { credit_card: 0, bank: 1, cash: 2 } as const;
        return order[a.type] - order[b.type];
      }
      return a.name.localeCompare(b.name);
    });
}

export async function createPaymentSource(
  input: PaymentSourceInput,
  database: ExpenseTrackerDB = db,
): Promise<PaymentSource> {
  await ensureSeeded(database);
  const parsed = paymentSourceInputSchema.parse(input);
  const timestamp = nowISO();
  const source: PaymentSource = {
    id: makeId(),
    name: parsed.name,
    type: parsed.type,
    statementDay: parsed.type === 'credit_card' ? parsed.statementDay : undefined,
    dueDay: parsed.type === 'credit_card' ? parsed.dueDay : undefined,
    openingBalancePaise: parsed.openingBalancePaise,
    creditLimitPaise: parsed.type === 'credit_card' ? parsed.creditLimitPaise : undefined,
    annualFeeWaiverPaise: parsed.type === 'credit_card' ? parsed.annualFeeWaiverPaise : undefined,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.paymentSources.put(source);
  return source;
}

export async function updatePaymentSource(
  id: string,
  input: PaymentSourceInput,
  database: ExpenseTrackerDB = db,
): Promise<PaymentSource> {
  await ensureSeeded(database);
  const existing = await database.paymentSources.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Payment source not found.');
  }
  const parsed = paymentSourceInputSchema.parse(input);
  const updated: PaymentSource = {
    ...existing,
    name: parsed.name,
    type: parsed.type,
    statementDay: parsed.type === 'credit_card' ? parsed.statementDay : undefined,
    dueDay: parsed.type === 'credit_card' ? parsed.dueDay : undefined,
    openingBalancePaise:
      parsed.openingBalancePaise !== undefined
        ? parsed.openingBalancePaise
        : existing.openingBalancePaise,
    creditLimitPaise:
      parsed.type === 'credit_card'
        ? parsed.creditLimitPaise !== undefined
          ? parsed.creditLimitPaise
          : existing.creditLimitPaise
        : undefined,
    annualFeeWaiverPaise:
      parsed.type === 'credit_card'
        ? parsed.annualFeeWaiverPaise !== undefined
          ? parsed.annualFeeWaiverPaise
          : existing.annualFeeWaiverPaise
        : undefined,
    updatedAt: nowISO(),
  };
  await database.paymentSources.put(updated);
  return updated;
}

export async function setPaymentSourceArchived(
  id: string,
  archived: boolean,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.paymentSources.get(id);
  if (!existing || !isActive(existing)) return;
  await database.paymentSources.put({ ...existing, archived, updatedAt: nowISO() });
}

export async function listPaymentApps(
  options: { includeArchived?: boolean } = {},
  database: ExpenseTrackerDB = db,
): Promise<PaymentApp[]> {
  await ensureSeeded(database);
  const rows = await database.paymentApps.toArray();
  return rows
    .filter((row) => isActive(row) && (options.includeArchived ? true : !row.archived))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createPaymentApp(
  input: PaymentAppInput,
  database: ExpenseTrackerDB = db,
): Promise<PaymentApp> {
  await ensureSeeded(database);
  const parsed = paymentAppInputSchema.parse(input);
  const timestamp = nowISO();
  const app: PaymentApp = {
    id: makeId(),
    name: parsed.name,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.paymentApps.put(app);
  return app;
}

export async function updatePaymentApp(
  id: string,
  input: PaymentAppInput,
  database: ExpenseTrackerDB = db,
): Promise<PaymentApp> {
  await ensureSeeded(database);
  const existing = await database.paymentApps.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Payment app not found.');
  }
  const parsed = paymentAppInputSchema.parse(input);
  const updated: PaymentApp = { ...existing, name: parsed.name, updatedAt: nowISO() };
  await database.paymentApps.put(updated);
  return updated;
}

export async function setPaymentAppArchived(
  id: string,
  archived: boolean,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.paymentApps.get(id);
  if (!existing || !isActive(existing)) return;
  await database.paymentApps.put({ ...existing, archived, updatedAt: nowISO() });
}

export async function listCategories(
  options: { includeArchived?: boolean } = {},
  database: ExpenseTrackerDB = db,
): Promise<Category[]> {
  await ensureSeeded(database);
  const rows = await database.categories.toArray();
  return rows
    .filter((row) => isActive(row) && (options.includeArchived ? true : !row.archived))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createCategory(
  input: CategoryInput,
  database: ExpenseTrackerDB = db,
): Promise<Category> {
  await ensureSeeded(database);
  const parsed = categoryInputSchema.parse(input);
  const timestamp = nowISO();
  const category: Category = {
    id: makeId(),
    name: parsed.name,
    monthlyLimitPaise: parsed.monthlyLimitPaise,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.categories.put(category);
  return category;
}

export async function updateCategory(
  id: string,
  input: CategoryInput,
  database: ExpenseTrackerDB = db,
): Promise<Category> {
  await ensureSeeded(database);
  const existing = await database.categories.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Category not found.');
  }
  const parsed = categoryInputSchema.parse(input);
  const updated: Category = {
    ...existing,
    name: parsed.name,
    monthlyLimitPaise: parsed.monthlyLimitPaise,
    updatedAt: nowISO(),
  };
  await database.categories.put(updated);
  return updated;
}

export async function setCategoryArchived(
  id: string,
  archived: boolean,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.categories.get(id);
  if (!existing || !isActive(existing)) return;
  await database.categories.put({ ...existing, archived, updatedAt: nowISO() });
}

function normalizeTransactionFields(parsed: TransactionInput): {
  merchant: string;
  categoryId?: string;
  appId?: string;
  sourceId?: string;
  splitMode: Transaction['splitMode'];
  sharedPaise: number;
  statementOverride?: YearMonth;
  refundOf?: string;
} {
  if (parsed.type === 'settlement') {
    return {
      merchant: parsed.merchant || 'Settlement',
      categoryId: undefined,
      appId: undefined,
      sourceId: undefined,
      splitMode: 'only_mine',
      sharedPaise: 0,
      statementOverride: undefined,
      refundOf: undefined,
    };
  }

  if (parsed.type === 'transfer') {
    return {
      merchant: parsed.merchant || 'Card bill payment',
      categoryId: undefined,
      appId: parsed.appId || undefined,
      sourceId: parsed.sourceId || undefined,
      splitMode: 'only_mine',
      sharedPaise: 0,
      statementOverride: undefined,
      refundOf: undefined,
    };
  }

  const sharedPaise = resolveSharedPaise(parsed.amountPaise, parsed.splitMode, parsed.sharedPaise);
  const hideMyPayment = parsed.paidBy === 'flatmate';

  return {
    merchant: parsed.merchant,
    categoryId: parsed.categoryId || undefined,
    appId: hideMyPayment ? undefined : parsed.appId || undefined,
    sourceId: hideMyPayment ? undefined : parsed.sourceId || undefined,
    splitMode: parsed.splitMode,
    sharedPaise,
    statementOverride: hideMyPayment ? undefined : parsed.statementOverride || undefined,
    refundOf: parsed.type === 'refund' ? parsed.refundOf || undefined : undefined,
  };
}

async function saveMerchantMemory(
  tx: Transaction,
  database: ExpenseTrackerDB,
): Promise<void> {
  if (tx.type !== 'expense' && tx.type !== 'refund') return;
  const key = merchantKeyOf(tx.merchant);
  if (!key) return;
  const memory: MerchantMemory = {
    merchantKey: key,
    merchant: tx.merchant,
    categoryId: tx.categoryId,
    appId: tx.paidBy === 'me' ? tx.appId : undefined,
    sourceId: tx.paidBy === 'me' ? tx.sourceId : undefined,
    paidBy: tx.paidBy,
    splitMode: tx.splitMode,
    updatedAt: tx.updatedAt,
  };
  await database.merchantMemory.put(memory);
}

export async function listTransactions(database: ExpenseTrackerDB = db): Promise<Transaction[]> {
  await ensureSeeded(database);
  const rows = await database.transactions.toArray();
  return rows.filter(isActive).sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export async function getTransactionById(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<Transaction | undefined> {
  await ensureSeeded(database);
  const row = await database.transactions.get(id);
  if (!row || !isActive(row)) return undefined;
  return row;
}

export async function createTransaction(
  input: TransactionInput,
  database: ExpenseTrackerDB = db,
): Promise<Transaction> {
  await ensureSeeded(database);
  const parsed = transactionInputSchema.parse(input);
  const normalized = normalizeTransactionFields(parsed);
  const timestamp = nowISO();

  const tx: Transaction = {
    id: makeId(),
    type: parsed.type,
    date: parsed.date,
    amountPaise: parsed.amountPaise,
    merchant: normalized.merchant,
    categoryId: normalized.categoryId,
    paidBy: parsed.type === 'transfer' ? 'me' : parsed.paidBy,
    appId: normalized.appId,
    sourceId: normalized.sourceId,
    splitMode: normalized.splitMode,
    sharedPaise: normalized.sharedPaise,
    friendSharePaise:
      parsed.friendSharePaise !== undefined
        ? Math.min(parsed.amountPaise, parsed.friendSharePaise)
        : undefined,
    statementOverride: normalized.statementOverride,
    refundOf: normalized.refundOf,
    splitWithId:
      parsed.type === 'settlement' ||
      parsed.splitMode !== 'only_mine' ||
      parsed.paidBy === 'flatmate'
        ? parsed.splitWithId || undefined
        : undefined,
    paysStatementSourceId: parsed.paysStatementSourceId || undefined,
    paysStatementMonth: parsed.paysStatementMonth || undefined,
    originalCurrency: parsed.originalCurrency || undefined,
    originalAmountMinor: parsed.originalAmountMinor,
    fxRateNote: parsed.fxRateNote || undefined,
    tags: parsed.tags && parsed.tags.length > 0 ? parsed.tags : undefined,
    reimbursementStatus: parsed.reimbursementStatus,
    note: parsed.note,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await database.transaction('rw', [database.transactions, database.merchantMemory], async () => {
    await database.transactions.put(tx);
    await saveMerchantMemory(tx, database);
  });

  if (database === db) notifyLocalDataChanged();
  return tx;
}

export async function updateTransaction(
  id: string,
  input: TransactionInput,
  database: ExpenseTrackerDB = db,
): Promise<Transaction> {
  await ensureSeeded(database);
  const existing = await database.transactions.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Transaction not found.');
  }

  const parsed = transactionInputSchema.parse(input);
  const normalized = normalizeTransactionFields(parsed);
  const timestamp = nowISO();

  const updated: Transaction = {
    ...existing,
    type: parsed.type,
    date: parsed.date,
    amountPaise: parsed.amountPaise,
    merchant: normalized.merchant,
    categoryId: normalized.categoryId,
    paidBy: parsed.type === 'transfer' ? 'me' : parsed.paidBy,
    appId: normalized.appId,
    sourceId: normalized.sourceId,
    splitMode: normalized.splitMode,
    sharedPaise: normalized.sharedPaise,
    friendSharePaise:
      parsed.friendSharePaise !== undefined
        ? Math.min(parsed.amountPaise, parsed.friendSharePaise)
        : undefined,
    statementOverride: normalized.statementOverride,
    refundOf: normalized.refundOf,
    splitWithId:
      parsed.type === 'settlement' ||
      parsed.splitMode !== 'only_mine' ||
      parsed.paidBy === 'flatmate'
        ? parsed.splitWithId || undefined
        : undefined,
    paysStatementSourceId: parsed.paysStatementSourceId || undefined,
    paysStatementMonth: parsed.paysStatementMonth || undefined,
    originalCurrency: parsed.originalCurrency || undefined,
    originalAmountMinor: parsed.originalAmountMinor,
    fxRateNote: parsed.fxRateNote || undefined,
    tags: parsed.tags && parsed.tags.length > 0 ? parsed.tags : undefined,
    reimbursementStatus: parsed.reimbursementStatus,
    note: parsed.note,
    updatedAt: timestamp,
  };

  await database.transaction('rw', [database.transactions, database.merchantMemory], async () => {
    await database.transactions.put(updated);
    await saveMerchantMemory(updated, database);
  });

  if (database === db) notifyLocalDataChanged();
  return updated;
}

export async function softDeleteTransaction(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<Transaction | undefined> {
  await ensureSeeded(database);
  const existing = await database.transactions.get(id);
  if (!existing || !isActive(existing)) return undefined;
  const timestamp = nowISO();
  const deleted: Transaction = { ...existing, deletedAt: timestamp, updatedAt: timestamp };
  await database.transactions.put(deleted);
  if (database === db) notifyLocalDataChanged();
  return deleted;
}

export async function restoreTransaction(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<Transaction | undefined> {
  await ensureSeeded(database);
  const existing = await database.transactions.get(id);
  if (!existing) return undefined;
  const restored: Transaction = {
    ...existing,
    deletedAt: undefined,
    updatedAt: nowISO(),
  };
  await database.transactions.put(restored);
  if (database === db) notifyLocalDataChanged();
  return restored;
}

export async function getMerchantMemory(
  merchant: string,
  database: ExpenseTrackerDB = db,
): Promise<MerchantMemory | undefined> {
  await ensureSeeded(database);
  const key = merchantKeyOf(merchant);
  if (!key) return undefined;
  return database.merchantMemory.get(key);
}

export async function listMerchantSuggestions(
  database: ExpenseTrackerDB = db,
): Promise<string[]> {
  await ensureSeeded(database);
  const memories = await database.merchantMemory.orderBy('updatedAt').reverse().toArray();
  const seen = new Set<string>();
  const result: string[] = [];

  for (const m of memories) {
    const key = merchantKeyOf(m.merchant);
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(m.merchant);
    }
  }
  for (const starter of STARTER_MERCHANTS) {
    const key = merchantKeyOf(starter);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(starter);
    }
  }
  return result;
}

export async function listCardStatementMeta(
  database: ExpenseTrackerDB = db,
): Promise<CardStatementMeta[]> {
  await ensureSeeded(database);
  return database.cardStatementMeta.toArray();
}

export async function upsertCardStatementDueDate(
  sourceId: string,
  statementMonth: YearMonth,
  dueDate: LocalDate,
  database: ExpenseTrackerDB = db,
): Promise<CardStatementMeta> {
  await ensureSeeded(database);
  yearMonthSchema.parse(statementMonth);
  localDateSchema.parse(dueDate);
  const existing = await database.cardStatementMeta
    .where('[sourceId+statementMonth]')
    .equals([sourceId, statementMonth])
    .first();
  const meta: CardStatementMeta = {
    id: existing?.id ?? makeId(),
    sourceId,
    statementMonth,
    dueDate,
    updatedAt: nowISO(),
  };
  await database.cardStatementMeta.put(meta);
  return meta;
}

export async function listRecurringExpenses(
  database: ExpenseTrackerDB = db,
): Promise<RecurringExpense[]> {
  await ensureSeeded(database);
  const rows = await database.recurringExpenses.toArray();
  return rows.filter(isActive).sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.nextDueDate !== b.nextDueDate) return a.nextDueDate.localeCompare(b.nextDueDate);
    return a.name.localeCompare(b.name);
  });
}

export async function createRecurringExpense(
  input: RecurringExpenseInput,
  database: ExpenseTrackerDB = db,
): Promise<RecurringExpense> {
  await ensureSeeded(database);
  const parsed = recurringExpenseInputSchema.parse(input);
  const sharedPaise = resolveSharedPaise(parsed.amountPaise, parsed.splitMode, parsed.sharedPaise);
  const hidePayment = parsed.paidBy === 'flatmate';
  const timestamp = nowISO();

  const rule: RecurringExpense = {
    id: makeId(),
    name: parsed.name,
    merchant: parsed.merchant,
    amountPaise: parsed.amountPaise,
    categoryId: parsed.categoryId || undefined,
    paidBy: parsed.paidBy,
    appId: hidePayment ? undefined : parsed.appId || undefined,
    sourceId: hidePayment ? undefined : parsed.sourceId || undefined,
    splitMode: parsed.splitMode,
    sharedPaise,
    frequency: parsed.frequency,
    dayOfMonth: parsed.dayOfMonth,
    nextDueDate: parsed.nextDueDate,
    note: parsed.note,
    active: parsed.active,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.recurringExpenses.put(rule);
  return rule;
}

export async function updateRecurringExpense(
  id: string,
  input: RecurringExpenseInput,
  database: ExpenseTrackerDB = db,
): Promise<RecurringExpense> {
  await ensureSeeded(database);
  const existing = await database.recurringExpenses.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Recurring expense not found.');
  }
  const parsed = recurringExpenseInputSchema.parse(input);
  const sharedPaise = resolveSharedPaise(parsed.amountPaise, parsed.splitMode, parsed.sharedPaise);
  const hidePayment = parsed.paidBy === 'flatmate';

  const updated: RecurringExpense = {
    ...existing,
    name: parsed.name,
    merchant: parsed.merchant,
    amountPaise: parsed.amountPaise,
    categoryId: parsed.categoryId || undefined,
    paidBy: parsed.paidBy,
    appId: hidePayment ? undefined : parsed.appId || undefined,
    sourceId: hidePayment ? undefined : parsed.sourceId || undefined,
    splitMode: parsed.splitMode,
    sharedPaise,
    frequency: parsed.frequency,
    dayOfMonth: parsed.dayOfMonth,
    nextDueDate: parsed.nextDueDate,
    note: parsed.note,
    active: parsed.active,
    updatedAt: nowISO(),
  };
  await database.recurringExpenses.put(updated);
  return updated;
}

export async function setRecurringActive(
  id: string,
  active: boolean,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.recurringExpenses.get(id);
  if (!existing || !isActive(existing)) return;
  await database.recurringExpenses.put({ ...existing, active, updatedAt: nowISO() });
}

export async function softDeleteRecurringExpense(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.recurringExpenses.get(id);
  if (!existing || !isActive(existing)) return;
  const timestamp = nowISO();
  await database.recurringExpenses.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp });
}

/**
 * Atomically logs the due occurrence as a real Transaction (dated rule.nextDueDate)
 * and advances nextDueDate by one interval.
 */
export async function logRecurringExpenseNow(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<{ transaction: Transaction; rule: RecurringExpense }> {
  await ensureSeeded(database);
  const timestamp = nowISO();

  return database.transaction(
    'rw',
    [database.recurringExpenses, database.transactions],
    async () => {
      const rule = await database.recurringExpenses.get(id);
      if (!rule || !isActive(rule)) {
        throw new Error('Recurring expense not found.');
      }
      const tx: Transaction = {
        id: makeId(),
        type: 'expense',
        date: rule.nextDueDate,
        amountPaise: rule.amountPaise,
        merchant: rule.merchant,
        categoryId: rule.categoryId,
        paidBy: rule.paidBy,
        appId: rule.paidBy === 'flatmate' ? undefined : rule.appId,
        sourceId: rule.paidBy === 'flatmate' ? undefined : rule.sourceId,
        splitMode: rule.splitMode,
        sharedPaise: rule.sharedPaise,
        note: rule.note || `Recurring: ${rule.name}`,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const updatedRule: RecurringExpense = {
        ...rule,
        lastLoggedDate: rule.nextDueDate,
        nextDueDate: advanceDueDate(rule.nextDueDate, rule.frequency, rule.dayOfMonth),
        updatedAt: timestamp,
      };
      await database.transactions.put(tx);
      await database.recurringExpenses.put(updatedRule);
      return { transaction: tx, rule: updatedRule };
    },
  );
}

/**
 * Skips the current occurrence by advancing nextDueDate without creating a transaction.
 */
export async function skipRecurringOccurrence(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<RecurringExpense> {
  await ensureSeeded(database);
  const rule = await database.recurringExpenses.get(id);
  if (!rule || !isActive(rule)) {
    throw new Error('Recurring expense not found.');
  }
  const updated: RecurringExpense = {
    ...rule,
    nextDueDate: advanceDueDate(rule.nextDueDate, rule.frequency, rule.dayOfMonth),
    updatedAt: nowISO(),
  };
  await database.recurringExpenses.put(updated);
  return updated;
}

export async function listSavingsGoals(
  options: { includeArchived?: boolean } = {},
  database: ExpenseTrackerDB = db,
): Promise<SavingsGoal[]> {
  await ensureSeeded(database);
  const rows = await database.savingsGoals.toArray();
  return rows
    .filter((r) => isActive(r) && (options.includeArchived ? true : !r.archived))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSavingsGoal(
  input: SavingsGoalInput,
  database: ExpenseTrackerDB = db,
): Promise<SavingsGoal> {
  await ensureSeeded(database);
  const parsed = savingsGoalInputSchema.parse(input);
  const timestamp = nowISO();
  const goal: SavingsGoal = {
    id: makeId(),
    name: parsed.name,
    targetPaise: parsed.targetPaise,
    savedPaise: parsed.savedPaise,
    targetDate: parsed.targetDate,
    note: parsed.note,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.savingsGoals.put(goal);
  return goal;
}

export async function updateSavingsGoal(
  id: string,
  input: SavingsGoalInput,
  database: ExpenseTrackerDB = db,
): Promise<SavingsGoal> {
  await ensureSeeded(database);
  const existing = await database.savingsGoals.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Savings goal not found.');
  }
  const parsed = savingsGoalInputSchema.parse(input);
  const updated: SavingsGoal = {
    ...existing,
    name: parsed.name,
    targetPaise: parsed.targetPaise,
    savedPaise: parsed.savedPaise,
    targetDate: parsed.targetDate,
    note: parsed.note,
    updatedAt: nowISO(),
  };
  await database.savingsGoals.put(updated);
  return updated;
}

export async function contributeToSavingsGoal(
  id: string,
  deltaPaise: number,
  database: ExpenseTrackerDB = db,
): Promise<SavingsGoal> {
  await ensureSeeded(database);
  const existing = await database.savingsGoals.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Savings goal not found.');
  }
  const nextSaved = Math.max(0, existing.savedPaise + deltaPaise);
  const updated: SavingsGoal = {
    ...existing,
    savedPaise: nextSaved,
    updatedAt: nowISO(),
  };
  await database.savingsGoals.put(updated);
  return updated;
}

export async function softDeleteSavingsGoal(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.savingsGoals.get(id);
  if (!existing || !isActive(existing)) return;
  const timestamp = nowISO();
  await database.savingsGoals.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp });
}

export async function listPeople(
  options: { includeArchived?: boolean } = {},
  database: ExpenseTrackerDB = db,
): Promise<Person[]> {
  await ensureSeeded(database);
  const rows = await database.people.toArray();
  return rows
    .filter((r) => isActive(r) && (options.includeArchived ? true : !r.archived))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createPerson(
  input: PersonInput,
  database: ExpenseTrackerDB = db,
): Promise<Person> {
  await ensureSeeded(database);
  const parsed = personInputSchema.parse(input);
  const timestamp = nowISO();
  const person: Person = {
    id: makeId(),
    name: parsed.name,
    email: parsed.email || undefined,
    upiId: parsed.upiId || undefined,
    note: parsed.note,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.people.put(person);
  if (database === db) notifyLocalDataChanged();
  return person;
}

export async function updatePerson(
  id: string,
  input: PersonInput,
  database: ExpenseTrackerDB = db,
): Promise<Person> {
  await ensureSeeded(database);
  const existing = await database.people.get(id);
  if (!existing || !isActive(existing)) {
    throw new Error('Person not found.');
  }
  const parsed = personInputSchema.parse(input);
  const updated: Person = {
    ...existing,
    name: parsed.name,
    email: parsed.email || undefined,
    upiId: parsed.upiId !== undefined ? parsed.upiId || undefined : existing.upiId,
    note: parsed.note,
    updatedAt: nowISO(),
  };
  await database.people.put(updated);
  if (database === db) notifyLocalDataChanged();
  return updated;
}

export async function setPersonArchived(
  id: string,
  archived: boolean,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.people.get(id);
  if (!existing || !isActive(existing)) return;
  await database.people.put({ ...existing, archived, updatedAt: nowISO() });
}

export async function softDeletePerson(
  id: string,
  database: ExpenseTrackerDB = db,
): Promise<void> {
  const existing = await database.people.get(id);
  if (!existing || !isActive(existing)) return;
  const timestamp = nowISO();
  await database.people.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp });
}

export async function deleteAllData(database: ExpenseTrackerDB = db): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.transactions,
      database.cardStatementMeta,
      database.merchantMemory,
      database.recurringExpenses,
      database.savingsGoals,
      database.people,
      database.paymentSources,
      database.paymentApps,
      database.categories,
      database.settings,
    ],
    async () => {
      await Promise.all([
        database.transactions.clear(),
        database.cardStatementMeta.clear(),
        database.merchantMemory.clear(),
        database.recurringExpenses.clear(),
        database.savingsGoals.clear(),
        database.people.clear(),
        database.paymentSources.clear(),
        database.paymentApps.clear(),
        database.categories.clear(),
        database.settings.clear(),
      ]);
    },
  );
  resetSeedGuard(database);
  await ensureSeeded(database);
}
