import {
  AlertTriangle,
  Calculator,
  Clock,
  CreditCard,
  Download,
  FileCheck2,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input, PageHeader } from '../../components/ui';
import {
  advanceEmiPaidMonth,
  createEmiPlan,
  createWishlistCooldown,
  formatUserError,
  listCategories,
  listEmiPlans,
  listPaymentSources,
  listRecurringExpenses,
  listSavingsGoals,
  listTransactions,
  listWishlistCooldowns,
  softDeleteEmiPlan,
  triggerFileDownload,
  updateTransaction,
  updateWishlistStatus,
  useLiveQuery,
} from '../../data';
import {
  computeAccountBalances,
  computeBuyOrWaitImpact,
  computeEmiReality,
  computeTransactionImpact,
  detectSpendingAnomalies,
  formatPaise,
  getTodayLocalDate,
  parseRupeesToPaise,
  rankCardsForPurchase,
  simulateGoalTimeline,
} from '../../domain';

type ToolTab = 'cards' | 'anomalies' | 'subs' | 'emi' | 'claims' | 'whatif';

export function ToolsPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState<ToolTab>('cards');
  const today = getTodayLocalDate();
  const currentYear = Number(today.slice(0, 4));
  const currentYm = today.slice(0, 7);

  // Smart card picker
  const [purchaseText, setPurchaseText] = useState('5000');

  // EMI form
  const [emiName, setEmiName] = useState('');
  const [emiPrincipal, setEmiPrincipal] = useState('');
  const [emiRate, setEmiRate] = useState('14');
  const [emiTenure, setEmiTenure] = useState('12');
  const [emiFee, setEmiFee] = useState('199');
  const [emiDiscount, setEmiDiscount] = useState('0');

  // What-if & Buy-or-Wait
  const [cutPct, setCutPct] = useState(25);
  const [monthlySaveText, setMonthlySaveText] = useState('5000');
  const [wishName, setWishName] = useState('');
  const [wishPrice, setWishPrice] = useState('');

  const data = useLiveQuery(async () => {
    const [sources, txs, categories, recurring, goals, emis, wishlist] = await Promise.all([
      listPaymentSources(),
      listTransactions(),
      listCategories(),
      listRecurringExpenses(),
      listSavingsGoals(),
      listEmiPlans(),
      listWishlistCooldowns(),
    ]);
    return { sources, txs, categories, recurring, goals, emis, wishlist };
  }, []);

  const sources = useMemo(() => data.data?.sources ?? [], [data.data?.sources]);
  const txs = useMemo(() => data.data?.txs ?? [], [data.data?.txs]);
  const categories = useMemo(() => data.data?.categories ?? [], [data.data?.categories]);
  const recurring = useMemo(() => data.data?.recurring ?? [], [data.data?.recurring]);
  const goals = useMemo(() => data.data?.goals ?? [], [data.data?.goals]);
  const emis = useMemo(() => data.data?.emis ?? [], [data.data?.emis]);
  const wishlist = useMemo(() => data.data?.wishlist ?? [], [data.data?.wishlist]);

  const balances = useMemo(
    () => computeAccountBalances(sources, txs, currentYear),
    [sources, txs, currentYear],
  );
  const cardRecs = useMemo(() => {
    let amt: number;
    try {
      amt = parseRupeesToPaise(purchaseText || '0');
    } catch {
      amt = 0;
    }
    return rankCardsForPurchase(sources, txs, today, amt);
  }, [sources, txs, today, purchaseText]);

  const anomalies = useMemo(
    () => detectSpendingAnomalies(txs, categories, recurring, today),
    [txs, categories, recurring, today],
  );

  const taggedClaims = useMemo(
    () => txs.filter((t) => (t.tags?.length ?? 0) > 0),
    [txs],
  );

  const monthlySpendPaise = useMemo(
    () =>
      txs
        .filter((t) => t.date.startsWith(currentYm) && t.type === 'expense')
        .reduce((s, t) => s + computeTransactionImpact(t).myExpensePaise, 0),
    [txs, currentYm],
  );

  const topGoal = goals[0];
  const whatIf = useMemo(() => {
    let saveP: number;
    try {
      saveP = parseRupeesToPaise(monthlySaveText || '0');
    } catch {
      saveP = 500000;
    }
    return simulateGoalTimeline({
      targetPaise: topGoal?.targetPaise ?? 5000000,
      currentSavedPaise: topGoal?.savedPaise ?? 0,
      monthlySavingPaise: saveP,
      monthlyCategorySpendPaise: monthlySpendPaise,
      cutPercent: cutPct,
      currentMonth: currentYm,
    });
  }, [topGoal, monthlySaveText, monthlySpendPaise, cutPct, currentYm]);

  const handleAddEmi = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createEmiPlan({
        name: emiName.trim(),
        principalPaise: parseRupeesToPaise(emiPrincipal),
        annualInterestBps: Math.round((Number(emiRate) || 0) * 100),
        tenureMonths: Math.max(1, Number(emiTenure) || 12),
        paidMonths: 0,
        processingFeePaise: emiFee.trim() ? parseRupeesToPaise(emiFee) : 0,
        gstOnInterestBps: 1800,
        noCostDiscountPaise: emiDiscount.trim() ? parseRupeesToPaise(emiDiscount) : 0,
        startDate: today,
        active: true,
      });
      setEmiName('');
      setEmiPrincipal('');
      showToast({ message: 'EMI plan added!', tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err), tone: 'danger' });
    }
  };

  const handleAddCooldown = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const pricePaise = parseRupeesToPaise(wishPrice);
      const impact = computeBuyOrWaitImpact({
        pricePaise,
        safeToSpendPerDayPaise: Math.max(10000, Math.floor(monthlySpendPaise / 30)),
        monthlySavingPaise: 500000,
      });
      await createWishlistCooldown({
        name: wishName,
        pricePaise,
        unlockAt: impact.cooldownUnlockIso,
      });
      setWishName('');
      setWishPrice('');
      showToast({ message: '48-hour cool-down timer started!', tone: 'success' });
    } catch (err) {
      showToast({ message: formatUserError(err), tone: 'danger' });
    }
  };

  const tabs: Array<{ id: ToolTab; label: string; icon: typeof CreditCard }> = [
    { id: 'cards', label: 'Cards & Picker', icon: CreditCard },
    { id: 'anomalies', label: `Alerts (${anomalies.length})`, icon: AlertTriangle },
    { id: 'subs', label: 'Subscriptions', icon: Repeat },
    { id: 'emi', label: 'EMI Reality', icon: Calculator },
    { id: 'claims', label: 'Tax & Claims', icon: FileCheck2 },
    { id: 'whatif', label: 'What-If & Wait', icon: Sparkles },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Smart Finance Hub"
        title="Tools"
        subtitle="Card picker, utilization, anomaly guard, subscriptions, EMI GST reality, tax claims, and What-If simulations — all 100% free & offline."
      />

      <div className="flex flex-wrap gap-1.5">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 min-h-[40px] text-xs font-semibold border cursor-pointer transition-all ${
              tab === id
                ? 'bg-accent text-accent-contrast border-accent'
                : 'bg-surface border-line text-ink-muted hover:text-ink'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Cards & Balances + Smart Card Picker */}
      {tab === 'cards' && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-base font-bold">Live Balances &amp; Card Utilization</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {balances.map((b) => (
                <div key={b.sourceId} className="rounded-2xl border border-line bg-surface-subtle/60 p-3.5 space-y-1.5">
                  <p className="text-xs font-semibold text-ink-muted">{b.name} · {b.type.replace('_', ' ')}</p>
                  <p className="text-lg font-bold tabular">{formatPaise(b.currentBalancePaise)}</p>
                  {b.utilizationPercent !== undefined && (
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-line overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            b.utilizationLevel === 'high'
                              ? 'bg-danger'
                              : b.utilizationLevel === 'caution'
                                ? 'bg-warn'
                                : 'bg-accent'
                          }`}
                          style={{ width: `${Math.min(100, b.utilizationPercent)}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-ink-soft">
                        {b.utilizationPercent}% used of {formatPaise(b.creditLimitPaise ?? 0)}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base font-bold">Smart Card Picker — Which card to use today?</h2>
            <div className="max-w-xs">
              <Field label="Planned purchase (₹)" htmlFor="picker-amt">
                <Input
                  id="picker-amt"
                  inputMode="decimal"
                  value={purchaseText}
                  onChange={(e) => setPurchaseText(e.target.value)}
                  className="tabular"
                />
              </Field>
            </div>
            {cardRecs.length === 0 ? (
              <p className="text-xs text-ink-muted">Add a credit card with statement &amp; due days in Settings to get smart recommendations.</p>
            ) : (
              <div className="space-y-2">
                {cardRecs.map((rec, idx) => (
                  <div
                    key={rec.sourceId}
                    className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${
                      idx === 0 ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface-subtle/50'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold">
                        {idx === 0 ? '🏆 Best pick: ' : ''}{rec.name}
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">{rec.reasons.join(' · ')}</p>
                    </div>
                    <span className="text-xs font-bold text-accent-ink tabular">
                      {rec.interestFreeDays} days free
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Anomaly & Duplicate Guard */}
      {tab === 'anomalies' && (
        <Card className="space-y-3">
          <h2 className="text-base font-bold">Anomaly &amp; Duplicate Charge Guard</h2>
          {anomalies.length === 0 ? (
            <p className="text-sm text-accent-ink font-medium">No duplicates, spikes, or bill hikes detected! ✨</p>
          ) : (
            <div className="space-y-2">
              {anomalies.map((a) => (
                <div key={a.id} className="rounded-2xl border border-warn/35 bg-warn-soft/40 p-3.5">
                  <p className="text-sm font-bold text-ink">{a.title}</p>
                  <p className="text-xs text-ink-muted mt-0.5">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Subscription Radar */}
      {tab === 'subs' && (
        <Card className="space-y-3">
          <h2 className="text-base font-bold">Subscription Radar</h2>
          {recurring.length === 0 ? (
            <p className="text-xs text-ink-muted">Add recurring bills or subscriptions in Settings to see annualized cost here.</p>
          ) : (
            <div className="space-y-2">
              {recurring.map((r) => {
                const annual =
                  r.frequency === 'monthly'
                    ? r.amountPaise * 12
                    : r.frequency === 'weekly'
                      ? r.amountPaise * 52
                      : r.amountPaise;
                return (
                  <div key={r.id} className="rounded-2xl border border-line bg-surface-subtle/60 p-3.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold">{r.name}</p>
                      <p className="text-xs text-ink-muted">{r.merchant} · {r.frequency} · Next: {r.nextDueDate}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold tabular">{formatPaise(r.amountPaise)}</p>
                      <p className="text-[11px] text-ink-soft tabular">{formatPaise(annual)}/yr</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* EMI Reality Tracker */}
      {tab === 'emi' && (
        <div className="space-y-4">
          <Card>
            <form onSubmit={(e) => void handleAddEmi(e)} className="space-y-3">
              <h2 className="text-base font-bold">Add EMI / No-Cost EMI Check</h2>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="Name" htmlFor="emi-name">
                  <Input id="emi-name" required placeholder="iPhone 16 EMI" value={emiName} onChange={(e) => setEmiName(e.target.value)} />
                </Field>
                <Field label="Principal (₹)" htmlFor="emi-p">
                  <Input id="emi-p" required inputMode="decimal" placeholder="60000" value={emiPrincipal} onChange={(e) => setEmiPrincipal(e.target.value)} />
                </Field>
                <Field label="Interest (% p.a.)" htmlFor="emi-r">
                  <Input id="emi-r" inputMode="decimal" value={emiRate} onChange={(e) => setEmiRate(e.target.value)} />
                </Field>
                <Field label="Months" htmlFor="emi-n">
                  <Input id="emi-n" inputMode="numeric" value={emiTenure} onChange={(e) => setEmiTenure(e.target.value)} />
                </Field>
                <Field label="Processing fee (₹)" htmlFor="emi-fee">
                  <Input id="emi-fee" inputMode="decimal" value={emiFee} onChange={(e) => setEmiFee(e.target.value)} />
                </Field>
                <Field label="No-cost discount (₹)" htmlFor="emi-disc">
                  <Input id="emi-disc" inputMode="decimal" value={emiDiscount} onChange={(e) => setEmiDiscount(e.target.value)} />
                </Field>
              </div>
              <Button type="submit"><Plus className="h-4 w-4" /> Save EMI</Button>
            </form>
          </Card>

          <div className="space-y-2.5">
            {emis.map((plan) => {
              const info = computeEmiReality(plan);
              return (
                <Card key={plan.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">{plan.name}</p>
                    <p className="text-xs text-ink-muted tabular">
                      {formatPaise(info.monthlyEmiPaise)}/mo · {info.remainingMonths} mo left · GST on interest: {formatPaise(info.totalGstOnInterestPaise)} · True extra cost: <strong>{formatPaise(info.trueExtraCostPaise)}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" className="min-h-[34px] text-xs px-3" onClick={() => void advanceEmiPaidMonth(plan.id)}>
                      Mark 1 paid
                    </Button>
                    <button
                      type="button"
                      onClick={() => void softDeleteEmiPlan(plan.id)}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-ink-soft hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Tax & Reimbursement Vault */}
      {tab === 'claims' && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Tax &amp; Work Reimbursement Vault</h2>
            {taggedClaims.length > 0 && (
              <Button
                variant="secondary"
                className="min-h-[34px] text-xs px-3"
                onClick={() => {
                  const esc = (v: string) => {
                    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
                    return `"${safe.replace(/"/g, '""')}"`;
                  };
                  const rows = [
                    ['Date', 'Merchant', 'Amount (INR)', 'Tags', 'Claim Status', 'Note'].join(','),
                    ...taggedClaims.map((t) =>
                      [
                        esc(t.date),
                        esc(t.merchant),
                        (t.amountPaise / 100).toFixed(2),
                        esc((t.tags ?? []).join('; ')),
                        esc(t.reimbursementStatus ?? ''),
                        esc(t.note),
                      ].join(','),
                    ),
                  ];
                  triggerFileDownload(
                    rows.join('\n'),
                    `khataflow-claims-${today}.csv`,
                    'text/csv;charset=utf-8',
                  );
                  showToast({ message: 'Claims pack CSV downloaded!', tone: 'success' });
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV pack
              </Button>
            )}
          </div>
          {taggedClaims.length === 0 ? (
            <p className="text-xs text-ink-muted">
              Tag any transaction with <strong>Work Claim</strong>, <strong>HRA</strong>, <strong>80C</strong>, <strong>80D</strong>, or <strong>Medical</strong> when adding/editing to track and export it here.
            </p>
          ) : (
            <div className="space-y-2">
              {taggedClaims.map((t) => (
                <div key={t.id} className="rounded-2xl border border-line bg-surface-subtle/60 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{t.merchant}</p>
                    <p className="text-xs text-ink-muted">{t.date} · {t.tags?.join(', ')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {t.tags?.includes('Work Claim') && (
                      <button
                        type="button"
                        onClick={() => {
                          const order = ['pending', 'submitted', 'reimbursed'] as const;
                          const curIdx = order.indexOf(t.reimbursementStatus ?? 'pending');
                          const next = order[(curIdx + 1) % order.length]!;
                          void updateTransaction(t.id, {
                            type: t.type,
                            date: t.date,
                            amountPaise: t.amountPaise,
                            merchant: t.merchant,
                            categoryId: t.categoryId,
                            paidBy: t.paidBy,
                            appId: t.appId,
                            sourceId: t.sourceId,
                            splitMode: t.splitMode,
                            sharedPaise: t.sharedPaise,
                            statementOverride: t.statementOverride,
                            refundOf: t.refundOf,
                            splitWithId: t.splitWithId,
                            paysStatementSourceId: t.paysStatementSourceId,
                            paysStatementMonth: t.paysStatementMonth,
                            originalCurrency: t.originalCurrency,
                            originalAmountMinor: t.originalAmountMinor,
                            fxRateNote: t.fxRateNote,
                            tags: t.tags,
                            reimbursementStatus: next,
                            note: t.note,
                          });
                        }}
                        className="rounded-lg bg-accent-soft text-accent-ink px-2.5 py-1 text-[11px] font-bold capitalize cursor-pointer"
                      >
                        {t.reimbursementStatus ?? 'pending'}
                      </button>
                    )}
                    <span className="text-sm font-bold tabular">{formatPaise(t.amountPaise)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* What-If Simulator & Buy-or-Wait Cooldown */}
      {tab === 'whatif' && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-base font-bold">What-If Goal Simulator</h2>
            <p className="text-xs text-ink-muted">
              Target: <strong>{topGoal ? `${topGoal.name} (${formatPaise(topGoal.targetPaise)})` : '₹50,000 example goal'}</strong>
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Current monthly savings (₹)" htmlFor="wi-save">
                <Input id="wi-save" inputMode="decimal" value={monthlySaveText} onChange={(e) => setMonthlySaveText(e.target.value)} />
              </Field>
              <Field label={`Cut spending by ${cutPct}%`} htmlFor="wi-cut">
                <input id="wi-cut" type="range" min={5} max={60} step={5} value={cutPct} onChange={(e) => setCutPct(Number(e.target.value))} className="w-full accent-teal-600 mt-2" />
              </Field>
            </div>
            <div className="rounded-2xl bg-accent-soft/45 border border-accent/30 p-3.5 text-sm">
              <p>
                Boost: <strong>+{formatPaise(whatIf.monthlyBoostPaise)}/mo</strong> → Goal ETA:{' '}
                <strong>{whatIf.simulatedEtaMonth ?? '—'}</strong>{' '}
                {whatIf.monthsSaved > 0 && <span className="text-accent-ink font-bold">({whatIf.monthsSaved} months faster!)</span>}
              </p>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base font-bold inline-flex items-center gap-2">
              <Clock className="h-4 w-4 text-accent-ink" />
              Buy-or-Wait 48-Hour Impulse Pause
            </h2>
            <form onSubmit={(e) => void handleAddCooldown(e)} className="grid sm:grid-cols-[1fr_140px_auto] gap-2">
              <Input required placeholder="e.g. Headphones" value={wishName} onChange={(e) => setWishName(e.target.value)} />
              <Input required inputMode="decimal" placeholder="₹ Price" value={wishPrice} onChange={(e) => setWishPrice(e.target.value)} />
              <Button type="submit">Start 48h timer</Button>
            </form>
            <div className="space-y-2">
              {wishlist.map((w) => {
                const unlocked = Date.now() >= new Date(w.unlockAt).getTime();
                return (
                  <div key={w.id} className="rounded-xl border border-line bg-surface-subtle/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-sm">{w.name} — {formatPaise(w.pricePaise)}</p>
                      <p className="text-ink-muted">
                        Status: <strong>{w.status}</strong> · {unlocked ? 'Cool-down finished!' : `Unlocks ${w.unlockAt.slice(0, 16).replace('T', ' ')}`}
                      </p>
                    </div>
                    {w.status === 'cooling' && (
                      <div className="flex gap-1.5">
                        <Button variant="secondary" className="min-h-[32px] px-2.5 text-[11px]" onClick={() => void updateWishlistStatus(w.id, 'skipped')}>
                          Skip &amp; save
                        </Button>
                        <Button className="min-h-[32px] px-2.5 text-[11px]" onClick={() => void updateWishlistStatus(w.id, 'bought')}>
                          Buy
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
