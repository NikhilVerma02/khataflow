import type { EChartsCoreOption } from 'echarts/core';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellRing,
  CalendarDays,
  Check,
  CreditCard,
  Download,
  Layers,
  PiggyBank,
  Plus,
  ReceiptText,
  Repeat,
  SkipForward,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BudgetRing } from '../../components/BudgetRing';
import { EChartBox } from '../../components/EChartBox';
import { useTheme } from '../../components/ThemeProvider';
import { useToast } from '../../components/Toast';
import { Button, Card, EmptyState, PageHeader } from '../../components/ui';
import {
  getSettings,
  isBackupOverdue,
  listCardStatementMeta,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listPeople,
  listRecurringExpenses,
  listSavingsGoals,
  listTransactions,
  logRecurringExpenseNow,
  skipRecurringOccurrence,
  useLiveQuery,
} from '../../data';
import {
  addMonths,
  computeBalancesByPerson,
  computeBudgetAlert,
  computeBudgetStatus,
  computeCalendarMonthSummary,
  computeCardDueReminders,
  computeCardStatementSummary,
  computeCategoryLimitStatuses,
  computeGoalProgress,
  computeRunningBalance,
  computeTransactionImpact,
  daysInMonth,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  getDueRecurringExpenses,
  getStatementMonthForDate,
  getTodayLocalDate,
  getYearMonth,
  parseYearMonth,
} from '../../domain';
import { useAuth } from '../auth/AuthContext';
import { displayNameFromEmail } from '../sync/syncClient';
import { SettleUpModal } from './SettleUpModal';
import { WeeklyBriefingCard } from './WeeklyBriefingCard';

const CARD_GRADIENTS = [
  'from-[#07262a] via-[#0f4d49] to-[#0f766e]',
  'from-[#17163b] via-[#2c2a70] to-[#4338ca]',
  'from-[#18202c] via-[#283649] to-[#0f766e]',
  'from-[#2e0c4d] via-[#531c80] to-[#7e22ce]',
] as const;

