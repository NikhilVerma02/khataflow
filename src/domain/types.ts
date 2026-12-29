/**
 * Core domain types for Expense Tracker.
 * All money values are stored as integer paise (1 INR = 100 paise).
 * All dates are local calendar dates formatted as YYYY-MM-DD (no UTC conversion).
 */

export type Paise = number;

/** Local calendar date in YYYY-MM-DD format. */
export type LocalDate = string;

/** Calendar or card statement month in YYYY-MM format. */
export type YearMonth = string;

export type PaidBy = 'me' | 'flatmate';

export type SplitMode = 'only_mine' | 'half' | 'partial';

export type TransactionType = 'expense' | 'refund' | 'settlement' | 'transfer';

export type PaymentSourceType = 'bank' | 'credit_card' | 'cash';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface PaymentSource {
  id: string;
  name: string;
  type: PaymentSourceType;
  /** Statement generation day of month (1-31). Required for credit_card. */
  statementDay?: number;
  /** Payment due day of month (1-31). Required for credit_card. */
  dueDay?: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface PaymentApp {
  id: string;
  name: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface Category {
  id: string;
  name: string;
  monthlyLimitPaise?: Paise;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  date: LocalDate;
  amountPaise: Paise;
  merchant: string;
  categoryId?: string;
  paidBy: PaidBy;
  /** Omitted when paidBy is 'flatmate', or for settlements. */
  appId?: string;
  /** Omitted when paidBy is 'flatmate', or for settlements. */
  sourceId?: string;
  splitMode: SplitMode;
  /**
   * Amount shared between me and flatmate in integer paise.
   * - For 'only_mine': 0
   * - For 'half': equal to amountPaise
   * - For 'partial': 0 < sharedPaise <= amountPaise
   */
  sharedPaise: Paise;
  /** Optional YYYY-MM override to move a transaction to a different card statement. */
  statementOverride?: YearMonth;
  /** Original transaction ID when type is 'refund' (optional for standalone refunds). */
  refundOf?: string;
  /** Optional ID of the person this split or settlement is with (from People list). */
  splitWithId?: string;
  note: string;
  /** True when this shared entry was created by a linked flatmate (read-only on my device). */
  sharedFromPartner?: boolean;
  /** Partner email when synced via 1-to-1 household ledger. */
  sharedPartnerEmail?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

/** Per-statement metadata override (e.g. edited due date for a single statement). */
export interface CardStatementMeta {
  id: string;
  sourceId: string;
  statementMonth: YearMonth;
  dueDate: LocalDate;
  updatedAt: string;
}

export interface ScheduledReminderPrefs {
  cardDueEnabled: boolean;
  recurringDueEnabled: boolean;
  fridaySettleEnabled: boolean;
}

export interface Settings {
  monthlyBudgetPaise: Paise | null;
  flatmateName: string;
  theme: ThemePreference;
  /** User's own public receive UPI ID (e.g. nikhil@ybl) shared privately with connected friends. */
  upiId?: string;
  /** Compressed WebP data URL of user's own receive QR screenshot (≤ 120 KB). */
  upiQrDataUrl?: string;
  /** Preferences for daily scheduled Web Push reminders. */
  scheduledReminders?: ScheduledReminderPrefs;
}

export type RecurringFrequency = 'monthly' | 'weekly' | 'yearly';

export interface RecurringExpense {
  id: string;
  name: string;
  merchant: string;
  amountPaise: Paise;
  categoryId?: string;
  paidBy: PaidBy;
  appId?: string;
  sourceId?: string;
  splitMode: SplitMode;
  sharedPaise: Paise;
  frequency: RecurringFrequency;
  /** Preferred day of month (1-31) for monthly/yearly rules; clamped for shorter months. */
  dayOfMonth: number;
  /** Next due local date in YYYY-MM-DD format. */
  nextDueDate: LocalDate;
  lastLoggedDate?: LocalDate;
  note: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetPaise: Paise;
  savedPaise: Paise;
  targetDate?: LocalDate;
  note: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface ImportedStatementRow {
  date: LocalDate;
  merchant: string;
  amountPaise: Paise;
  type: 'expense' | 'refund';
  rawLine: string;
}

export interface Person {
  id: string;
  name: string;
  email?: string;
  /** Public receiving UPI ID (synced from partner's profile for connected users, or entered manually for local members). */
  upiId?: string;
  /** Compressed WebP receive QR image (synced from partner's own profile when connected). */
  upiQrDataUrl?: string;
  /** Backend user ID when connected via invite code for 2-way split sync. */
  linkedUserId?: string;
  /** Active household_connections.id linking me to this user. */
  connectionId?: string;
  note: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}
