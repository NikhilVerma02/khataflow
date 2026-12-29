import { z } from 'zod';
import {
  assertValidSplitInput,
  isValidLocalDate,
  isValidYearMonth,
  resolveSharedPaise,
} from '../domain';

const looksLikeCardNumber = (value: string): boolean => {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 12;
};

export const localDateSchema = z
  .string()
  .refine(isValidLocalDate, 'Enter a valid local date (YYYY-MM-DD).');

export const yearMonthSchema = z
  .string()
  .refine(isValidYearMonth, 'Enter a valid month (YYYY-MM).');

export const paidBySchema = z.enum(['me', 'flatmate']);
export const splitModeSchema = z.enum(['only_mine', 'half', 'partial']);
export const transactionTypeSchema = z.enum(['expense', 'refund', 'settlement', 'transfer']);
export const paymentSourceTypeSchema = z.enum(['bank', 'credit_card', 'cash']);
export const themePreferenceSchema = z.enum(['light', 'dark', 'system']);

export const paiseNonNegativeSchema = z
  .number()
  .int('Amount must be in whole paise.')
  .safe('Amount is too large.')
  .min(0, 'Amount cannot be negative.');

export const paisePositiveSchema = paiseNonNegativeSchema.refine(
  (v) => v > 0,
  'Amount must be greater than ₹0.',
);

export const paymentSourceInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required.')
      .max(60, 'Name must be 60 characters or fewer.')
      .refine(
        (v) => !looksLikeCardNumber(v),
        'Use a short nickname only — never store card or account numbers.',
      ),
    type: paymentSourceTypeSchema,
    statementDay: z.number().int().min(1).max(31).optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
    openingBalancePaise: z.number().int().safe().optional(),
    creditLimitPaise: paisePositiveSchema.optional(),
    annualFeeWaiverPaise: paisePositiveSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'credit_card') {
      if (data.statementDay === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['statementDay'],
          message: 'Statement generation day (1–31) is required for credit cards.',
        });
      }
      if (data.dueDay === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dueDay'],
          message: 'Payment due day (1–31) is required for credit cards.',
        });
      }
    }
  });

export const paymentAppInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'App name is required.')
    .max(50, 'App name must be 50 characters or fewer.'),
});

export const categoryInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Category name is required.')
    .max(50, 'Category name must be 50 characters or fewer.'),
  monthlyLimitPaise: paisePositiveSchema.optional(),
});

const UPI_ID_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const QR_DATA_RE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;

export const scheduledReminderPrefsSchema = z.object({
  cardDueEnabled: z.boolean().default(true),
  recurringDueEnabled: z.boolean().default(true),
  fridaySettleEnabled: z.boolean().default(false),
});

export const settingsInputSchema = z.object({
  monthlyBudgetPaise: paiseNonNegativeSchema.nullable(),
  flatmateName: z
    .string()
    .trim()
    .min(1, 'Flatmate name cannot be empty.')
    .max(40, 'Name must be 40 characters or fewer.'),
  theme: themePreferenceSchema,
  upiId: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || UPI_ID_RE.test(v), 'Enter a valid UPI ID (e.g. name@ybl).')
    .optional(),
  upiQrDataUrl: z
    .string()
    .trim()
    .max(180_000, 'QR image is too large (max ~130 KB after compression).')
    .refine((v) => !v || QR_DATA_RE.test(v), 'Invalid QR image format.')
    .optional(),
  scheduledReminders: scheduledReminderPrefsSchema.optional(),
  budgetCycleStartDay: z.number().int().min(1).max(28).optional(),
  reserveUpcomingBills: z.boolean().optional(),
});

