import { addMonths, daysInMonth, formatLocalDateISO, parseLocalDate } from './date';
import type {
  LocalDate,
  Paise,
  PaymentSource,
  RecurringExpense,
  Transaction,
  YearMonth,
} from './types';

export interface AccountBalanceSummary {
  sourceId: string;
  name: string;
  type: PaymentSource['type'];
  openingBalancePaise: Paise;
  netChangePaise: Paise;
  currentBalancePaise: Paise;
  creditLimitPaise?: Paise;
  utilizationPercent?: number;
  utilizationLevel?: 'healthy' | 'caution' | 'high';
  annualFeeWaiverPaise?: Paise;
  ytdSpendPaise: Paise;
}

/**
 * Computes live balances for banks/cash and current outstanding / utilization for credit cards.
 * Only active, non-deleted transactions paid by 'me' affect my own accounts.
 */
export function computeAccountBalances(
  sources: readonly PaymentSource[],
  transactions: readonly Transaction[],
  currentYear: number,
): AccountBalanceSummary[] {
  const activeTxs = transactions.filter((t) => !t.deletedAt && t.paidBy === 'me');
  const yearPrefix = `${String(currentYear).padStart(4, '0')}-`;

  return sources
    .filter((s) => !s.deletedAt && !s.archived)
    .map((src) => {
      const opening = src.openingBalancePaise ?? 0;
      let netChange = 0;
      let ytdSpend = 0;

      for (const tx of activeTxs) {
        if (src.type === 'credit_card') {
          if (tx.sourceId === src.id) {
            if (tx.type === 'expense') {
              netChange += tx.amountPaise;
              if (tx.date.startsWith(yearPrefix)) ytdSpend += tx.amountPaise;
            } else if (tx.type === 'refund') {
              netChange -= tx.amountPaise;
              if (tx.date.startsWith(yearPrefix)) ytdSpend = Math.max(0, ytdSpend - tx.amountPaise);
            }
          }
          // Linked bill payment transfer reduces card outstanding
          if (tx.type === 'transfer' && tx.paysStatementSourceId === src.id) {
            netChange -= tx.amountPaise;
          }
        } else {
          // bank or cash
          if (tx.sourceId === src.id) {
            if (tx.type === 'expense' || tx.type === 'transfer') {
              netChange -= tx.amountPaise;
            } else if (tx.type === 'refund') {
              netChange += tx.amountPaise;
            } else if (tx.type === 'settlement') {
              netChange -= tx.amountPaise;
            }
          }
        }
      }

      const current = src.type === 'credit_card' ? Math.max(0, opening + netChange) : opening + netChange;
      let utilizationPercent: number | undefined;
      let utilizationLevel: 'healthy' | 'caution' | 'high' | undefined;
      if (src.type === 'credit_card' && src.creditLimitPaise && src.creditLimitPaise > 0) {
        utilizationPercent = Math.round((current * 1000) / src.creditLimitPaise) / 10;
        utilizationLevel =
          utilizationPercent >= 80 ? 'high' : utilizationPercent >= 30 ? 'caution' : 'healthy';
      }

      return {
        sourceId: src.id,
        name: src.name,
        type: src.type,
        openingBalancePaise: opening,
        netChangePaise: netChange,
        currentBalancePaise: current,
        creditLimitPaise: src.creditLimitPaise,
        utilizationPercent,
        utilizationLevel,
        annualFeeWaiverPaise: src.annualFeeWaiverPaise,
        ytdSpendPaise: ytdSpend,
      };
    });
}

export type StatementPaymentStatus = 'paid' | 'partial' | 'unpaid';

export interface StatementPaymentSummary {
  totalDuePaise: Paise;
  paidSoFarPaise: Paise;
  remainingDuePaise: Paise;
  status: StatementPaymentStatus;
}

export function computeStatementPaymentStatus(
  statementTotalPaise: Paise,
  sourceId: string,
  statementMonth: YearMonth,
  transactions: readonly Transaction[],
): StatementPaymentSummary {
  const due = Math.max(0, statementTotalPaise);
  const paidSoFar = transactions
    .filter(
      (t) =>
        !t.deletedAt &&
        t.type === 'transfer' &&
        t.paysStatementSourceId === sourceId &&
        t.paysStatementMonth === statementMonth,
    )
    .reduce((sum, t) => sum + t.amountPaise, 0);

  const remaining = Math.max(0, due - paidSoFar);
  const status: StatementPaymentStatus =
    due === 0 || remaining === 0 ? 'paid' : paidSoFar > 0 ? 'partial' : 'unpaid';

  return {
    totalDuePaise: due,
    paidSoFarPaise: paidSoFar,
    remainingDuePaise: remaining,
    status,
  };
}

export interface BudgetCycleWindow {
  startDate: LocalDate;
  endDate: LocalDate;
  daysTotal: number;
  daysRemainingInclusive: number;
}

/**
 * Computes the active budget cycle window for either calendar month (startDay = 1)
 * or a custom salary cycle day (1–28, e.g. 28th to 27th of next month).
 */
export function getBudgetCycleWindow(today: LocalDate, startDay = 1): BudgetCycleWindow {
  const clampedStart = Math.min(28, Math.max(1, Math.trunc(startDay || 1)));
  const p = parseLocalDate(today);
  const currentYm = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}`;

  if (clampedStart === 1) {
    const dim = daysInMonth(p.year, p.month);
    return {
      startDate: formatLocalDateISO({ year: p.year, month: p.month, day: 1 }),
      endDate: formatLocalDateISO({ year: p.year, month: p.month, day: dim }),
      daysTotal: dim,
      daysRemainingInclusive: Math.max(1, dim - p.day + 1),
    };
  }

  let startYm: YearMonth;
  let endYm: YearMonth;
  if (p.day >= clampedStart) {
    startYm = currentYm;
    endYm = addMonths(currentYm, 1);
  } else {
    startYm = addMonths(currentYm, -1);
    endYm = currentYm;
  }

  const [sy, sm] = startYm.split('-').map(Number) as [number, number];
  const [ey, em] = endYm.split('-').map(Number) as [number, number];
  const startDate = formatLocalDateISO({ year: sy, month: sm, day: clampedStart });
  const endDate = formatLocalDateISO({ year: ey, month: em, day: clampedStart - 1 });

  const startMs = Date.UTC(sy, sm - 1, clampedStart);
  const endMs = Date.UTC(ey, em - 1, clampedStart - 1);
  const todayMs = Date.UTC(p.year, p.month - 1, p.day);

  const daysTotal = Math.round((endMs - startMs) / 86_400_000) + 1;
  const daysRemainingInclusive = Math.max(1, Math.round((endMs - todayMs) / 86_400_000) + 1);

  return { startDate, endDate, daysTotal, daysRemainingInclusive };
}

/**
 * Sums upcoming active recurring bills (my share only) due within the current budget cycle window.
 */
export function computeReservedBillsPaise(
  recurring: readonly RecurringExpense[],
  today: LocalDate,
  cycleEndDate: LocalDate,
): Paise {
  return recurring
    .filter(
      (r) =>
        !r.deletedAt &&
        r.active &&
        r.nextDueDate >= today &&
        r.nextDueDate <= cycleEndDate &&
        r.paidBy === 'me',
    )
    .reduce((sum, r) => {
      const half = Math.floor(r.sharedPaise / 2);
      const myShare = r.splitMode === 'only_mine' ? r.amountPaise : r.amountPaise - half;
      return sum + Math.max(0, myShare);
    }, 0);
}
