import { AlertTriangle, ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui';
import {
  detectSpendingAnomalies,
  formatPaise,
  type Category,
  type LocalDate,
  type RecurringExpense,
  type Transaction,
} from '../../domain';

/**
 * Proactive Weekly Money Briefing card (Phase 12).
 * Built 100% locally from aggregated stats — zero LLM calls required.
 */
export function WeeklyBriefingCard({
  transactions,
  categories,
  recurring,
  today,
  netBalancePaise,
}: {
  transactions: readonly Transaction[];
  categories: readonly Category[];
  recurring: readonly RecurringExpense[];
  today: LocalDate;
  netBalancePaise: number;
}) {
  const anomalies = detectSpendingAnomalies(transactions, categories, recurring, today);
  const dueSoon = recurring.filter((r) => !r.deletedAt && r.active && r.nextDueDate >= today).slice(0, 2);

  if (anomalies.length === 0 && dueSoon.length === 0 && netBalancePaise === 0) {
    return null;
  }

  return (
    <Card className="p-4 sm:p-5 border-accent/25 bg-gradient-to-br from-surface via-surface to-accent-soft/25 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-accent-ink">
          <Sparkles className="h-3.5 w-3.5" />
          Smart Weekly Briefing
        </p>
        <Link
          to="/tools"
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
        >
          Open Tools <ArrowRight className="h-3 w-3" />
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {anomalies.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft border border-warn/30 px-3 py-1 font-semibold text-warn">
            <AlertTriangle className="h-3.5 w-3.5" />
            {anomalies.length} alert{anomalies.length === 1 ? '' : 's'}: {anomalies[0]!.title}
          </span>
        )}
        {dueSoon.map((r) => (
          <span
            key={r.id}
            className="rounded-full bg-surface-subtle border border-line px-3 py-1 font-medium text-ink"
          >
            Due {r.nextDueDate}: <strong>{r.name}</strong> ({formatPaise(r.amountPaise)})
          </span>
        ))}
        {netBalancePaise !== 0 && (
          <span className="rounded-full bg-surface-subtle border border-line px-3 py-1 font-medium text-ink">
            {netBalancePaise > 0
              ? `Collect ${formatPaise(netBalancePaise)} from friends`
              : `You owe friends ${formatPaise(Math.abs(netBalancePaise))}`}
          </span>
        )}
      </div>
    </Card>
  );
}
