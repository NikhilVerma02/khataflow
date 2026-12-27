import {
  Check,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Card, Chip, Field, Input, Select } from '../../components/ui';
import {
  createRecurringExpense,
  formatUserError,
  logRecurringExpenseNow,
  setRecurringActive,
  skipRecurringOccurrence,
  softDeleteRecurringExpense,
  updateRecurringExpense,
} from '../../data';
import {
  computeMonthlyRecurringEquivalent,
  formatDisplayDate,
  formatPaise,
  getTodayLocalDate,
  parseLocalDate,
  parseRupeesToPaise,
  type Category,
  type PaidBy,
  type PaymentApp,
  type PaymentSource,
  type RecurringExpense,
  type RecurringFrequency,
  type SplitMode,
} from '../../domain';

export function RecurringSettingsCard({
  rules,
  categories,
  apps,
  sources,
  flatmateName,
}: {
  rules: RecurringExpense[];
  categories: Category[];
  apps: PaymentApp[];
  sources: PaymentSource[];
  flatmateName: string;
}) {
  const { showToast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [merchant, setMerchant] = useState('');
  const [amountText, setAmountText] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [nextDueDate, setNextDueDate] = useState(getTodayLocalDate);
  const [dayOfMonth, setDayOfMonth] = useState(() => String(parseLocalDate(getTodayLocalDate()).day));
  const [categoryId, setCategoryId] = useState('');
  const [paidBy, setPaidBy] = useState<PaidBy>('me');
  const [appId, setAppId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [splitMode, setSplitMode] = useState<SplitMode>('only_mine');
  const [sharedText, setSharedText] = useState('');
  const [error, setError] = useState('');

  const monthlyCommitment = useMemo(() => computeMonthlyRecurringEquivalent(rules), [rules]);

  const activeCats = categories.filter((c) => !c.archived);
  const activeApps = apps.filter((a) => !a.archived);
  const activeSources = sources.filter((s) => !s.archived);

  const resetForm = () => {
    const today = getTodayLocalDate();
    setEditingId(null);
    setName('');
    setMerchant('');
    setAmountText('');
    setFrequency('monthly');
    setNextDueDate(today);
    setDayOfMonth(String(parseLocalDate(today).day));
    setCategoryId(activeCats[0]?.id ?? '');
    setPaidBy('me');
    setAppId(activeApps[0]?.id ?? '');
    setSourceId(activeSources[0]?.id ?? '');
    setSplitMode('only_mine');
    setSharedText('');
    setError('');
    setShowForm(false);
  };

  const openEdit = (r: RecurringExpense) => {
    setEditingId(r.id);
    setName(r.name);
    setMerchant(r.merchant);
    setAmountText(
      r.amountPaise % 100 === 0
        ? String(r.amountPaise / 100)
        : (r.amountPaise / 100).toFixed(2),
    );
    setFrequency(r.frequency);
    setNextDueDate(r.nextDueDate);
    setDayOfMonth(String(r.dayOfMonth));
    setCategoryId(r.categoryId ?? '');
    setPaidBy(r.paidBy);
    setAppId(r.appId ?? '');
    setSourceId(r.sourceId ?? '');
    setSplitMode(r.splitMode);
    setSharedText(
      r.splitMode === 'partial'
        ? r.sharedPaise % 100 === 0
          ? String(r.sharedPaise / 100)
          : (r.sharedPaise / 100).toFixed(2)
        : '',
    );
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const amountPaise = parseRupeesToPaise(amountText);
      const sharedPaise =
        splitMode === 'partial'
          ? parseRupeesToPaise(sharedText)
          : splitMode === 'half'
            ? amountPaise
            : 0;
      const payload = {
        name: name.trim(),
        merchant: (merchant.trim() || name.trim()),
        amountPaise,
        categoryId: categoryId || undefined,
        paidBy,
        appId: paidBy === 'flatmate' ? undefined : appId || undefined,
        sourceId: paidBy === 'flatmate' ? undefined : sourceId || undefined,
        splitMode,
        sharedPaise,
        frequency,
        dayOfMonth: Number(dayOfMonth),
        nextDueDate,
        note: '',
        active: true,
      };
      if (editingId) {
        await updateRecurringExpense(editingId, payload);
        showToast({ message: 'Recurring expense updated', tone: 'success' });
      } else {
        await createRecurringExpense(payload);
        showToast({ message: 'Recurring expense added', tone: 'success' });
      }
      resetForm();
    } catch (err) {
      setError(formatUserError(err, 'Please check all fields.'));
    }
  };

  const handleLog = async (r: RecurringExpense) => {
    try {
      const res = await logRecurringExpenseNow(r.id);
      showToast({
        message: `Logged ${r.name} · Next due ${formatDisplayDate(res.rule.nextDueDate)}`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Could not log recurring expense.',
        tone: 'danger',
      });
    }
  };

  const handleSkip = async (r: RecurringExpense) => {
    try {
      const updated = await skipRecurringOccurrence(r.id);
      showToast({
        message: `Skipped ${r.name} · Next due ${formatDisplayDate(updated.nextDueDate)}`,
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Could not skip.',
        tone: 'danger',
      });
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold inline-flex items-center gap-2">
            <Repeat className="h-4 w-4 text-accent-ink" />
            Recurring expenses
          </h2>
          <p className="text-xs text-ink-muted mt-0.5 tabular">
            Rent, subscriptions, wifi &amp; maids.
            {rules.length > 0 && ` Est. your share: ${formatPaise(monthlyCommitment)} / month.`}
          </p>
        </div>
        {!showForm && (
          <Button
            variant="secondary"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add
          </Button>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-2xl border border-accent/30 bg-accent-soft/30 p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Name" htmlFor="rec-name">
              <Input
                id="rec-name"
                placeholder="e.g. Flat Rent, Netflix"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Merchant (optional)" htmlFor="rec-merchant">
              <Input
                id="rec-merchant"
                placeholder="Defaults to name"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
            </Field>
            <Field label="Amount (₹)" htmlFor="rec-amount">
              <Input
                id="rec-amount"
                type="text"
                inputMode="decimal"
                placeholder="e.g. 18000"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Frequency" htmlFor="rec-freq">
              <Select
                id="rec-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </Field>
            <Field label="Next due date" htmlFor="rec-due">
              <Input
                id="rec-due"
                type="date"
                value={nextDueDate}
                onChange={(e) => {
                  setNextDueDate(e.target.value);
                  try {
                    setDayOfMonth(String(parseLocalDate(e.target.value).day));
                  } catch {
                    // ignore partial input
                  }
                }}
                className="tabular"
              />
            </Field>
            {frequency !== 'weekly' && (
              <Field label="Day of month (1–31)" htmlFor="rec-dom" hint="Clamped in shorter months like Feb.">
                <Input
                  id="rec-dom"
                  type="number"
                  min={1}
                  max={31}
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  className="tabular"
                />
              </Field>
            )}
            <Field label="Category" htmlFor="rec-cat">
              <Select
                id="rec-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Uncategorized</option>
                {activeCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Who pays?">
              <div className="flex gap-2">
                <Chip selected={paidBy === 'me'} onClick={() => setPaidBy('me')} className="min-h-[40px] text-xs px-3">
                  Me
                </Chip>
                <Chip selected={paidBy === 'flatmate'} onClick={() => setPaidBy('flatmate')} className="min-h-[40px] text-xs px-3">
                  {flatmateName}
                </Chip>
              </div>
            </Field>

            {paidBy === 'me' && (
              <>
                <Field label="Paid via" htmlFor="rec-app">
                  <Select id="rec-app" value={appId} onChange={(e) => setAppId(e.target.value)}>
                    <option value="">Unspecified</option>
                    {activeApps.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Paid from" htmlFor="rec-source">
                  <Select id="rec-source" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                    <option value="">Unspecified</option>
                    {activeSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}

            <Field label="Split" className="sm:col-span-2">
              <div className="flex flex-wrap gap-2">
                <Chip selected={splitMode === 'only_mine'} onClick={() => setSplitMode('only_mine')} className="min-h-[38px] text-xs px-3">
                  {paidBy === 'flatmate' ? 'For me' : 'Only mine'}
                </Chip>
                <Chip selected={splitMode === 'half'} onClick={() => setSplitMode('half')} className="min-h-[38px] text-xs px-3">
                  Split 50/50
                </Chip>
                <Chip selected={splitMode === 'partial'} onClick={() => setSplitMode('partial')} className="min-h-[38px] text-xs px-3">
                  Part of it
                </Chip>
              </div>
            </Field>

            {splitMode === 'partial' && (
              <Field label="Shared amount S (₹)" htmlFor="rec-shared">
                <Input
                  id="rec-shared"
                  type="text"
                  inputMode="decimal"
                  value={sharedText}
                  onChange={(e) => setSharedText(e.target.value)}
                  className="tabular"
                />
              </Field>
            )}
          </div>

          {error && <p className="text-xs font-medium text-danger">{error}</p>}

          <div className="flex gap-2 pt-1">
            <Button type="submit">{editingId ? 'Update rule' : 'Save recurring'}</Button>
            <Button variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {rules.length === 0 ? (
        <p className="text-xs text-ink-soft py-2">
          No recurring bills added yet. Add rent or subscriptions for one-tap logging on Home when due.
        </p>
      ) : (
        <div className="divide-y divide-line">
          {rules.map((r) => (
            <div
              key={r.id}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 ${
                !r.active ? 'opacity-55' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold truncate">{r.name}</p>
                  <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                    {r.frequency}
                  </span>
                  {r.splitMode !== 'only_mine' && (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent-ink">
                      {r.splitMode === 'half' ? '50/50' : 'Split'}
                    </span>
                  )}
                  {!r.active && (
                    <span className="text-[11px] text-ink-soft">(paused)</span>
                  )}
                </div>
                <p className="text-xs text-ink-muted tabular mt-0.5">
                  {formatPaise(r.amountPaise)} · Next due {formatDisplayDate(r.nextDueDate)}
                  {r.paidBy === 'flatmate' ? ` · Paid by ${flatmateName}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Log now"
                  aria-label={`Log ${r.name} now`}
                  onClick={() => void handleLog(r)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-accent-ink hover:bg-accent-soft cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Skip occurrence"
                  aria-label={`Skip ${r.name}`}
                  onClick={() => void handleSkip(r)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title={r.active ? 'Pause' : 'Resume'}
                  aria-label={`${r.active ? 'Pause' : 'Resume'} ${r.name}`}
                  onClick={() => void setRecurringActive(r.id, !r.active)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
                >
                  {r.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  aria-label={`Edit ${r.name}`}
                  onClick={() => openEdit(r)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${r.name}`}
                  onClick={() => void softDeleteRecurringExpense(r.id)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft hover:bg-danger-soft hover:text-danger cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
