import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  ReceiptText,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { displayNameFromEmail } from '../sync/syncClient';
import { ImportStatementModal } from './ImportStatementModal';
import { Button, Card, Chip, EmptyState, Input, PageHeader, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import {
  getSettings,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listPeople,
  listTransactions,
  restoreTransaction,
  softDeleteTransaction,
  useLiveQuery,
} from '../../data';
import {
  addMonths,
  computeTransactionImpact,
  formatDisplayDate,
  formatDisplayMonth,
  formatPaise,
  getTodayLocalDate,
  getYearMonth,
  parseNaturalHistoryFilter,
  type LocalDate,
  type Transaction,
} from '../../domain';

type SharedFilter = 'all' | 'shared' | 'only_mine' | 'flatmate_paid' | 'settlement' | 'refund' | 'transfer';

export function HistoryPage() {
  const { showToast } = useToast();
  const today = getTodayLocalDate();
  const currentMonth = getYearMonth(today);

  const [monthFilter, setMonthFilter] = useState<string>(currentMonth);
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [appFilter, setAppFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [sharedFilter, setSharedFilter] = useState<SharedFilter>('all');
  const [importOpen, setImportOpen] = useState(false);

  const query = useLiveQuery(async () => {
    const [transactions, categories, apps, sources, people, settings] = await Promise.all([
      listTransactions(),
      listCategories({ includeArchived: true }),
      listPaymentApps({ includeArchived: true }),
      listPaymentSources({ includeArchived: true }),
      listPeople({ includeArchived: true }),
      getSettings(),
    ]);
    return { transactions, categories, apps, sources, people, settings };
  }, []);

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
  const peopleMap = useMemo(
    () => new Map((query.data?.people ?? []).map((p) => [p.id, p.name])),
    [query.data?.people],
  );
  const flatmateName = query.data?.settings.flatmateName ?? 'Flatmate';

  const activeFilterCount =
    (categoryFilter ? 1 : 0) +
    (appFilter ? 1 : 0) +
    (sourceFilter ? 1 : 0) +
    (sharedFilter !== 'all' ? 1 : 0);

  const parsedNl = useMemo(
    () =>
      parseNaturalHistoryFilter(
        search,
        query.data?.categories ?? [],
        query.data?.people ?? [],
        today,
      ),
    [search, query.data?.categories, query.data?.people, today],
  );

  const filtered = useMemo(() => {
    const all = query.data?.transactions ?? [];
    const effectiveMonth = parsedNl.month ?? (monthFilter === 'all' ? undefined : monthFilter);
    const term = parsedNl.chips.length > 0 ? (parsedNl.queryText ?? '') : search.trim().toLowerCase();

    return all.filter((tx) => {
      if (effectiveMonth && getYearMonth(tx.date) !== effectiveMonth) return false;
      if (categoryFilter && tx.categoryId !== categoryFilter) return false;
      if (parsedNl.categoryId && tx.categoryId !== parsedNl.categoryId) return false;
      if (parsedNl.personId && tx.splitWithId !== parsedNl.personId) return false;
      if (parsedNl.minAmountPaise !== undefined && tx.amountPaise < parsedNl.minAmountPaise) return false;
      if (parsedNl.maxAmountPaise !== undefined && tx.amountPaise > parsedNl.maxAmountPaise) return false;
      if (parsedNl.sharedOnly && tx.splitMode === 'only_mine' && tx.paidBy === 'me') return false;
      if (appFilter && tx.appId !== appFilter) return false;
      if (sourceFilter && tx.sourceId !== sourceFilter) return false;

      if (sharedFilter === 'shared' && (tx.splitMode === 'only_mine' || tx.type === 'settlement' || tx.type === 'transfer')) {
        return false;
      }
      if (sharedFilter === 'only_mine' && (tx.splitMode !== 'only_mine' || tx.paidBy !== 'me' || tx.type !== 'expense')) {
        return false;
      }
      if (sharedFilter === 'flatmate_paid' && tx.paidBy !== 'flatmate') return false;
      if (sharedFilter === 'settlement' && tx.type !== 'settlement') return false;
      if (sharedFilter === 'refund' && tx.type !== 'refund') return false;
      if (sharedFilter === 'transfer' && tx.type !== 'transfer') return false;

      if (term) {
        const hay = [
          tx.merchant,
          tx.note,
          (tx.tags ?? []).join(' '),
          tx.categoryId ? catMap.get(tx.categoryId) ?? '' : '',
          tx.appId ? appMap.get(tx.appId) ?? '' : '',
          tx.sourceId ? sourceMap.get(tx.sourceId) ?? '' : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }

      return true;
    });
  }, [query.data?.transactions, monthFilter, categoryFilter, appFilter, sourceFilter, sharedFilter, search, parsedNl, catMap, appMap, sourceMap]);

  const groupedByDate = useMemo(() => {
    const map = new Map<LocalDate, Transaction[]>();
    for (const tx of filtered) {
      const list = map.get(tx.date);
      if (list) list.push(tx);
      else map.set(tx.date, [tx]);
    }
    return Array.from(map.entries()).map(([date, items]) => {
      const dayMyExpense = items.reduce((sum, tx) => sum + computeTransactionImpact(tx).myExpensePaise, 0);
      return { date, items, dayMyExpense };
    });
  }, [filtered]);

  const totalMyExpense = useMemo(
    () => filtered.reduce((sum, tx) => sum + computeTransactionImpact(tx).myExpensePaise, 0),
    [filtered],
  );

  const handleDelete = async (tx: Transaction) => {
    await softDeleteTransaction(tx.id);
    showToast({
      message: `Deleted ${tx.merchant || tx.type}`,
      actionLabel: 'Undo',
      onAction: async () => {
        await restoreTransaction(tx.id);
      },
    });
  };

  const clearFilters = () => {
    setCategoryFilter('');
    setAppFilter('');
    setSourceFilter('');
    setSharedFilter('all');
    setSearch('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Ledger"
        title="History"
        subtitle={
          monthFilter === 'all'
            ? `${filtered.length} entries · My expense ${formatPaise(totalMyExpense)}`
            : `${formatDisplayMonth(monthFilter)} · ${filtered.length} entries · My expense ${formatPaise(totalMyExpense)}`
        }
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" />
              <span className="hidden sm:inline">Import CSV / PDF</span>
              <span className="sm:hidden">Import</span>
            </Button>
            <Link to="/add" className="hidden sm:inline-flex">
              <Button>
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </Link>
          </div>
        }
      />

      {/* Search + Month switcher */}
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-soft pointer-events-none" />
            <Input
              aria-label="Search transactions"
              placeholder='Try "ashu food > 500 last month" or merchant…'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 pr-9"
            />
            {parsedNl.chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {parsedNl.chips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full bg-accent-soft border border-accent/25 px-2.5 py-0.5 text-[10px] font-bold text-accent-ink"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            )}
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-ink-soft hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-2xl border border-line bg-surface-subtle p-0.5 flex-1 sm:flex-none">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setMonthFilter((m) => addMonths(m === 'all' ? currentMonth : m, -1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMonthFilter((m) => (m === 'all' ? currentMonth : 'all'))}
                className="min-w-[122px] px-2 text-xs sm:text-sm font-semibold text-ink cursor-pointer whitespace-nowrap"
                title="Click to toggle all months"
              >
                {monthFilter === 'all' ? 'All months' : formatDisplayMonth(monthFilter)}
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setMonthFilter((m) => addMonths(m === 'all' ? currentMonth : m, 1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`inline-flex items-center gap-1.5 rounded-2xl border px-3.5 min-h-[44px] text-sm font-semibold transition-colors cursor-pointer ${
                showFilters || activeFilterCount > 0
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-subtle text-ink hover:border-line-strong'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Filter</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent text-accent-contrast text-[11px] font-bold px-1">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="pt-3 border-t border-line space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <Select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="">All categories</option>
                {(query.data?.categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by payment app"
                value={appFilter}
                onChange={(e) => setAppFilter(e.target.value)}
              >
                <option value="">All apps / methods</option>
                {(query.data?.apps ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by payment source"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
              >
                <option value="">All cards / accounts</option>
                {(query.data?.sources ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['all', 'All'],
                  ['shared', 'Shared'],
                  ['only_mine', 'Only mine'],
                  ['flatmate_paid', `Paid by ${flatmateName}`],
                  ['refund', 'Refunds'],
                  ['settlement', 'Settlements'],
                  ['transfer', 'Transfers'],
                ] as const
              ).map(([value, label]) => (
                <Chip
                  key={value}
                  selected={sharedFilter === value}
                  onClick={() => setSharedFilter(value)}
                  className="min-h-[38px] text-xs px-3"
                >
                  {label}
                </Chip>
              ))}
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-accent-ink hover:underline px-2 min-h-[38px] cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Transaction list */}
      {groupedByDate.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" />}
          title="No transactions found"
          description={
            search || activeFilterCount > 0
              ? 'Try clearing your search or filters to see more entries.'
              : 'Record your first coffee, grocery order, or split bill in under 10 seconds.'
          }
          action={
            search || activeFilterCount > 0 ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Link to="/add">
                <Button>
                  <Plus className="h-4 w-4" />
                  Add transaction
                </Button>
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(({ date, items, dayMyExpense }) => (
            <section key={date} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                  {date === today ? `Today · ${formatDisplayDate(date)}` : formatDisplayDate(date)}
                </h2>
                <span className="text-xs font-semibold tabular text-ink-muted">
                  {formatPaise(dayMyExpense)}
                </span>
              </div>

              <div className="card-surface rounded-3xl divide-y divide-line overflow-hidden">
                {items.map((tx) => {
                  const impact = computeTransactionImpact(tx);
                  const categoryName = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                  const appName = tx.appId ? appMap.get(tx.appId) : undefined;
                  const sourceName = tx.sourceId ? sourceMap.get(tx.sourceId) : undefined;
                  const partnerLabel =
                    (tx.splitWithId ? peopleMap.get(tx.splitWithId) : undefined) ??
                    (tx.sharedPartnerEmail ? displayNameFromEmail(tx.sharedPartnerEmail) : flatmateName);
                  const paymentTrail =
                    tx.paidBy === 'flatmate' && tx.type !== 'settlement'
                      ? `Paid by ${partnerLabel}`
                      : [appName, sourceName].filter(Boolean).join(' · ');

                  return (
                    <div
                      key={tx.id}
                      className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-subtle/50 transition-colors"
                    >
                      <Link
                        to={`/edit/${tx.id}`}
                        className="flex items-center gap-3.5 flex-1 min-w-0"
                      >
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold ${
                            tx.type === 'refund'
                              ? 'bg-accent-soft text-accent-ink'
                              : tx.type === 'settlement'
                                ? 'bg-info-soft text-info'
                                : tx.type === 'transfer'
                                  ? 'bg-surface-subtle text-ink-muted'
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

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="text-[15px] font-semibold text-ink truncate">
                              {tx.merchant || tx.type}
                            </p>
                            {tx.type === 'refund' && (
                              <span className="shrink-0 rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold uppercase">
                                Refund
                              </span>
                            )}
                            {tx.type === 'settlement' && (
                              <span className="shrink-0 rounded-full bg-info-soft text-info px-2 py-0.5 text-[10px] font-bold uppercase">
                                Settle
                              </span>
                            )}
                            {tx.type === 'transfer' && (
                              <span className="shrink-0 rounded-full bg-surface-subtle text-ink-muted px-2 py-0.5 text-[10px] font-bold uppercase">
                                Transfer
                              </span>
                            )}
                            {tx.splitMode !== 'only_mine' && tx.type === 'expense' && (
                              <span className="shrink-0 rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold">
                                {tx.splitWithId && peopleMap.get(tx.splitWithId)
                                  ? `${peopleMap.get(tx.splitWithId)} · `
                                  : ''}
                                {tx.splitMode === 'half' ? '50/50' : 'Split'}
                              </span>
                            )}
                            {tx.sharedFromPartner && (
                              <span className="shrink-0 rounded-full bg-warn-soft text-warn px-2 py-0.5 text-[10px] font-bold">
                                Added by {partnerLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-muted truncate mt-0.5">
                            {[categoryName, paymentTrail].filter(Boolean).join(' · ') || tx.note || 'No details'}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p
                            className={`text-[15px] font-bold tabular ${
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
                          {(tx.type === 'expense' || tx.type === 'refund') &&
                            (tx.splitMode !== 'only_mine' || tx.paidBy === 'flatmate') && (
                              <p className="text-[11px] font-medium tabular text-ink-soft mt-0.5">
                                {impact.balanceDeltaPaise > 0
                                  ? `Get ${formatPaise(impact.balanceDeltaPaise)}`
                                  : impact.balanceDeltaPaise < 0
                                    ? `Owe ${formatPaise(Math.abs(impact.balanceDeltaPaise))}`
                                    : ''}
                              </p>
                            )}
                        </div>
                      </Link>

                      {!tx.sharedFromPartner && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(tx)}
                          aria-label={`Delete ${tx.merchant || tx.type}`}
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-soft hover:bg-danger-soft hover:text-danger transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <ImportStatementModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingTransactions={query.data?.transactions ?? []}
        sources={query.data?.sources ?? []}
        categories={query.data?.categories ?? []}
      />
    </div>
  );
}
