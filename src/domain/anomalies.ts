import { addMonths, parseLocalDate } from './date';
import { formatPaise } from './money';
import { computeTransactionImpact } from './split';
import type { Category, LocalDate, RecurringExpense, Transaction } from './types';

export interface SpendingAnomaly {
  id: string;
  kind: 'duplicate' | 'category_spike' | 'bill_hike';
  title: string;
  message: string;
  severity: 'warn' | 'info';
  txIds?: string[];
}

function dayNum(d: LocalDate): number {
  const p = parseLocalDate(d);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86_400_000);
}

/**
 * Pure local anomaly & duplicate charge guard (zero LLM cost, runs offline!).
 * Detects:
 * 1. Possible duplicate charges (same merchant + exact amount within 1 day)
 * 2. Category spending spike (current month > 1.75x trailing 3-month average)
 * 3. Subscription / recurring bill hike (> 10% jump vs rule amount)
 */
export function detectSpendingAnomalies(
  transactions: readonly Transaction[],
  categories: readonly Category[],
  recurring: readonly RecurringExpense[],
  today: LocalDate,
): SpendingAnomaly[] {
  const alerts: SpendingAnomaly[] = [];
  const active = transactions.filter((t) => !t.deletedAt && t.type === 'expense');

  // 1. Duplicate charge guard (within 1 day, same normalized merchant & amount)
  const seen = new Map<string, Transaction[]>();
  for (const tx of active) {
    const key = `${tx.merchant.trim().toLowerCase()}|${tx.amountPaise}`;
    const list = seen.get(key) ?? [];
    list.push(tx);
    seen.set(key, list);
  }
  for (const [key, list] of seen.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (Math.abs(dayNum(cur.date) - dayNum(prev.date)) <= 1) {
        alerts.push({
          id: `dup:${key}:${prev.id}:${cur.id}`,
          kind: 'duplicate',
          severity: 'warn',
          title: `Possible duplicate: ${cur.merchant}`,
          message: `Entered ${formatPaise(cur.amountPaise)} twice (${prev.date} & ${cur.date}). Double-check if both were real.`,
          txIds: [prev.id, cur.id],
        });
        break;
      }
    }
  }

  // 2. Category spending spike vs trailing 3-month average
  const currentYm = today.slice(0, 7);
  const prevMonths = [addMonths(currentYm, -1), addMonths(currentYm, -2), addMonths(currentYm, -3)];
  const catName = new Map(categories.map((c) => [c.id, c.name]));

  const curTotals = new Map<string, number>();
  const histTotals = new Map<string, number>();
  for (const tx of active) {
    if (!tx.categoryId) continue;
    const ym = tx.date.slice(0, 7);
    const mine = computeTransactionImpact(tx).myExpensePaise;
    if (ym === currentYm) {
      curTotals.set(tx.categoryId, (curTotals.get(tx.categoryId) ?? 0) + mine);
    } else if (prevMonths.includes(ym)) {
      histTotals.set(tx.categoryId, (histTotals.get(tx.categoryId) ?? 0) + mine);
    }
  }

  for (const [cid, curVal] of curTotals.entries()) {
    const histSum = histTotals.get(cid) ?? 0;
    const avg = Math.floor(histSum / 3);
    if (avg >= 50_000 && curVal > Math.floor(avg * 1.75)) {
      const ratio = Math.round((curVal * 10) / avg) / 10;
      alerts.push({
        id: `spike:${cid}:${currentYm}`,
        kind: 'category_spike',
        severity: 'warn',
        title: `${catName.get(cid) ?? 'Category'} spike (${ratio}× usual)`,
        message: `You spent ${formatPaise(curVal)} this month vs ${formatPaise(avg)}/mo average.`,
      });
    }
  }

  // 3. Recurring bill price-hike detector (> 10% jump vs rule amount)
  for (const rule of recurring) {
    if (rule.deletedAt || !rule.active || rule.amountPaise <= 0) continue;
    const normMerch = rule.merchant.trim().toLowerCase();
    const recent = active
      .filter((t) => t.merchant.trim().toLowerCase() === normMerch && t.date.startsWith(currentYm))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (recent && recent.amountPaise > Math.floor(rule.amountPaise * 1.1)) {
      const diff = recent.amountPaise - rule.amountPaise;
      alerts.push({
        id: `hike:${rule.id}:${recent.id}`,
        kind: 'bill_hike',
        severity: 'info',
        title: `${rule.name} went up (+${formatPaise(diff)})`,
        message: `Charged ${formatPaise(recent.amountPaise)} vs usual ${formatPaise(rule.amountPaise)}.`,
        txIds: [recent.id],
      });
    }
  }

  return alerts;
}