const CHART_PALETTE_LIGHT = ['#0f766e', '#6366f1', '#0ea5e9', '#f59e0b', '#ec4899', '#10b981'];
const CHART_PALETTE_DARK = ['#2dd4bf', '#818cf8', '#38bdf8', '#fbbf24', '#f472b6', '#34d399'];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomePage() {
  const { showToast } = useToast();
  const { resolvedTheme } = useTheme();
  const { user } = useAuth();
  const [settleOpen, setSettleOpen] = useState(false);

  const today = getTodayLocalDate();
  const currentMonth = getYearMonth(today);
  const prevMonth = addMonths(currentMonth, -1);
  const isDark = resolvedTheme === 'dark';

  const query = useLiveQuery(async () => {
    const [
      transactions,
      settings,
      sources,
      apps,
      categories,
      statementMeta,
      recurring,
      goals,
      people,
    ] = await Promise.all([
      listTransactions(),
      getSettings(),
      listPaymentSources(),
      listPaymentApps({ includeArchived: true }),
      listCategories({ includeArchived: true }),
      listCardStatementMeta(),
      listRecurringExpenses(),
      listSavingsGoals(),
      listPeople({ includeArchived: true }),
    ]);
    return {
      transactions,
      settings,
      sources,
      apps,
      categories,
      statementMeta,
      recurring,
      goals,
      people,
    };
  }, []);

  const transactions = useMemo(() => query.data?.transactions ?? [], [query.data?.transactions]);
  const settings = query.data?.settings;
  const flatmateName = settings?.flatmateName ?? 'Flatmate';
  const activePeople = useMemo(
    () => (query.data?.people ?? []).filter((p) => !p.archived),
    [query.data?.people],
  );
  const connectedCount = useMemo(
    () => activePeople.filter((p) => Boolean(p.connectionId)).length,
    [activePeople],
  );

  const catMap = useMemo(
    () => new Map((query.data?.categories ?? []).map((c) => [c.id, c.name])),
    [query.data?.categories],
  );
  const appMap = useMemo(
    () => new Map((query.data?.apps ?? []).map((a) => [a.id, a.name])),
    [query.data?.apps],
  );
  const peopleMap = useMemo(
    () => new Map((query.data?.people ?? []).map((p) => [p.id, p.name])),
    [query.data?.people],
  );

  const monthSummary = useMemo(
    () => computeCalendarMonthSummary(transactions, currentMonth),
    [transactions, currentMonth],
  );
  const prevMonthSummary = useMemo(
    () => computeCalendarMonthSummary(transactions, prevMonth),
    [transactions, prevMonth],
  );
  const runningBalance = useMemo(() => computeRunningBalance(transactions), [transactions]);
  const personBalances = useMemo(
    () => computeBalancesByPerson(transactions, query.data?.people ?? []),
    [transactions, query.data?.people],
  );
  const unsettledPeople = useMemo(
    () => personBalances.filter((b) => b.balancePaise !== 0),
    [personBalances],
  );
  const totalToGetPaise = useMemo(
    () => personBalances.reduce((s, b) => (b.balancePaise > 0 ? s + b.balancePaise : s), 0),
    [personBalances],
  );
  const totalToPayPaise = useMemo(
    () => personBalances.reduce((s, b) => (b.balancePaise < 0 ? s + Math.abs(b.balancePaise) : s), 0),
    [personBalances],
  );
  const connectedIds = useMemo(
    () => new Set(activePeople.filter((p) => Boolean(p.connectionId)).map((p) => p.id)),
    [activePeople],
  );
  const greetingName = user?.username?.trim() || '';

  const budget = useMemo(
    () =>
      computeBudgetStatus({
        monthlyBudgetPaise: settings?.monthlyBudgetPaise ?? null,
        myExpensePaise: monthSummary.myExpensePaise,
        month: currentMonth,
        today,
      }),
    [settings?.monthlyBudgetPaise, monthSummary.myExpensePaise, currentMonth, today],
  );

  // Month-over-month delta (integer paise -> rounded %)
  const momDelta = useMemo(() => {
    const prev = prevMonthSummary.myExpensePaise;
    const curr = monthSummary.myExpensePaise;
    if (prev <= 0 || curr === 0) return null;
    const pct = Math.round(((curr - prev) * 100) / prev);
    return { pct, isUp: curr > prev };
  }, [prevMonthSummary.myExpensePaise, monthSummary.myExpensePaise]);

  // Average spend per elapsed day in the current month (integer paise)
  const dayOfMonth = Math.max(1, Number(today.slice(8, 10)) || 1);
  const avgPerDayPaise = Math.floor(monthSummary.myExpensePaise / dayOfMonth);

  const currentMonthTxCount = useMemo(
    () => transactions.filter((t) => getYearMonth(t.date) === currentMonth && t.type === 'expense').length,
    [transactions, currentMonth],
  );

  const cardSummaries = useMemo(() => {
    const cards = (query.data?.sources ?? []).filter((s) => s.type === 'credit_card');
    const metas = query.data?.statementMeta ?? [];
    return cards.map((card) => {
      const stmtMonth = getStatementMonthForDate(today, card.statementDay ?? 14);
      const meta = metas.find((m) => m.sourceId === card.id && m.statementMonth === stmtMonth);
      return computeCardStatementSummary({
        card,
        statementMonth: stmtMonth,
        transactions,
        statementMeta: meta,
      });
    });
  }, [query.data?.sources, query.data?.statementMeta, transactions, today]);

  const totalCardDuesPaise = useMemo(
    () => cardSummaries.reduce((sum, s) => sum + Math.max(0, s.totalToPayBankPaise), 0),
    [cardSummaries],
  );

  const cardReminders = useMemo(() => {
    const cards = (query.data?.sources ?? []).filter((s) => s.type === 'credit_card');
    const metas = query.data?.statementMeta ?? [];
    const candidates = cards.flatMap((card) => {
      const openMonth = getStatementMonthForDate(today, card.statementDay ?? 14);
      const prevM = addMonths(openMonth, -1);
      return [prevM, openMonth].map((m) => {
        const meta = metas.find((x) => x.sourceId === card.id && x.statementMonth === m);
        return computeCardStatementSummary({
          card,
          statementMonth: m,
          transactions,
          statementMeta: meta,
        });
      });
    });
    return computeCardDueReminders(candidates, today, 7);
  }, [query.data?.sources, query.data?.statementMeta, transactions, today]);

  const reminderByCardMonth = useMemo(
    () => new Map(cardReminders.map((r) => [`${r.sourceId}-${r.statementMonth}`, r])),
    [cardReminders],
  );

  const budgetAlert = useMemo(() => computeBudgetAlert(budget), [budget]);

  const categoryLimitStatuses = useMemo(
    () =>
      computeCategoryLimitStatuses(
        query.data?.categories ?? [],
        monthSummary.byCategory,
      ).slice(0, 4),
    [query.data?.categories, monthSummary.byCategory],
  );

  // Daily spend pulse series for the current month (integer paise aggregated per day)
  const dailySpendData = useMemo(() => {
    const { year, month } = parseYearMonth(currentMonth);
    const totalDays = daysInMonth(year, month);
    const maxDay = Math.min(totalDays, Math.max(dayOfMonth, 7));
    const bucket = new Map<number, number>();
    for (const tx of transactions) {
      if (getYearMonth(tx.date) !== currentMonth) continue;
      if (tx.type !== 'expense' && tx.type !== 'refund') continue;
      const d = Number(tx.date.slice(8, 10));
      const impact = computeTransactionImpact(tx);
      bucket.set(d, (bucket.get(d) ?? 0) + impact.myExpensePaise);
    }
    const labels: string[] = [];
    const values: number[] = [];
    let hasAny = false;
    for (let d = 1; d <= maxDay; d += 1) {
      labels.push(String(d));
      const paise = Math.max(0, bucket.get(d) ?? 0);
      if (paise > 0) hasAny = true;
      values.push(paise / 100);
    }
    return { labels, values, hasAny };
  }, [transactions, currentMonth, dayOfMonth]);

  const dailyChartOption = useMemo<EChartsCoreOption>(() => {
    const accent = isDark ? '#2dd4bf' : '#0f766e';
    const textSoft = isDark ? '#68758a' : '#788090';
    const gridLine = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(20,23,29,0.07)';
    return {
      grid: { left: 10, right: 12, top: 18, bottom: 24, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: isDark ? 'rgba(94, 234, 212, 0.25)' : 'rgba(15, 118, 110, 0.2)',
        borderWidth: 1,
        textStyle: { color: isDark ? '#f1f5f9' : '#11151c', fontSize: 12 },
        formatter: (params: unknown) => {
          const item = Array.isArray(params) ? params[0] : params;
          const p = item as { name?: string; value?: number };
          const paise = Math.round((Number(p.value) || 0) * 100);
          return `<div style="font-weight:600;margin-bottom:2px;">Day ${p.name}</div><div>My spend: <b>${formatPaise(paise)}</b></div>`;
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dailySpendData.labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: textSoft, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitNumber: 3,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSoft,
          fontSize: 11,
          formatter: (val: number) => (val >= 1000 ? `₹${Math.round(val / 100) / 10}k` : `₹${val}`),
        },
      },
      series: [
        {
          name: 'Spend',
          type: 'line',
          smooth: 0.38,
          symbol: 'circle',
          symbolSize: 6,
          showSymbol: false,
          data: dailySpendData.values,
          lineStyle: { color: accent, width: 2.8 },
          itemStyle: { color: accent, borderColor: isDark ? '#070a0f' : '#ffffff', borderWidth: 2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: isDark ? 'rgba(45,212,191,0.34)' : 'rgba(15,118,110,0.26)' },
                { offset: 1, color: isDark ? 'rgba(45,212,191,0.01)' : 'rgba(15,118,110,0.01)' },
              ],
            },
          },
        },
      ],
    };
  }, [dailySpendData, isDark]);

  // Top categories donut breakdown (pure domain totals)
  const topCategories = useMemo(() => {
    const palette = isDark ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
    const rows = monthSummary.byCategory
      .filter((c) => c.myExpensePaise > 0)
      .slice(0, 5)
      .map((c, idx) => ({
        id: c.key,
        name: c.key === 'uncategorized' ? 'Other' : (catMap.get(c.key) ?? 'Other'),
        amountPaise: c.myExpensePaise,
        color: palette[idx % palette.length]!,
      }));
    const total = rows.reduce((sum, r) => sum + r.amountPaise, 0);
    return rows.map((r) => ({
      ...r,
      pct: total > 0 ? Math.round((r.amountPaise * 100) / total) : 0,
    }));
  }, [monthSummary.byCategory, catMap, isDark]);

  const categoryDonutOption = useMemo<EChartsCoreOption>(() => {
    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: isDark ? 'rgba(94, 234, 212, 0.25)' : 'rgba(15, 118, 110, 0.2)',
        borderWidth: 1,
        textStyle: { color: isDark ? '#f1f5f9' : '#11151c', fontSize: 12 },
        formatter: (p: unknown) => {
          const item = p as { name?: string; value?: number; percent?: number };
          const paise = Math.round((Number(item.value) || 0) * 100);
          return `<b>${item.name}</b><br/>${formatPaise(paise)} (${item.percent ?? 0}%)`;
        },
      },
      series: [
        {
          type: 'pie',
          radius: ['62%', '86%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          padAngle: 3,
          itemStyle: {
            borderRadius: 6,
            borderColor: isDark ? '#111721' : '#ffffff',
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 5 },
          data: topCategories.map((c) => ({
            name: c.name,
            value: c.amountPaise / 100,
            itemStyle: { color: c.color },
          })),
        },
      ],
    };
  }, [topCategories, isDark]);

  const recent = transactions.slice(0, 6);
  const dueRecurring = useMemo(
    () => getDueRecurringExpenses(query.data?.recurring ?? [], today),
    [query.data?.recurring, today],
  );
  const progressClamped =
    budget.percentUsed !== null ? Math.min(100, Math.max(0, budget.percentUsed)) : 0;
  const isNearLimit =
    budget.percentUsed !== null && budget.percentUsed >= 80 && !budget.isOverBudget;

  const ringStatus: 'ok' | 'warn' | 'danger' | 'neutral' = !budget.hasBudget
    ? 'neutral'
    : budget.isOverBudget
      ? 'danger'
      : isNearLimit
        ? 'warn'
        : 'ok';

  const backupOverdue = useMemo(() => {
    const oldest = transactions.reduce<string | undefined>((min, tx) => {
      if (!min || tx.createdAt < min) return tx.createdAt;
      return min;
    }, undefined);
    return isBackupOverdue({
      lastBackupAt: settings?.lastBackupAt,
      oldestTransactionCreatedAt: oldest,
      transactionCount: transactions.length,
    });
  }, [settings?.lastBackupAt, transactions]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={formatDisplayMonth(currentMonth)}
        title={greetingName ? `${getGreeting()}, ${greetingName} 👋` : `${getGreeting()} 👋`}
        subtitle="Simple view of your own spending share, money to get, money to pay, and card bills."
        action={
          <div className="hidden sm:flex items-center gap-2.5">
            <Button variant="secondary" onClick={() => setSettleOpen(true)}>
              <ArrowLeftRight className="h-4 w-4" />
              Settle up
            </Button>
            <Link to="/add">
              <Button>
                <Plus className="h-4 w-4 stroke-[2.5]" />
                Add expense
              </Button>
            </Link>
          </div>
        }
      />

      {/* Alert Banners */}
      {backupOverdue && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm animate-enter">
          <div className="flex items-center gap-2.5 text-ink">
            <Download className="h-4 w-4 text-warn shrink-0" />
            <span>
              Your last backup is over 14 days old. Save a quick JSON copy to keep your history safe.
            </span>
          </div>
          <Link to="/settings">
            <Button variant="secondary" className="min-h-[38px] text-xs px-3">
              Back up now
            </Button>
          </Link>
        </div>
      )}

      {budgetAlert && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm animate-enter ${
            budgetAlert.level === 'exceeded'
              ? 'border-danger/40 bg-danger-soft text-danger'
              : 'border-warn/40 bg-warn-soft text-ink'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                budgetAlert.level === 'exceeded' ? 'text-danger' : 'text-warn'
              }`}
            />
            <div>
              <p className="font-semibold leading-tight">{budgetAlert.title}</p>
              <p className="text-xs opacity-85 mt-0.5">{budgetAlert.message}</p>
            </div>
          </div>
          <Link to="/summary?tab=month">
            <Button variant="secondary" className="min-h-[36px] text-xs px-3">
              View summary
            </Button>
          </Link>
        </div>
      )}

      {cardReminders.length > 0 && (
        <div className="space-y-2 animate-enter">
          {cardReminders.map((rem) => (
            <Link
              key={`${rem.sourceId}-${rem.statementMonth}`}
              to={`/summary?tab=card&cardId=${encodeURIComponent(rem.sourceId)}&month=${encodeURIComponent(rem.statementMonth)}`}
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm transition-all hover:scale-[1.005] ${
                rem.urgency === 'overdue'
                  ? 'border-danger/40 bg-danger-soft text-danger'
                  : 'border-warn/40 bg-warn-soft text-ink'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing
                  className={`h-4 w-4 shrink-0 ${
                    rem.urgency === 'overdue' ? 'text-danger' : 'text-warn'
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-semibold truncate">
                    {rem.cardName} · {formatDisplayMonth(rem.statementMonth)} bill{' '}
                    {rem.urgency === 'overdue'
                      ? `overdue by ${Math.abs(rem.daysUntilDue)} day${Math.abs(rem.daysUntilDue) === 1 ? '' : 's'}`
                      : rem.urgency === 'today'
                        ? 'due today'
                        : `due in ${rem.daysUntilDue} day${rem.daysUntilDue === 1 ? '' : 's'}`}
                  </p>
                  <p className="text-xs opacity-80 tabular">
                    {formatPaise(rem.totalToPayBankPaise)} · Due {formatDisplayDate(rem.dueDate)}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 opacity-75" />
            </Link>
          ))}
        </div>
      )}

      {dueRecurring.length > 0 && (
        <Card className="border-accent/40 space-y-3 animate-enter">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold inline-flex items-center gap-2 text-accent-ink">
              <Repeat className="h-4 w-4" />
              Due recurring bills ({dueRecurring.length})
            </h2>
            <Link to="/settings" className="text-xs font-semibold text-ink-muted hover:text-ink">
              Manage
            </Link>
          </div>
          <div className="divide-y divide-line">
            {dueRecurring.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{rule.name}</p>
                  <p className="text-xs text-ink-muted tabular">
                    Due {formatDisplayDate(rule.nextDueDate)} · {formatPaise(rule.amountPaise)}
                    {rule.splitMode === 'half' ? ' (50/50)' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    className="min-h-[38px] text-xs px-3"
                    onClick={() => {
                      void logRecurringExpenseNow(rule.id).then((res) => {
                        showToast({
                          message: `Logged ${rule.name} · Next due ${formatDisplayDate(res.rule.nextDueDate)}`,
                          tone: 'success',
                        });
                      });
                    }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Log {formatPaise(rule.amountPaise)}
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-[38px] text-xs px-2.5"
                    onClick={() => {
                      void skipRecurringOccurrence(rule.id).then((updated) => {
                        showToast({
                          message: `Skipped ${rule.name} · Next due ${formatDisplayDate(updated.nextDueDate)}`,
                        });
                      });
                    }}
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Skip
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* BENTO HERO GRID */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Hero Spend & Budget Vault */}
        <section className="lg:col-span-7 hero-vault rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-6 animate-enter stagger-1">
          {/* Ambient glow orbs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-16 h-60 w-60 rounded-full bg-teal-300/20 blur-3xl animate-float"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-16 h-52 w-52 rounded-full bg-indigo-400/20 blur-3xl"
          />

          <div className="relative flex flex-wrap sm:flex-nowrap items-start justify-between gap-5">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-100/75">
                  My share this month
                </p>
                <span className="rounded-full bg-white/12 border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-teal-100">
                  Only my share
                </span>
                {momDelta && (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold tabular ${
                      momDelta.isUp
                        ? 'bg-rose-400/20 text-rose-200 border border-rose-300/25'
                        : 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/25'
                    }`}
                  >
                    {momDelta.isUp ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {Math.abs(momDelta.pct)}% vs last mo
                  </span>
                )}
              </div>

              <p className="text-4xl sm:text-[52px] font-bold tracking-[-0.04em] tabular text-white leading-none">
                {formatPaise(monthSummary.myExpensePaise)}
              </p>

              <p className="text-xs sm:text-[13px] text-teal-100/80 tabular pt-1 leading-relaxed">
                I paid <strong className="text-white">{formatPaise(monthSummary.totalPaidByMePaise)}</strong>
                {monthSummary.expenseBalancePaise > 0 && (
                  <> − <strong className="text-teal-200">{formatPaise(monthSummary.expenseBalancePaise)}</strong> friends owe me</>
                )}
                {monthSummary.expenseBalancePaise < 0 && (
                  <> + <strong className="text-amber-200">{formatPaise(Math.abs(monthSummary.expenseBalancePaise))}</strong> paid by friends for me</>
                )}
              </p>

              {budget.hasBudget && budget.safeToSpendPerDayPaise !== null && (
                <div className="inline-flex items-center gap-2.5 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-xs px-3.5 py-2 mt-2">
                  <Sparkles className="h-4 w-4 text-teal-300 shrink-0" />
                  <div className="leading-tight">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-teal-100/75">
                      Safe to spend / day
                    </p>
                    <p
                      className={`text-sm font-bold tabular ${
                        budget.isOverBudget ? 'text-rose-300' : 'text-teal-200'
                      }`}
                    >
                      {formatPaise(budget.safeToSpendPerDayPaise)}{' '}
                      <span className="text-[11px] font-medium text-teal-100/70">
                        · {budget.daysRemaining} {budget.daysRemaining === 1 ? 'day' : 'days'} left
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </div>

            <BudgetRing
              percent={budget.hasBudget ? (budget.percentUsed ?? 0) : 0}
              status={ringStatus}
              label={budget.hasBudget ? `${budget.percentUsed}%` : 'Set'}
              sublabel={budget.hasBudget ? 'used' : 'budget'}
            />
          </div>

          <div className="relative space-y-2.5">
            {budget.hasBudget && budget.monthlyBudgetPaise !== null && budget.leftPaise !== null ? (
              <>
                <div className="h-2.5 w-full rounded-full bg-white/12 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 progress-shimmer ${
                      budget.isOverBudget
                        ? 'bg-gradient-to-r from-rose-500 via-rose-400 to-rose-500'
                        : isNearLimit
                          ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400'
                          : 'bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-300'
                    }`}
                    style={{ width: `${progressClamped}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium tabular">
                  <span className={budget.isOverBudget ? 'text-rose-200 font-semibold' : 'text-teal-100/90'}>
                    {budget.isOverBudget
                      ? `Over budget by ${formatPaise(Math.abs(budget.leftPaise))}`
                      : `${formatPaise(budget.leftPaise)} left of ${formatPaise(budget.monthlyBudgetPaise)}`}
                  </span>
                  <Link
                    to="/settings"
                    className="text-teal-200 hover:text-white underline underline-offset-2"
                  >
                    Adjust budget
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-xs px-4 py-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-teal-50">
                  <TrendingUp className="h-4 w-4 text-teal-300 shrink-0" />
                  <span>Set a monthly budget to unlock safe-to-spend-per-day pacing.</span>
                </div>
                <Link to="/settings" className="shrink-0">
                  <button
                    type="button"
                    className="min-h-[36px] rounded-xl bg-white text-[#07262a] px-3.5 text-xs font-bold hover:bg-teal-50 transition-colors cursor-pointer"
                  >
                    Set budget
                  </button>
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* Right column: Split Balance + 2x2 KPI Bento */}
        <div className="lg:col-span-5 flex flex-col gap-5 animate-enter stagger-2">
          {/* Money to Get & Money to Pay Card (overall + each person separately) */}
          <Card className="flex-1 flex flex-col justify-between gap-4 card-interactive">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-soft inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-accent-ink" />
                  Friends &amp; flatmates
                </p>
                <span className="text-[11px] text-ink-soft">
                  {connectedCount > 0 ? `${connectedCount} connected` : `${activePeople.length} saved`}
                </span>
              </div>

              {/* Overall totals side by side */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-accent-soft/60 border border-accent/20 px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-accent-ink">
                    Money to get
                  </p>
                  <p className="text-xl font-bold tabular text-accent-ink mt-0.5">
                    {formatPaise(totalToGetPaise)}
                  </p>
                </div>
                <div className="rounded-2xl bg-warn-soft/70 border border-warn/20 px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-warn">
                    Money to pay
                  </p>
                  <p className="text-xl font-bold tabular text-warn mt-0.5">
                    {formatPaise(totalToPayPaise)}
                  </p>
                </div>
              </div>

              {/* Individual breakdown for every person */}
              {unsettledPeople.length === 0 ? (
                <p className="text-xs text-ink-muted py-1">
                  All settled up! Nobody needs to pay anyone right now.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {unsettledPeople.map((p) => {
                    const isConnected = connectedIds.has(p.personId);
                    const theyOweMe = p.balancePaise > 0;
                    return (
                      <div
                        key={p.personId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-surface-subtle/65 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-[10px] font-bold text-ink border border-line">
                            {(p.name[0] ?? '?').toUpperCase()}
                            {isConnected && (
                              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-surface" />
                            )}
                          </span>
                          <span className="font-semibold text-ink truncate">{p.name}</span>
                        </div>
                        <span
                          className={`tabular font-semibold shrink-0 ${
                            theyOweMe ? 'text-accent-ink' : 'text-warn'
                          }`}
                        >
                          {theyOweMe
                            ? `Will pay you ${formatPaise(p.balancePaise)}`
                            : `You pay ${formatPaise(Math.abs(p.balancePaise))}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
              <p className="text-[11px] text-ink-soft tabular">
                Net:{' '}
                <strong className={runningBalance > 0 ? 'text-accent-ink' : runningBalance < 0 ? 'text-warn' : 'text-ink'}>
                  {runningBalance === 0
                    ? 'Settled'
                    : runningBalance > 0
                      ? `+${formatPaise(runningBalance)} to get`
                      : `${formatPaise(Math.abs(runningBalance))} to pay`}
                </strong>
              </p>
              <div className="flex items-center gap-1.5">
                <Link to="/people">
                  <Button variant="ghost" className="min-h-[36px] text-xs px-2.5">
                    People
                  </Button>
                </Link>
                <Button className="min-h-[36px] text-xs px-3" onClick={() => setSettleOpen(true)}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Settle up
                </Button>
              </div>
            </div>
          </Card>

          {/* 2x2 KPI Strip */}
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-4 card-interactive">
              <div className="flex items-center justify-between text-ink-soft">
                <span className="text-[10px] font-semibold uppercase tracking-wider">Avg / day</span>
                <Activity className="h-3.5 w-3.5 text-accent-ink" />
              </div>
              <p className="text-lg font-bold tabular mt-1.5">{formatPaise(avgPerDayPaise)}</p>
              <p className="text-[11px] text-ink-soft mt-0.5">Day {dayOfMonth} pace</p>
            </Card>

            <Card className="p-4 card-interactive">
              <div className="flex items-center justify-between text-ink-soft">
                <span className="text-[10px] font-semibold uppercase tracking-wider">Card bills</span>
                <CreditCard className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
              </div>
              <p className="text-lg font-bold tabular mt-1.5">{formatPaise(totalCardDuesPaise)}</p>
              <p className="text-[11px] text-ink-soft mt-0.5">
                {cardSummaries.length} active {cardSummaries.length === 1 ? 'card' : 'cards'}
              </p>
            </Card>

            <Card className="p-4 card-interactive">
              <div className="flex items-center justify-between text-ink-soft">
                <span className="text-[10px] font-semibold uppercase tracking-wider">Entries</span>
                <ReceiptText className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
              </div>
              <p className="text-lg font-bold tabular mt-1.5">{currentMonthTxCount}</p>
              <p className="text-[11px] text-ink-soft mt-0.5">This month</p>
            </Card>

            <Card className="p-4 card-interactive">
              <div className="flex items-center justify-between text-ink-soft">
                <span className="text-[10px] font-semibold uppercase tracking-wider">Paid by me</span>
                <Wallet className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              </div>
              <p className="text-lg font-bold tabular mt-1.5">
                {formatPaise(monthSummary.totalPaidByMePaise)}
              </p>
              <p className="text-[11px] text-ink-soft mt-0.5">Total outflow</p>
            </Card>
          </div>
        </div>
      </div>

      {/* Quick Actions Dock */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 animate-enter stagger-3">
        <Link
          to="/add"
          className="card-surface card-interactive rounded-2xl p-3.5 flex items-center gap-3 group"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink transition-transform group-hover:scale-110">
            <Plus className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Add entry</p>
            <p className="text-[11px] text-ink-soft truncate">Under 10 sec</p>
          </div>
        </Link>

        <Link
          to="/people"
          className="card-surface card-interactive rounded-2xl p-3.5 flex items-center gap-3 group"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 transition-transform group-hover:scale-110">
            <Users className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Members</p>
            <p className="text-[11px] text-ink-soft truncate">
              {activePeople.length} split {activePeople.length === 1 ? 'partner' : 'partners'}
            </p>
          </div>
        </Link>

        <Link
          to="/summary?tab=month"
          className="card-surface card-interactive rounded-2xl p-3.5 flex items-center gap-3 group"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-300 transition-transform group-hover:scale-110">
            <BarChart3 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Analytics</p>
            <p className="text-[11px] text-ink-soft truncate">CSV &amp; PDF reports</p>
          </div>
        </Link>

        <Link
          to="/summary?tab=card"
          className="card-surface card-interactive rounded-2xl p-3.5 flex items-center gap-3 group"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/14 text-amber-700 dark:text-amber-300 transition-transform group-hover:scale-110">
            <CalendarDays className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Statements</p>
            <p className="text-[11px] text-ink-soft truncate">Card billing cycles</p>
          </div>
        </Link>
      </div>

      {/* Live Analytics Charts Row */}
      <div className="grid lg:grid-cols-12 gap-5 animate-enter stagger-3">
        <Card className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold tracking-[-0.015em]">Daily spend pulse</h2>
              <p className="text-xs text-ink-muted">Your net expense trend for {formatDisplayMonth(currentMonth)}</p>
            </div>
            <Link
              to="/summary?tab=month"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline shrink-0"
            >
              Details <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {dailySpendData.hasAny ? (
            <EChartBox
              option={dailyChartOption}
              height={220}
              ariaLabel={`Daily spending trend for ${formatDisplayMonth(currentMonth)}`}
            />
          ) : (
            <div className="h-[220px] rounded-2xl bg-surface-subtle/60 border border-dashed border-line flex flex-col items-center justify-center text-center px-6 gap-2">
              <Activity className="h-7 w-7 text-ink-soft opacity-60" />
              <p className="text-sm font-medium text-ink-muted">No spending data yet this month</p>
              <p className="text-xs text-ink-soft">Add an expense and watch your daily pulse curve come alive.</p>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 space-y-3 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold tracking-[-0.015em]">Top categories</h2>
              <p className="text-xs text-ink-muted">Where your money is going</p>
            </div>
            <Layers className="h-4 w-4 text-ink-soft" />
          </div>

          {topCategories.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 items-center gap-3 flex-1">
              <EChartBox
                option={categoryDonutOption}
                height={180}
                ariaLabel={`Category spending breakdown for ${formatDisplayMonth(currentMonth)}`}
              />
              <div className="space-y-2.5">
                {topCategories.map((cat) => (
                  <div key={cat.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="inline-flex items-center gap-1.5 min-w-0 font-medium text-ink truncate">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      <span className="tabular font-semibold text-ink shrink-0">
                        {cat.pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${cat.pct}%`, backgroundColor: cat.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-[180px] rounded-2xl bg-surface-subtle/60 border border-dashed border-line flex flex-col items-center justify-center text-center px-6 gap-2">
              <Layers className="h-7 w-7 text-ink-soft opacity-60" />
              <p className="text-sm font-medium text-ink-muted">No categories yet</p>
              <p className="text-xs text-ink-soft">Category share appears automatically after your first expense.</p>
            </div>
          )}
        </Card>
      </div>

      {/* Metallic Credit Card Statements */}
      <section className="space-y-3 animate-enter stagger-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold tracking-[-0.015em]">Credit card statements</h2>
          <Link
            to={cardSummaries.length > 0 ? '/summary?tab=card' : '/settings'}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
          >
            {cardSummaries.length > 0 ? 'View statements' : 'Add card'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {cardSummaries.length === 0 ? (
          <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-5 card-interactive">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-surface-subtle text-ink-muted">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">No credit cards added yet</p>
                <p className="text-xs text-ink-muted mt-0.5">
                  Add your RuPay or other cards with statement dates to track each bill automatically.
                </p>
              </div>
            </div>
            <Link to="/settings" className="shrink-0">
              <Button variant="secondary">Add credit card</Button>
            </Link>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {cardSummaries.map((stmt, idx) => {
              const rem = reminderByCardMonth.get(`${stmt.sourceId}-${stmt.statementMonth}`);
              const daysUntilDue = rem?.daysUntilDue;
              return (
                <Link
                  key={stmt.sourceId}
                  to={`/summary?tab=card&cardId=${encodeURIComponent(stmt.sourceId)}&month=${encodeURIComponent(stmt.statementMonth)}`}
                  className={`group card-shine rounded-3xl bg-gradient-to-br ${CARD_GRADIENTS[idx % CARD_GRADIENTS.length]} p-5 text-white shadow-xl border border-white/15 transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl active:scale-[0.99]`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/65">
                        {formatDisplayMonth(stmt.statementMonth)}
                      </p>
                      <p className="text-base font-bold mt-0.5">{stmt.cardName}</p>
                    </div>
                    {/* Subtle EMV Chip glyph */}
                    <svg
                      width="32"
                      height="24"
                      viewBox="0 0 32 24"
                      fill="none"
                      aria-hidden="true"
                      className="opacity-80 shrink-0"
                    >
                      <rect x="1" y="1" width="30" height="22" rx="5" stroke="rgba(255,255,255,0.45)" fill="rgba(255,255,255,0.12)" />
                      <path d="M1 9H11M21 9H31M1 15H11M21 15H31M11 1V23M21 1V23" stroke="rgba(255,255,255,0.38)" strokeWidth="1" />
                    </svg>
                  </div>

                  <div className="mt-6">
                    <p className="text-[11px] text-white/65">Current statement total</p>
                    <p className="text-3xl font-bold tracking-[-0.03em] tabular mt-0.5">
                      {formatPaise(stmt.totalToPayBankPaise)}
                    </p>
                    {stmt.flatmateSharePaise !== 0 && (
                      <p className="text-xs text-teal-200 font-medium mt-1 tabular">
                        Includes {formatPaise(stmt.flatmateSharePaise)} for {flatmateName}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/15 flex items-center justify-between text-xs text-white/85 tabular">
                    <span className="inline-flex items-center gap-1.5">
                      Due {formatDisplayDate(stmt.dueDate)}
                      {stmt.totalToPayBankPaise > 0 && daysUntilDue !== undefined && daysUntilDue <= 7 && (
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          daysUntilDue < 0
                            ? 'bg-rose-400/25 text-rose-200'
                            : 'bg-amber-400/25 text-amber-200'
                        }`}>
                          {daysUntilDue < 0
                            ? 'Overdue'
                            : daysUntilDue === 0
                              ? 'Today'
                              : `${daysUntilDue}d`}
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-white group-hover:translate-x-1 transition-transform">
                      Statement <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Category Limits & Savings Goals Snapshot */}
      {(categoryLimitStatuses.length > 0 || (query.data?.goals ?? []).length > 0) && (
        <div className="grid md:grid-cols-2 gap-5 animate-enter stagger-4">
          {categoryLimitStatuses.length > 0 && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-[-0.015em] inline-flex items-center gap-2">
                  <Activity className="h-4 w-4 text-accent-ink" />
                  Category limits
                </h2>
                <Link to="/settings" className="text-xs font-semibold text-accent-ink hover:underline">
                  Edit
                </Link>
              </div>
              <div className="space-y-3">
                {categoryLimitStatuses.map((lim) => (
                  <div key={lim.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-ink truncate">{lim.categoryName}</span>
                      <span
                        className={`tabular font-semibold ${
                          lim.level === 'exceeded'
                            ? 'text-danger'
                            : lim.level === 'warning'
                              ? 'text-warn'
                              : 'text-ink-muted'
                        }`}
                      >
                        {formatPaise(lim.spentPaise)} / {formatPaise(lim.limitPaise)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${
                          lim.level === 'exceeded'
                            ? 'bg-danger'
                            : lim.level === 'warning'
                              ? 'bg-warn'
                              : 'bg-accent'
                        }`}
                        style={{ width: `${Math.min(100, lim.percentUsed)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {(query.data?.goals ?? []).length > 0 && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-[-0.015em] inline-flex items-center gap-2">
                  <PiggyBank className="h-4 w-4 text-accent-ink" />
                  Savings goals
                </h2>
                <Link to="/settings" className="text-xs font-semibold text-accent-ink hover:underline">
                  Manage
                </Link>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {(query.data?.goals ?? []).slice(0, 4).map((g) => {
                  const prog = computeGoalProgress(g, today);
                  return (
                    <div
                      key={g.id}
                      className="rounded-2xl bg-surface-subtle/75 border border-line p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate">{g.name}</p>
                        <span className="text-xs font-bold tabular text-accent-ink">
                          {prog.percentComplete}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-accent to-cyan-400 transition-all duration-700"
                          style={{ width: `${prog.percentComplete}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-ink-muted tabular">
                        {formatPaise(g.savedPaise)} of {formatPaise(g.targetPaise)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Smart Weekly Briefing (Phase 12: pure local insights & anomalies) */}
      <WeeklyBriefingCard
        transactions={query.data?.transactions ?? []}
        categories={query.data?.categories ?? []}
        recurring={query.data?.recurring ?? []}
        today={today}
        netBalancePaise={runningBalance}
      />

      {/* Recent Activity */}
      <section className="space-y-3 animate-enter stagger-5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold tracking-[-0.015em]">Recent entries</h2>
          {recent.length > 0 && (
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
            >
              See all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {recent.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-7 w-7" />}
            title="Start tracking in seconds"
            description="Record an expense, grocery split, or settlement and watch your monthly dashboard come alive."
            action={
              <Link to="/add">
                <Button>
                  <Plus className="h-4 w-4" />
                  Add first entry
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="card-surface rounded-3xl divide-y divide-line overflow-hidden">
            {recent.map((tx) => {
              const impact = computeTransactionImpact(tx);
              const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
              const app = tx.appId ? appMap.get(tx.appId) : undefined;
              const partnerLabel =
                (tx.splitWithId ? peopleMap.get(tx.splitWithId) : undefined) ??
                (tx.sharedPartnerEmail
                  ? displayNameFromEmail(tx.sharedPartnerEmail)
                  : flatmateName);

              return (
                <Link
                  key={tx.id}
                  to={`/edit/${tx.id}`}
                  className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-surface-subtle/60 transition-colors group"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold transition-transform group-hover:scale-105 ${
                        tx.type === 'settlement'
                          ? 'bg-info-soft text-info'
                          : tx.type === 'refund'
                            ? 'bg-accent-soft text-accent-ink'
                            : tx.paidBy === 'flatmate'
                              ? 'bg-warn-soft text-warn'
                              : 'bg-surface-subtle text-ink'
                      }`}
                    >
                      {tx.type === 'settlement' || tx.type === 'transfer' ? (
                        <ArrowLeftRight className="h-4 w-4" />
                      ) : tx.splitMode !== 'only_mine' ? (
                        <Users className="h-4 w-4" />
                      ) : (
                        (tx.merchant.trim()[0] ?? '?').toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-semibold truncate">{tx.merchant || tx.type}</p>
                        {tx.splitMode !== 'only_mine' && tx.type === 'expense' && (
                          <span className="rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold">
                            {tx.splitMode === 'half' ? '50/50' : 'Split'}
                          </span>
                        )}
                        {tx.sharedFromPartner && (
                          <span className="rounded-full bg-warn-soft text-warn px-2 py-0.5 text-[10px] font-bold">
                            Added by {partnerLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted truncate mt-0.5">
                        {[
                          formatDisplayDate(tx.date),
                          cat,
                          tx.paidBy === 'flatmate' && tx.type !== 'settlement'
                            ? `Paid by ${partnerLabel}`
                            : app,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm sm:text-[15px] font-bold tabular ${
                        tx.type === 'refund'
                          ? 'text-accent-ink'
                          : tx.type === 'transfer'
                            ? 'text-ink-muted'
                            : 'text-ink'
                      }`}
                    >
                      {tx.type === 'refund' ? '+' : ''}
                      {formatPaise(tx.amountPaise)}
                    </p>
                    {impact.balanceDeltaPaise !== 0 && tx.type !== 'settlement' && (
                      <p
                        className={`text-[11px] font-medium tabular mt-0.5 ${
                          impact.balanceDeltaPaise > 0 ? 'text-accent-ink' : 'text-warn'
                        }`}
                      >
                        {impact.balanceDeltaPaise > 0
                          ? `Get ${formatPaise(impact.balanceDeltaPaise)}`
                          : `Owe ${formatPaise(Math.abs(impact.balanceDeltaPaise))}`}
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <SettleUpModal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        flatmateName={flatmateName}
        runningBalancePaise={runningBalance}
      />
    </div>
  );
}
