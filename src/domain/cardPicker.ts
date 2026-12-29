import { computeAccountBalances } from './balances';
import { getDueDate, getStatementMonthForDate } from './cycle';
import { parseLocalDate } from './date';
import type { LocalDate, Paise, PaymentSource, Transaction } from './types';

export interface CardRecommendation {
  sourceId: string;
  name: string;
  interestFreeDays: number;
  projectedDueDate: LocalDate;
  currentUtilizationPct?: number;
  projectedUtilizationPct?: number;
  feeWaiverRemainingPaise?: Paise;
  score: number;
  reasons: string[];
}

function daysBetween(from: LocalDate, to: LocalDate): number {
  const a = parseLocalDate(from);
  const b = parseLocalDate(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}

/**
 * Ranks active credit cards for a purchase made on `purchaseDate` of `amountPaise`.
 * Prioritizes:
 * 1. Longest interest-free float (days until payment due date)
 * 2. Keeping card utilization under the healthy 30% threshold
 * 3. Progress toward annual fee waiver spend targets
 */
export function rankCardsForPurchase(
  sources: readonly PaymentSource[],
  transactions: readonly Transaction[],
  purchaseDate: LocalDate,
  amountPaise: Paise,
): CardRecommendation[] {
  const purchaseYear = parseLocalDate(purchaseDate).year;
  const balances = computeAccountBalances(sources, transactions, purchaseYear);
  const balanceById = new Map(balances.map((b) => [b.sourceId, b]));

  const recs: CardRecommendation[] = [];
  for (const src of sources) {
    if (src.deletedAt || src.archived || src.type !== 'credit_card') continue;
    if (!src.statementDay || !src.dueDay) continue;

    const stmtMonth = getStatementMonthForDate(purchaseDate, src.statementDay);
    const dueDate = getDueDate(src.statementDay, src.dueDay, stmtMonth);
    const interestFreeDays = Math.max(0, daysBetween(purchaseDate, dueDate));
    const bal = balanceById.get(src.id);

    let projectedUtilPct: number | undefined;
    let utilBonus = 0;
    const reasons: string[] = [`${interestFreeDays} days interest-free`];

    if (src.creditLimitPaise && src.creditLimitPaise > 0) {
      const projectedUsed = (bal?.currentBalancePaise ?? 0) + Math.max(0, amountPaise);
      projectedUtilPct = Math.round((projectedUsed * 1000) / src.creditLimitPaise) / 10;
      if (projectedUtilPct < 30) {
        utilBonus = 18;
        reasons.push(`Low utilization (${projectedUtilPct}%)`);
      } else if (projectedUtilPct >= 80) {
        utilBonus = -25;
        reasons.push(`High utilization warning (${projectedUtilPct}%)`);
      } else {
        utilBonus = 4;
        reasons.push(`Moderate utilization (${projectedUtilPct}%)`);
      }
    }

    let feeWaiverRemainingPaise: Paise | undefined;
    let waiverBonus = 0;
    if (src.annualFeeWaiverPaise && src.annualFeeWaiverPaise > 0) {
      feeWaiverRemainingPaise = Math.max(0, src.annualFeeWaiverPaise - (bal?.ytdSpendPaise ?? 0));
      if (feeWaiverRemainingPaise > 0) {
        waiverBonus = 8;
        reasons.push('Counts toward annual fee waiver');
      } else {
        reasons.push('Fee waiver already achieved');
      }
    }

    recs.push({
      sourceId: src.id,
      name: src.name,
      interestFreeDays,
      projectedDueDate: dueDate,
      currentUtilizationPct: bal?.utilizationPercent,
      projectedUtilizationPct: projectedUtilPct,
      feeWaiverRemainingPaise,
      score: interestFreeDays + utilBonus + waiverBonus,
      reasons,
    });
  }

  return recs.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.interestFreeDays - a.interestFreeDays;
  });
}
