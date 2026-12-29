import type { EChartsCoreOption } from 'echarts/core';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  FileText,
  Pencil,
  Search,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EChartBox } from '../../components/EChartBox';
import { useTheme } from '../../components/ThemeProvider';
import { useToast } from '../../components/Toast';
import { Button, Card, Chip, EmptyState, Input, PageHeader, Select } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { executeAskQueryLocally, type AskExecutionResult } from '../llm/executeAskQuery';
import { requestAskQuery, requestMonthlyInsights } from '../llm/llmClient';
import { loadLLMConfig } from '../llm/llmConfig';
import {
  getSettings,
  listCardStatementMeta,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listTransactions,
  triggerFileDownload,
  updateTransaction,
  upsertCardStatementDueDate,
  useLiveQuery,
} from '../../data';
import {
  addMonths,
  computeCalendarMonthSummary,
  computeCardStatementSummary,
  computeCategoryLimitStatuses,
  computeRunningBalance,
  computeTransactionImpact,
  daysInMonth,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  getStatementMonthForDate,
  getTodayLocalDate,
  getYearMonth,
  parseYearMonth,
  type BreakdownEntry,
  type Transaction,
} from '../../domain';
import {
  buildCalendarMonthCsv,
  buildCardStatementCsv,
  downloadCalendarMonthPdf,
  downloadCardStatementPdf,
} from './exports';
import { buildFlatmateShareText, shareOrCopyText } from './shareSummary';

type SummaryTab = 'month' | 'card';
type BreakdownTab = 'category' | 'merchant' | 'app' | 'source';

const CHART_PALETTE = [
  '#0f766e',
  '#14b8a6',
  '#6366f1',
  '#f59e0b',
  '#ec4899',
  '#0ea5e9',
  '#8b5cf6',
  '#10b981',
  '#64748b',
];

const CHART_PALETTE_DARK = [
  '#2dd4bf',
  '#5eead4',
  '#818cf8',
  '#fbbf24',
  '#f472b6',
  '#38bdf8',
  '#a78bfa',
  '#34d399',
  '#94a3b8',
];