export const transactionInputSchema = z
  .object({
    type: transactionTypeSchema,
    date: localDateSchema,
    amountPaise: paisePositiveSchema,
    merchant: z.string().trim().max(100, 'Merchant must be 100 characters or fewer.'),
    categoryId: z.string().trim().optional(),
    paidBy: paidBySchema,
    appId: z.string().trim().optional(),
    sourceId: z.string().trim().optional(),
    splitMode: splitModeSchema,
    sharedPaise: paiseNonNegativeSchema.optional(),
    friendSharePaise: paiseNonNegativeSchema.optional(),
    statementOverride: yearMonthSchema.optional(),
    refundOf: z.string().trim().optional(),
    splitWithId: z.string().trim().optional(),
    paysStatementSourceId: z.string().trim().optional(),
    paysStatementMonth: yearMonthSchema.optional(),
    originalCurrency: z.string().trim().max(8).optional(),
    originalAmountMinor: z.number().int().min(0).optional(),
    fxRateNote: z.string().trim().max(80).optional(),
    tags: z.array(z.string().trim().max(32)).max(8).optional(),
    reimbursementStatus: z.enum(['pending', 'submitted', 'reimbursed']).optional(),
    note: z.string().trim().max(300, 'Note must be 300 characters or fewer.'),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'expense' || data.type === 'refund') {
      if (!data.merchant) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['merchant'],
          message: 'Enter a merchant or description.',
        });
      }
      try {
        const resolved = resolveSharedPaise(data.amountPaise, data.splitMode, data.sharedPaise);
        assertValidSplitInput({
          amountPaise: data.amountPaise,
          paidBy: data.paidBy,
          splitMode: data.splitMode,
          sharedPaise: resolved,
        });
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sharedPaise'],
          message: err instanceof Error ? err.message : 'Invalid split amount.',
        });
      }
    }
  });

export type PaymentSourceInput = z.infer<typeof paymentSourceInputSchema>;
export type PaymentAppInput = z.infer<typeof paymentAppInputSchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type SettingsInput = z.infer<typeof settingsInputSchema>;
export type TransactionInput = z.infer<typeof transactionInputSchema>;

export const recurringFrequencySchema = z.enum(['monthly', 'weekly', 'yearly']);

export const recurringExpenseInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(60, 'Name must be 60 characters or fewer.'),
    merchant: z.string().trim().min(1, 'Merchant is required.').max(100),
    amountPaise: paisePositiveSchema,
    categoryId: z.string().trim().optional(),
    paidBy: paidBySchema,
    appId: z.string().trim().optional(),
    sourceId: z.string().trim().optional(),
    splitMode: splitModeSchema,
    sharedPaise: paiseNonNegativeSchema.optional(),
    frequency: recurringFrequencySchema,
    dayOfMonth: z.number().int().min(1).max(31),
    nextDueDate: localDateSchema,
    note: z.string().trim().max(300),
    active: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    try {
      const resolved = resolveSharedPaise(data.amountPaise, data.splitMode, data.sharedPaise);
      assertValidSplitInput({
        amountPaise: data.amountPaise,
        paidBy: data.paidBy,
        splitMode: data.splitMode,
        sharedPaise: resolved,
      });
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sharedPaise'],
        message: err instanceof Error ? err.message : 'Invalid split amount.',
      });
    }
  });

export type RecurringExpenseInput = z.infer<typeof recurringExpenseInputSchema>;

export const savingsGoalInputSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required.').max(60, 'Name must be 60 characters or fewer.'),
  targetPaise: paisePositiveSchema,
  savedPaise: paiseNonNegativeSchema.default(0),
  targetDate: localDateSchema.optional(),
  note: z.string().trim().max(240).default(''),
});

export type SavingsGoalInput = z.infer<typeof savingsGoalInputSchema>;

export const personInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Person name is required.')
    .max(50, 'Name must be 50 characters or fewer.'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address.')
    .optional()
    .or(z.literal('')),
  upiId: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || UPI_ID_RE.test(v), 'Enter a valid UPI ID (e.g. name@ybl).')
    .optional()
    .or(z.literal('')),
  note: z.string().trim().max(160, 'Note must be 160 characters or fewer.').default(''),
});

export type PersonInput = z.infer<typeof personInputSchema>;

/**
 * Converts Zod validation errors and runtime errors into clean, human-readable messages
 * (never leaks raw JSON issue arrays to the user).
 */
export function formatUserError(err: unknown, fallback = 'Please check your input and try again.'): string {
  if (err instanceof z.ZodError) {
    return err.issues[0]?.message ?? fallback;
  }
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (!msg) return fallback;
    // Guard against serialized Zod issue arrays from nested throws
    if (msg.startsWith('[') && msg.includes('"message"')) {
      try {
        const parsed = JSON.parse(msg) as Array<{ message?: string }>;
        if (Array.isArray(parsed) && parsed[0]?.message) {
          return parsed[0].message;
        }
      } catch {
        // fall through
      }
    }
    return msg;
  }
  return fallback;
}