export function SummaryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { resolvedTheme } = useTheme();
  const { showToast } = useToast();
  const { user } = useAuth();

  const today = getTodayLocalDate();
  const currentMonth = getYearMonth(today);

  const initialTab: SummaryTab = searchParams.get('tab') === 'card' ? 'card' : 'month';
  const [tab, setTab] = useState<SummaryTab>(initialTab);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    searchParams.get('month') ?? currentMonth,
  );
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('category');
  const [selectedCardId, setSelectedCardId] = useState<string>(searchParams.get('cardId') ?? '');
  const [cardStatementMonth, setCardStatementMonth] = useState<string>(
    searchParams.get('month') ?? currentMonth,
  );
  const [editingDueDate, setEditingDueDate] = useState(false);
  const [dueDateDraft, setDueDateDraft] = useState('');

  // Phase 5 optional AI: Ask My Data (local execution) & Monthly Insights (aggregated totals only)
  const llmConfig = useMemo(() => loadLLMConfig(), []);
  const [askText, setAskText] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState('');
  const [askResult, setAskResult] = useState<AskExecutionResult | null>(null);
  const [insightsNotes, setInsightsNotes] = useState<string[] | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState('');

  const query = useLiveQuery(async () => {
    const [transactions, settings, sources, apps, categories, statementMeta] = await Promise.all([
      listTransactions(),
      getSettings(),
      listPaymentSources({ includeArchived: true }),
      listPaymentApps({ includeArchived: true }),
      listCategories({ includeArchived: true }),
      listCardStatementMeta(),
    ]);
    return { transactions, settings, sources, apps, categories, statementMeta };
  }, []);

  const transactions = query.data?.transactions ?? [];
  const flatmateName = query.data?.settings.flatmateName ?? 'Flatmate';
  const creditCards = useMemo(
    () => (query.data?.sources ?? []).filter((s) => s.type === 'credit_card' && !s.archived),
    [query.data?.sources],
  );
  const catMap = useMemo(
    () => new Map((query.data?.categories ?? []).map((c) => [c.id, c.name])),
    [query.data?.categories],
  );
  const appMap = useMemo(
    () => new Map((query.data?.apps ?? []).map((a) => [a.id, a.name])),
    [query.data?.apps],
  );
  const sourceMap = useMemo(
    () => new Map((query.data?.sources ?? []).map((s) => [s.id, s.name])),
    [query.data?.sources],
  );

  // Sync default selected card when loaded
  useEffect(() => {
    if (!selectedCardId && creditCards.length > 0) {
      const first = creditCards[0]!;
      setSelectedCardId(first.id);
      if (!searchParams.get('month') && first.statementDay) {
        setCardStatementMonth(getStatementMonthForDate(today, first.statementDay));
      }
    }
  }, [creditCards, selectedCardId, searchParams, today]);

  const monthSummary = useMemo(
    () => computeCalendarMonthSummary(transactions, selectedMonth),
    [transactions, selectedMonth],
  );
  const runningBalance = useMemo(() => computeRunningBalance(transactions), [transactions]);

  const selectedCard = creditCards.find((c) => c.id === selectedCardId) ?? creditCards[0];
  const cardSummary = useMemo(() => {
    if (!selectedCard || !selectedCard.statementDay || !selectedCard.dueDay) return null;
    const meta = (query.data?.statementMeta ?? []).find(
      (m) => m.sourceId === selectedCard.id && m.statementMonth === cardStatementMonth,
    );
    return computeCardStatementSummary({
      card: selectedCard,
      statementMonth: cardStatementMonth,
      transactions,
      statementMeta: meta,
    });
  }, [selectedCard, cardStatementMonth, transactions, query.data?.statementMeta]);

  const switchTab = (next: SummaryTab) => {
    setTab(next);
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('tab', next);
      return p;
    }, { replace: true });
  };

  // ECharts options (adaptive to light/dark theme)
  const isDark = resolvedTheme === 'dark';
  const palette = isDark ? CHART_PALETTE_DARK : CHART_PALETTE;
  const textColor = isDark ? '#98a3b6' : '#59606f';
  const splitLineColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(20,23,29,0.07)';
  const tooltipBg = isDark ? '#1a202c' : '#14171d';

  const categoryChartOption = useMemo<EChartsCoreOption>(() => {
    const items = monthSummary.byCategory
      .filter((e) => e.myExpensePaise > 0)
      .map((e) => ({
        name: e.key === 'uncategorized' ? 'Uncategorized' : catMap.get(e.key) ?? 'Other',
        value: e.myExpensePaise / 100,
      }));

    return {
      color: palette,
      tooltip: {
        trigger: 'item',
        backgroundColor: tooltipBg,
        borderWidth: 0,
        textStyle: { color: '#f1f5f9', fontSize: 12 },
        formatter: (params: { name: string; value: number; percent: number }) =>
          `${params.name}<br/><b>${formatPaise(Math.round(params.value * 100))}</b> (${params.percent}%)`,
      },
      series: [
        {
          type: 'pie',
          radius: ['52%', '80%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 8,
            borderColor: isDark ? '#141922' : '#ffffff',
            borderWidth: 3,
          },
          label: {
            show: true,
            color: textColor,
            fontSize: 11,
            formatter: '{b}',
          },
          labelLine: {
            length: 10,
            length2: 8,
          },
          data: items,
        },
      ],
    };
  }, [monthSummary.byCategory, catMap, palette, isDark, textColor, tooltipBg]);

  const dailyChartOption = useMemo<EChartsCoreOption>(() => {
    const { year, month } = parseYearMonth(selectedMonth);
    const numDays = daysInMonth(year, month);
    const dailyTotals = new Array<number>(numDays).fill(0);

    for (const tx of monthSummary.transactions) {
      if (tx.type === 'settlement' || tx.type === 'transfer') continue;
      const dayIdx = Number(tx.date.slice(8, 10)) - 1;
      if (dayIdx >= 0 && dayIdx < numDays) {
        const current = dailyTotals[dayIdx] ?? 0;
        dailyTotals[dayIdx] = current + computeTransactionImpact(tx).myExpensePaise;
      }
    }

    return {
      grid: { top: 18, right: 12, bottom: 26, left: 48 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderWidth: 0,
        textStyle: { color: '#f1f5f9', fontSize: 12 },
        axisPointer: { type: 'shadow' },
        formatter: (params: { name: string; value: number }[]) => {
          const item = params[0];
          if (!item) return '';
          return `Day ${item.name}<br/><b>${formatPaise(Math.round(item.value * 100))}</b>`;
        },
      },
      xAxis: {
        type: 'category',
        data: Array.from({ length: numDays }, (_, i) => String(i + 1)),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisTick: { show: false },
        axisLabel: { color: textColor, fontSize: 10, interval: 4 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: {
          color: textColor,
          fontSize: 10,
          formatter: (val: number) => (val >= 1000 ? `₹${Math.round(val / 1000)}k` : `₹${val}`),
        },
      },
      series: [
        {
          type: 'bar',
          data: dailyTotals.map((paise) => Math.max(0, paise) / 100),
          barMaxWidth: 16,
          itemStyle: {
            color: palette[0],
            borderRadius: [6, 6, 0, 0],
          },
        },
      ],
    };
  }, [selectedMonth, monthSummary.transactions, palette, splitLineColor, textColor, tooltipBg]);

  const activeBreakdown = useMemo<{ entries: BreakdownEntry[]; resolveLabel: (k: string) => string }>(() => {
    switch (breakdownTab) {
      case 'category':
        return {
          entries: monthSummary.byCategory,
          resolveLabel: (k) => (k === 'uncategorized' ? 'Uncategorized' : catMap.get(k) ?? 'Other'),
        };
      case 'merchant':
        return {
          entries: monthSummary.byMerchant,
          resolveLabel: (k) => k,
        };
      case 'app':
        return {
          entries: monthSummary.byApp,
          resolveLabel: (k) => (k === 'unspecified' ? 'Unspecified' : appMap.get(k) ?? 'Other'),
        };
      case 'source':
        return {
          entries: monthSummary.bySource,
          resolveLabel: (k) => (k === 'unspecified' ? 'Unspecified' : sourceMap.get(k) ?? 'Other'),
        };
    }
  }, [breakdownTab, monthSummary, catMap, appMap, sourceMap]);

  const handleShareFlatmate = async () => {
    const text = buildFlatmateShareText({
      summary: monthSummary,
      flatmateName,
      runningBalancePaise: runningBalance,
    });
    try {
      const mode = await shareOrCopyText(
        `Expense summary — ${formatDisplayMonth(selectedMonth)}`,
        text,
      );
      showToast({
        message: mode === 'shared' ? 'Summary shared' : 'Flatmate summary copied to clipboard',
        tone: 'success',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      showToast({ message: 'Could not copy summary', tone: 'danger' });
    }
  };

  const exportMaps = useMemo(
    () => ({
      flatmateName,
      categories: catMap,
      apps: appMap,
      sources: sourceMap,
    }),
    [flatmateName, catMap, appMap, sourceMap],
  );

  const handleExportMonthCsv = () => {
    const csv = buildCalendarMonthCsv(monthSummary, exportMaps);
    triggerFileDownload(csv, `khataflow-month-${selectedMonth}.csv`, 'text/csv;charset=utf-8');
    showToast({ message: 'Monthly CSV exported', tone: 'success' });
  };

  const handleExportMonthPdf = async () => {
    await downloadCalendarMonthPdf(monthSummary, exportMaps);
    showToast({ message: 'Monthly PDF downloaded', tone: 'success' });
  };

  const handleExportCardCsv = () => {
    if (!cardSummary) return;
    const csv = buildCardStatementCsv(cardSummary, exportMaps);
    const slug = cardSummary.cardName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card';
    triggerFileDownload(csv, `khataflow-${slug}-${cardSummary.statementMonth}.csv`, 'text/csv;charset=utf-8');
    showToast({ message: 'Card statement CSV exported', tone: 'success' });
  };

  const handleExportCardPdf = async () => {
    if (!cardSummary) return;
    await downloadCardStatementPdf(cardSummary, exportMaps);
    showToast({ message: 'Card statement PDF downloaded', tone: 'success' });
  };

  const handleAskMyData = async () => {
    const q = askText.trim();
    if (!q || !query.data) return;
    setAskError('');
    setAskResult(null);
    setAskLoading(true);
    try {
      const parsedQuery = await requestAskQuery(
        llmConfig,
        {
          question: q,
          today,
          categories: query.data.categories.filter((c) => !c.archived).map((c) => c.name),
          apps: query.data.apps.filter((a) => !a.archived).map((a) => a.name),
          sources: query.data.sources.filter((s) => !s.archived).map((s) => s.name),
        },
        Boolean(user),
      );
      const result = executeAskQueryLocally({
        query: parsedQuery,
        transactions,
        categories: query.data.categories,
        apps: query.data.apps,
        sources: query.data.sources,
        statementMeta: query.data.statementMeta,
        flatmateName,
        today,
      });
      setAskResult(result);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Could not answer that right now.');
    } finally {
      setAskLoading(false);
    }
  };

  const handleGenerateInsights = async () => {
    if (!query.data) return;
    setInsightsError('');
    setInsightsLoading(true);
    const toRupeeStr = (paise: number) => (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
    const budget = query.data.settings.monthlyBudgetPaise;
    try {
      const res = await requestMonthlyInsights(
        llmConfig,
        {
          month: selectedMonth,
          myExpenseRupees: toRupeeStr(monthSummary.myExpensePaise),
          totalPaidByMeRupees: toRupeeStr(monthSummary.totalPaidByMePaise),
          budgetRupees: budget ? toRupeeStr(budget) : null,
          budgetLeftRupees: budget ? toRupeeStr(budget - monthSummary.myExpensePaise) : null,
          sharedBalanceDeltaRupees: toRupeeStr(monthSummary.expenseBalancePaise),
          categoryTotals: monthSummary.byCategory.slice(0, 10).map((c) => ({
            category: c.key === 'uncategorized' ? 'Uncategorized' : catMap.get(c.key) ?? 'Other',
            amountRupees: toRupeeStr(c.myExpensePaise),
          })),
          cardTotalCount: creditCards.length,
        },
        Boolean(user),
      );
      setInsightsNotes(res.notes);
    } catch (err) {
      setInsightsError(err instanceof Error ? err.message : 'Could not generate insights.');
    } finally {
      setInsightsLoading(false);
    }
  };

  const handleSaveDueDate = async () => {
    if (!selectedCard || !dueDateDraft) return;
    await upsertCardStatementDueDate(selectedCard.id, cardStatementMonth, dueDateDraft);
    setEditingDueDate(false);
    showToast({ message: 'Due date updated for this statement', tone: 'success' });
  };

  const handleMoveStatement = async (tx: Transaction, nextStatementMonth: string) => {
    await updateTransaction(tx.id, {
      type: tx.type,
      date: tx.date,
      amountPaise: tx.amountPaise,
      merchant: tx.merchant,
      categoryId: tx.categoryId,
      paidBy: tx.paidBy,
      appId: tx.appId,
      sourceId: tx.sourceId,
      splitMode: tx.splitMode,
      sharedPaise: tx.sharedPaise,
      statementOverride: nextStatementMonth || undefined,
      refundOf: tx.refundOf,
      note: tx.note,
    });
    showToast({
      message: nextStatementMonth
        ? `Moved to ${formatDisplayMonth(nextStatementMonth)} statement`
        : 'Reset to default billing cycle',
      tone: 'success',
    });
  };

  const maxBreakdownExpense = Math.max(
    1,
    ...activeBreakdown.entries.map((e) => Math.max(0, e.myExpensePaise)),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Analytics"
        title="Summary"
        subtitle="See where every rupee went and exactly what each card bill will ask for."
      />

      {/* Primary tab switcher */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-surface-subtle p-1.5 border border-line max-w-md">
        <button
          type="button"
          onClick={() => switchTab('month')}
          className={`flex items-center justify-center gap-2 rounded-xl min-h-[44px] text-sm font-semibold transition-all cursor-pointer ${
            tab === 'month' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          <Calendar className="h-4 w-4" />
          Calendar month
        </button>
        <button
          type="button"
          onClick={() => switchTab('card')}
          className={`flex items-center justify-center gap-2 rounded-xl min-h-[44px] text-sm font-semibold transition-all cursor-pointer ${
            tab === 'card' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          <CreditCard className="h-4 w-4" />
          Card statement
        </button>
      </div>

      {/* Optional Ask My Data (Phase 5 — executes strictly locally, never sends results to LLM) */}
      {llmConfig.enabled && (
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-accent-ink" />
            <h2 className="text-sm font-semibold">Ask my data</h2>
            <span className="text-[11px] text-ink-soft">· Runs locally on your device</span>
          </div>
          <div className="flex gap-2">
            <Input
              aria-label="Ask my data"
              placeholder='e.g. "grocery spend in December?"'
              value={askText}
              onChange={(e) => setAskText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAskMyData();
                }
              }}
            />
            <Button
              disabled={askLoading || !askText.trim()}
              onClick={() => void handleAskMyData()}
              className="shrink-0"
            >
              {askLoading ? 'Asking…' : 'Ask'}
            </Button>
          </div>
          {askError && (
            <p className="text-xs font-medium text-danger flex flex-wrap items-center gap-2">
              <span>{askError}</span>
              {askError.toLowerCase().includes('settings') && (
                <Link to="/settings" className="underline font-semibold text-accent-ink">
                  Open Settings
                </Link>
              )}
            </p>
          )}
          {askResult && (
            <div className="rounded-2xl bg-accent-soft/60 border border-accent/25 p-4 space-y-1">
              <p className="text-2xl font-bold tabular text-accent-ink">{askResult.headline}</p>
              <p className="text-xs text-ink-muted">{askResult.detail}</p>
              <p className="text-[11px] text-ink-soft">
                {askResult.matchedCount} matched
                {askResult.appliedFilters.length > 0 && ` · ${askResult.appliedFilters.join(' · ')}`}
              </p>
            </div>
          )}
        </Card>
      )}

      {/* ============================ CALENDAR MONTH VIEW ============================ */}
      {tab === 'month' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center rounded-2xl border border-line bg-surface p-1 shadow-xs">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[144px] text-center text-sm font-bold">
                {formatDisplayMonth(selectedMonth)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={handleExportMonthCsv}>
                <Download className="h-4 w-4" />
                CSV
              </Button>
              <Button variant="secondary" onClick={() => void handleExportMonthPdf()}>
                <FileText className="h-4 w-4" />
                PDF
              </Button>
              <Button variant="secondary" onClick={() => void handleShareFlatmate()}>
                <Share2 className="h-4 w-4" />
                Share {flatmateName}
              </Button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-4 sm:p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                Total paid by me
              </p>
              <p className="text-2xl font-bold tabular tracking-[-0.03em] mt-1.5">
                {formatPaise(monthSummary.totalPaidByMePaise)}
              </p>
            </Card>
            <Card className="p-4 sm:p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                My actual expense
              </p>
              <p className="text-2xl font-bold tabular tracking-[-0.03em] mt-1.5 text-accent-ink">
                {formatPaise(monthSummary.myExpensePaise)}
              </p>
            </Card>
            <Card className="p-4 sm:p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                Month split net
              </p>
              <p
                className={`text-2xl font-bold tabular tracking-[-0.03em] mt-1.5 ${
                  monthSummary.expenseBalancePaise > 0
                    ? 'text-accent-ink'
                    : monthSummary.expenseBalancePaise < 0
                      ? 'text-warn'
                      : 'text-ink'
                }`}
              >
                {formatPaise(monthSummary.expenseBalancePaise, { showPlusSign: true })}
              </p>
              <p className="text-[11px] text-ink-soft mt-0.5">
                {monthSummary.expenseBalancePaise > 0
                  ? `${flatmateName} owes`
                  : monthSummary.expenseBalancePaise < 0
                    ? 'You owe'
                    : 'Even'}
              </p>
            </Card>
            <Card className="p-4 sm:p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                Settlements
              </p>
              <p className="text-2xl font-bold tabular tracking-[-0.03em] mt-1.5">
                {formatPaise(monthSummary.settlementBalancePaise, { showPlusSign: true })}
              </p>
              <p className="text-[11px] text-ink-soft mt-0.5">
                {monthSummary.settlements.length} recorded
              </p>
            </Card>
          </div>

          {monthSummary.transactions.length === 0 ? (
            <EmptyState
              icon={<Calendar className="h-6 w-6" />}
              title={`No entries in ${formatDisplayMonth(selectedMonth)}`}
              description="Switch months or add an expense to see charts and category breakdowns."
            />
          ) : (
            <>
              {/* Charts */}
              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="space-y-2">
                  <div>
                    <h2 className="text-base font-semibold">Spend by category</h2>
                    <p className="text-xs text-ink-muted">Your actual expense after splits</p>
                  </div>
                  {monthSummary.byCategory.some((c) => c.myExpensePaise > 0) ? (
                    <EChartBox
                      option={categoryChartOption}
                      height={260}
                      ariaLabel="Category spend donut chart"
                    />
                  ) : (
                    <p className="py-12 text-center text-sm text-ink-muted">No positive expenses to chart.</p>
                  )}
                </Card>

                <Card className="space-y-2">
                  <div>
                    <h2 className="text-base font-semibold">Daily spend</h2>
                    <p className="text-xs text-ink-muted">My expense day by day</p>
                  </div>
                  <EChartBox
                    option={dailyChartOption}
                    height={260}
                    ariaLabel="Daily spend bar chart"
                  />
                </Card>
              </div>

              {/* Category monthly limits */}
              {(() => {
                const limitStatuses = computeCategoryLimitStatuses(
                  query.data?.categories ?? [],
                  monthSummary.byCategory,
                );
                if (limitStatuses.length === 0) return null;
                return (
                  <Card className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold">Category limits</h2>
                      <Link to="/settings" className="text-xs font-semibold text-accent-ink hover:underline">
                        Edit limits
                      </Link>
                    </div>
                    <div className="space-y-3">
                      {limitStatuses.map((item) => (
                        <div key={item.categoryId} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-semibold flex items-center gap-2">
                              {item.categoryName}
                              {item.level !== 'ok' && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                    item.level === 'exceeded'
                                      ? 'bg-danger-soft text-danger'
                                      : 'bg-warn-soft text-warn'
                                  }`}
                                >
                                  {item.percentUsed}%
                                </span>
                              )}
                            </span>
                            <span className="tabular text-xs font-semibold text-ink-muted">
                              {formatPaise(item.spentPaise)} / {formatPaise(item.limitPaise)}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                item.level === 'exceeded'
                                  ? 'bg-danger'
                                  : item.level === 'warning'
                                    ? 'bg-warn'
                                    : 'bg-accent'
                              }`}
                              style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                );
              })()}

              {/* Breakdowns */}
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Breakdown</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['category', 'Category'],
                        ['merchant', 'Merchant'],
                        ['app', 'App'],
                        ['source', 'Source'],
                      ] as const
                    ).map(([value, label]) => (
                      <Chip
                        key={value}
                        selected={breakdownTab === value}
                        onClick={() => setBreakdownTab(value)}
                        className="min-h-[36px] text-xs px-3"
                      >
                        {label}
                      </Chip>
                    ))}
                  </div>
                </div>

                {activeBreakdown.entries.length === 0 ? (
                  <p className="text-sm text-ink-muted py-4">No entries for this breakdown.</p>
                ) : (
                  <div className="space-y-3">
                    {activeBreakdown.entries.map((entry, idx) => {
                      const pct = Math.max(2, Math.round((Math.max(0, entry.myExpensePaise) / maxBreakdownExpense) * 100));
                      return (
                        <div key={entry.key} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <span className="font-semibold truncate">
                              {activeBreakdown.resolveLabel(entry.key)}{' '}
                              <span className="text-xs font-normal text-ink-soft">({entry.count})</span>
                            </span>
                            <div className="text-right shrink-0 tabular">
                              <span className="font-bold">{formatPaise(entry.myExpensePaise)}</span>
                              {entry.amountPaise !== entry.myExpensePaise && (
                                <span className="text-xs text-ink-soft ml-1.5">
                                  of {formatPaise(entry.amountPaise)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: palette[idx % palette.length],
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Optional Monthly Insights (off by default, aggregated totals only) */}
              {llmConfig.enabled && llmConfig.monthlyInsightsEnabled && (
                <Card className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-accent-ink" />
                      <h2 className="text-base font-semibold">Monthly insights</h2>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={insightsLoading}
                      onClick={() => void handleGenerateInsights()}
                      className="min-h-[38px] text-xs px-3"
                    >
                      {insightsLoading ? 'Generating…' : insightsNotes ? 'Refresh' : 'Generate notes'}
                    </Button>
                  </div>
                  <p className="text-xs text-ink-soft">
                    Uses aggregated category totals only — never individual transactions or names.
                  </p>
                  {insightsError && <p className="text-xs font-medium text-danger">{insightsError}</p>}
                  {insightsNotes && (
                    <ul className="space-y-2 list-disc pl-5 text-sm text-ink">
                      {insightsNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}

              {/* Shared items */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-accent-ink" />
                    <h2 className="text-base font-semibold">
                      Shared items ({monthSummary.sharedItems.length})
                    </h2>
                  </div>
                  <Button variant="ghost" className="text-xs px-3 min-h-[38px]" onClick={() => void handleShareFlatmate()}>
                    <Share2 className="h-3.5 w-3.5" />
                    Share
                  </Button>
                </div>

                {monthSummary.sharedItems.length === 0 ? (
                  <p className="text-sm text-ink-muted py-3">
                    No shared expenses recorded in {formatDisplayMonth(selectedMonth)}.
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {monthSummary.sharedItems.map((tx) => {
                      const impact = computeTransactionImpact(tx);
                      return (
                        <Link
                          key={tx.id}
                          to={`/edit/${tx.id}`}
                          className="flex items-center justify-between gap-3 py-3 hover:opacity-80"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{tx.merchant}</p>
                            <p className="text-xs text-ink-muted">
                              {formatDisplayDate(tx.date)} · Paid by{' '}
                              {tx.paidBy === 'me' ? 'Me' : flatmateName} · Total{' '}
                              {formatPaise(tx.amountPaise)}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-bold tabular shrink-0 ${
                              impact.balanceDeltaPaise >= 0 ? 'text-accent-ink' : 'text-warn'
                            }`}
                          >
                            {formatPaise(impact.balanceDeltaPaise, { showPlusSign: true })}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* ============================ CARD STATEMENT VIEW ============================ */}
      {tab === 'card' && (
        <div className="space-y-5">
          {creditCards.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="h-6 w-6" />}
              title="No credit cards configured"
              description="Add a credit card with its statement day and due day in Settings to view billing cycle summaries."
              action={
                <Link to="/settings">
                  <Button>Add card in Settings</Button>
                </Link>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {creditCards.map((card) => (
                    <Chip
                      key={card.id}
                      selected={selectedCard?.id === card.id}
                      onClick={() => setSelectedCardId(card.id)}
                    >
                      <CreditCard className="h-4 w-4 opacity-75" />
                      {card.name}
                    </Chip>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-2xl border border-line bg-surface p-1 shadow-xs">
                  <button
                    type="button"
                    aria-label="Previous statement month"
                    onClick={() => {
                      setEditingDueDate(false);
                      setCardStatementMonth((m) => addMonths(m, -1));
                    }}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[144px] text-center text-sm font-bold">
                    {formatDisplayMonth(cardStatementMonth)}
                  </span>
                  <button
                    type="button"
                    aria-label="Next statement month"
                    onClick={() => {
                      setEditingDueDate(false);
                      setCardStatementMonth((m) => addMonths(m, 1));
                    }}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {cardSummary && (
                <>
                  {/* Card Statement Hero */}
                  <div className="rounded-3xl bg-gradient-to-br from-[#0f292e] via-[#134e4a] to-[#0f766e] p-6 text-white shadow-xl space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/70">
                          {cardSummary.cardName} · Statement
                        </p>
                        <p className="text-4xl sm:text-5xl font-bold tracking-[-0.04em] tabular mt-1.5">
                          {formatPaise(cardSummary.totalToPayBankPaise)}
                        </p>
                        <p className="text-xs text-white/80 mt-1.5 tabular">
                          Cycle: {formatDisplayDate(cardSummary.cycleStartDate)} →{' '}
                          {formatDisplayDate(cardSummary.cycleEndDate)}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-white/12 border border-white/15 px-4 py-3 backdrop-blur-xs min-w-[160px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] uppercase tracking-wide text-white/70">
                            Due date
                          </span>
                          <button
                            type="button"
                            aria-label="Edit due date for this statement"
                            onClick={() => {
                              setDueDateDraft(cardSummary.dueDate);
                              setEditingDueDate((v) => !v);
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="text-lg font-bold tabular mt-0.5">
                          {formatDisplayDate(cardSummary.dueDate)}
                        </p>
                        {cardSummary.isDueDateOverridden && (
                          <p className="text-[10px] text-emerald-200 font-semibold mt-0.5">
                            Edited for this statement
                          </p>
                        )}
                      </div>
                    </div>

                    {editingDueDate && (
                      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-black/25 p-3">
                        <Input
                          type="date"
                          aria-label="Custom due date"
                          value={dueDateDraft}
                          onChange={(e) => setDueDateDraft(e.target.value)}
                          className="max-w-[190px] bg-white text-slate-900 border-0 tabular"
                        />
                        <Button
                          onClick={() => void handleSaveDueDate()}
                          className="bg-white text-teal-900 hover:bg-emerald-50"
                        >
                          Save due date
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => setEditingDueDate(false)}
                          className="text-white hover:bg-white/10"
                        >
                          Cancel
                        </Button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div className="rounded-2xl bg-white/10 p-3.5">
                        <p className="text-[11px] text-white/70">My share inside bill</p>
                        <p className="text-lg font-bold tabular mt-0.5">
                          {formatPaise(cardSummary.mySharePaise)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-white/10 p-3.5">
                        <p className="text-[11px] text-white/70">{flatmateName}&apos;s share inside bill</p>
                        <p className="text-lg font-bold tabular mt-0.5 text-emerald-200">
                          {formatPaise(cardSummary.flatmateSharePaise)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Transactions in this statement */}
                  <Card className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold">
                          Statement transactions ({cardSummary.transactions.length})
                        </h2>
                        <p className="text-xs text-ink-muted mt-0.5">
                          Includes RuPay UPI payments funded by this card. Move any late-posted entry to another statement.
                        </p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <Button variant="secondary" className="min-h-[38px] text-xs px-3" onClick={handleExportCardCsv}>
                          <Download className="h-3.5 w-3.5" />
                          CSV
                        </Button>
                        <Button variant="secondary" className="min-h-[38px] text-xs px-3" onClick={() => void handleExportCardPdf()}>
                          <FileText className="h-3.5 w-3.5" />
                          PDF
                        </Button>
                      </div>
                    </div>

                    {cardSummary.transactions.length === 0 ? (
                      <p className="py-6 text-center text-sm text-ink-muted">
                        No transactions in this billing cycle.
                      </p>
                    ) : (
                      <div className="divide-y divide-line">
                        {cardSummary.transactions.map((tx) => {
                          const prevM = addMonths(cardStatementMonth, -1);
                          const nextM = addMonths(cardStatementMonth, 1);
                          const appName = tx.appId ? appMap.get(tx.appId) : undefined;
                          const impact = computeTransactionImpact(tx);

                          return (
                            <div
                              key={tx.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5"
                            >
                              <Link to={`/edit/${tx.id}`} className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <p className="text-sm font-semibold truncate">{tx.merchant}</p>
                                  {tx.type === 'refund' && (
                                    <span className="rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold uppercase">
                                      Refund
                                    </span>
                                  )}
                                  {tx.statementOverride && (
                                    <span className="rounded-full bg-info-soft text-info px-2 py-0.5 text-[10px] font-bold">
                                      Moved
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-ink-muted mt-0.5">
                                  {[formatDisplayDate(tx.date), appName].filter(Boolean).join(' · ')}
                                  {impact.balanceDeltaPaise !== 0 && (
                                    <> · {flatmateName} share {formatPaise(impact.balanceDeltaPaise)}</>
                                  )}
                                </p>
                              </Link>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                <Select
                                  aria-label={`Move ${tx.merchant} statement`}
                                  value={tx.statementOverride ?? ''}
                                  onChange={(e) => void handleMoveStatement(tx, e.target.value)}
                                  className="min-h-[38px] text-xs py-0 px-2.5 w-auto max-w-[155px]"
                                >
                                  <option value="">Cycle default</option>
                                  <option value={prevM}>Move to {formatDisplayMonth(prevM)}</option>
                                  <option value={cardStatementMonth}>
                                    Keep {formatDisplayMonth(cardStatementMonth)}
                                  </option>
                                  <option value={nextM}>Move to {formatDisplayMonth(nextM)}</option>
                                </Select>
                                <span
                                  className={`text-sm font-bold tabular min-w-[78px] text-right ${
                                    tx.type === 'refund' ? 'text-accent-ink' : 'text-ink'
                                  }`}
                                >
                                  {tx.type === 'refund' ? '-' : ''}
                                  {formatPaise(tx.amountPaise)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
