import {
  Archive,
  ArchiveRestore,
  CreditCard,
  Download,
  Landmark,
  Monitor,
  Moon,
  Pencil,
  Plus,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTheme } from '../../components/ThemeProvider';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, Input, PageHeader, Select } from '../../components/ui';
import { checkBackendHealth } from '../llm/llmClient';
import { loadLLMConfig, saveLLMConfig, type LLMConfig } from '../llm/llmConfig';
import { RecurringSettingsCard } from './RecurringSettingsCard';
import { SavingsGoalsCard } from './SavingsGoalsCard';
import { UpiReceiveCard } from './UpiReceiveCard';
import { ReminderSettingsCard } from '../reminders/ReminderSettingsCard';
import { SecuritySettingsCard } from '../security/SecuritySettingsCard';
import { SyncSettingsCard } from '../sync/SyncSettingsCard';
import {
  createBackupPayload,
  createCategory,
  createPaymentApp,
  createPaymentSource,
  deleteAllData,
  formatUserError,
  getSettings,
  listCategories,
  listPaymentApps,
  listPaymentSources,
  listRecurringExpenses,
  listSavingsGoals,
  markBackupCompleted,
  parseAndValidateBackup,
  restoreFromBackup,
  setCategoryArchived,
  setPaymentAppArchived,
  setPaymentSourceArchived,
  triggerFileDownload,
  updateCategory,
  updatePaymentApp,
  updatePaymentSource,
  updateSettings,
  useLiveQuery,
  type BackupFile,
} from '../../data';
import {
  formatDisplayDate,
  formatPaise,
  getTodayLocalDate,
  parseRupeesToPaise,
  type PaymentSource,
  type PaymentSourceType,
  type ThemePreference,
} from '../../domain';

export function SettingsPage() {
  const { showToast } = useToast();
  const { theme, setTheme } = useTheme();

  const data = useLiveQuery(async () => {
    const [settings, sources, apps, categories, recurring, goals] = await Promise.all([
      getSettings(),
      listPaymentSources({ includeArchived: true }),
      listPaymentApps({ includeArchived: true }),
      listCategories({ includeArchived: true }),
      listRecurringExpenses(),
      listSavingsGoals(),
    ]);
    return { settings, sources, apps, categories, recurring, goals };
  }, []);

  // General settings state
  const [budgetText, setBudgetText] = useState('');
  const [flatmateName, setFlatmateName] = useState('Flatmate');
  const [salaryStartDay, setSalaryStartDay] = useState('1');
  const [reserveBills, setReserveBills] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [generalError, setGeneralError] = useState('');

  useEffect(() => {
    if (!data.data || settingsLoaded) return;
    setBudgetText(
      data.data.settings.monthlyBudgetPaise
        ? String(data.data.settings.monthlyBudgetPaise / 100)
        : '',
    );
    setFlatmateName(data.data.settings.flatmateName);
    setSalaryStartDay(String(data.data.settings.budgetCycleStartDay ?? 1));
    setReserveBills(Boolean(data.data.settings.reserveUpcomingBills));
    setSettingsLoaded(true);
  }, [data.data, settingsLoaded]);

  // Payment source form
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [showSourceForm, setShowSourceForm] = useState(false);
  const [srcName, setSrcName] = useState('');
  const [srcType, setSrcType] = useState<PaymentSourceType>('credit_card');
  const [srcStmtDay, setSrcStmtDay] = useState('14');
  const [srcDueDay, setSrcDueDay] = useState('2');
  const [srcOpeningText, setSrcOpeningText] = useState('');
  const [srcLimitText, setSrcLimitText] = useState('');
  const [srcWaiverText, setSrcWaiverText] = useState('');
  const [srcError, setSrcError] = useState('');

  // App form
  const [editingAppId, setEditingAppId] = useState<string | null>(null);
  const [appName, setAppName] = useState('');
  const [appError, setAppError] = useState('');

  // Category form
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catLimitText, setCatLimitText] = useState('');
  const [catError, setCatError] = useState('');

  // Delete all confirmation
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  // Backup / restore state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupFile | null>(null);
  const [backupError, setBackupError] = useState('');
  const [restoring, setRestoring] = useState(false);

  // LLM settings (off by default, stored in localStorage — never included in JSON backups)
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(() => loadLLMConfig());
  const [consentChecked, setConsentChecked] = useState(() => Boolean(loadLLMConfig().consentAcceptedAt));
  const [llmStatus, setLlmStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [checkingLlm, setCheckingLlm] = useState(false);

  const handleSaveLlm = () => {
    const next: LLMConfig = {
      ...llmConfig,
      enabled: Boolean(llmConfig.enabled && consentChecked),
      consentAcceptedAt: consentChecked
        ? llmConfig.consentAcceptedAt ?? new Date().toISOString()
        : null,
      monthlyInsightsEnabled: Boolean(llmConfig.enabled && consentChecked && llmConfig.monthlyInsightsEnabled),
    };
    saveLLMConfig(next);
    setLlmConfig(next);
    showToast({ message: 'AI settings saved', tone: 'success' });
  };

  const handleTestLlmConnection = async () => {
    setCheckingLlm(true);
    setLlmStatus(null);
    const res = await checkBackendHealth(llmConfig.backendUrl);
    setLlmStatus({ ok: res.ok && Boolean(res.configured), message: res.message });
    setCheckingLlm(false);
  };

  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    setGeneralError('');
    try {
      const monthlyBudgetPaise = budgetText.trim()
        ? parseRupeesToPaise(budgetText)
        : null;
      await updateSettings({
        monthlyBudgetPaise,
        flatmateName: flatmateName.trim(),
        budgetCycleStartDay: Math.min(28, Math.max(1, Number(salaryStartDay) || 1)),
        reserveUpcomingBills: reserveBills,
      });
      showToast({ message: 'Settings saved', tone: 'success' });
    } catch (err) {
      setGeneralError(formatUserError(err, 'Invalid settings.'));
    }
  };

  const openEditSource = (src: PaymentSource) => {
    setEditingSourceId(src.id);
    setSrcName(src.name);
    setSrcType(src.type);
    setSrcStmtDay(String(src.statementDay ?? 14));
    setSrcDueDay(String(src.dueDay ?? 2));
    setSrcOpeningText(src.openingBalancePaise ? String(src.openingBalancePaise / 100) : '');
    setSrcLimitText(src.creditLimitPaise ? String(src.creditLimitPaise / 100) : '');
    setSrcWaiverText(src.annualFeeWaiverPaise ? String(src.annualFeeWaiverPaise / 100) : '');
    setSrcError('');
    setShowSourceForm(true);
  };

  const resetSourceForm = () => {
    setEditingSourceId(null);
    setSrcName('');
    setSrcType('credit_card');
    setSrcStmtDay('14');
    setSrcDueDay('2');
    setSrcOpeningText('');
    setSrcLimitText('');
    setSrcWaiverText('');
    setSrcError('');
    setShowSourceForm(false);
  };

  const handleSaveSource = async (e: FormEvent) => {
    e.preventDefault();
    setSrcError('');
    try {
      const payload = {
        name: srcName.trim(),
        type: srcType,
        statementDay: srcType === 'credit_card' ? Number(srcStmtDay) : undefined,
        dueDay: srcType === 'credit_card' ? Number(srcDueDay) : undefined,
        openingBalancePaise: srcOpeningText.trim()
          ? parseRupeesToPaise(srcOpeningText)
          : undefined,
        creditLimitPaise:
          srcType === 'credit_card' && srcLimitText.trim()
            ? parseRupeesToPaise(srcLimitText)
            : undefined,
        annualFeeWaiverPaise:
          srcType === 'credit_card' && srcWaiverText.trim()
            ? parseRupeesToPaise(srcWaiverText)
            : undefined,
      };
      if (editingSourceId) {
        await updatePaymentSource(editingSourceId, payload);
        showToast({ message: 'Card / account updated', tone: 'success' });
      } else {
        await createPaymentSource(payload);
        showToast({ message: 'Card / account added', tone: 'success' });
      }
      resetSourceForm();
    } catch (err) {
      setSrcError(formatUserError(err, 'Please check the details.'));
    }
  };

  const handleSaveApp = async (e: FormEvent) => {
    e.preventDefault();
    setAppError('');
    try {
      if (editingAppId) {
        await updatePaymentApp(editingAppId, { name: appName.trim() });
        showToast({ message: 'App updated', tone: 'success' });
      } else {
        await createPaymentApp({ name: appName.trim() });
        showToast({ message: 'App added', tone: 'success' });
      }
      setEditingAppId(null);
      setAppName('');
    } catch (err) {
      setAppError(formatUserError(err, 'Enter a valid app name.'));
    }
  };

  const handleSaveCat = async (e: FormEvent) => {
    e.preventDefault();
    setCatError('');
    try {
      const monthlyLimitPaise = catLimitText.trim()
        ? parseRupeesToPaise(catLimitText)
        : undefined;
      if (editingCatId) {
        await updateCategory(editingCatId, { name: catName.trim(), monthlyLimitPaise });
        showToast({ message: 'Category updated', tone: 'success' });
      } else {
        await createCategory({ name: catName.trim(), monthlyLimitPaise });
        showToast({ message: 'Category added', tone: 'success' });
      }
      setEditingCatId(null);
      setCatName('');
      setCatLimitText('');
    } catch (err) {
      setCatError(formatUserError(err, 'Enter a valid category name or limit.'));
    }
  };

  const handleDeleteAll = async () => {
    await deleteAllData();
    setSettingsLoaded(false);
    setConfirmDeleteAll(false);
    showToast({ message: 'All local data cleared', tone: 'success' });
  };

  const handleDownloadBackup = async () => {
    setBackupError('');
    try {
      const payload = await createBackupPayload();
      const stamp = getTodayLocalDate();
      triggerFileDownload(
        JSON.stringify(payload, null, 2),
        `khataflow-backup-${stamp}.json`,
        'application/json',
      );
      await markBackupCompleted();
      showToast({ message: 'Backup downloaded', tone: 'success' });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not create backup.');
    }
  };

  const handlePickBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setBackupError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      setPendingBackup(parsed);
    } catch (err) {
      setPendingBackup(null);
      setBackupError(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackup) return;
    setRestoring(true);
    setBackupError('');
    try {
      await restoreFromBackup(pendingBackup);
      setPendingBackup(null);
      setSettingsLoaded(false);
      showToast({ message: 'Backup restored successfully', tone: 'success' });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      setRestoring(false);
    }
  };

  const themeOptions: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  const sources = data.data?.sources ?? [];
  const apps = data.data?.apps ?? [];
  const categories = data.data?.categories ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        subtitle="Manage your budget, cards, UPI apps, categories, and theme."
      />

      {/* General */}
      <Card className="space-y-5">
        <div>
          <h2 className="text-base font-semibold">General &amp; budget</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Budget counts only your share — never your flatmate’s.
          </p>
        </div>

        <form onSubmit={(e) => void handleSaveGeneral(e)} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field
              label="Monthly budget (₹)"
              htmlFor="set-budget"
              hint={
                data.data?.settings.monthlyBudgetPaise
                  ? `Currently ${formatPaise(data.data.settings.monthlyBudgetPaise)} / month`
                  : 'Leave empty if you don’t want a budget limit.'
              }
            >
              <Input
                id="set-budget"
                type="text"
                inputMode="decimal"
                placeholder="e.g. 25000"
                value={budgetText}
                onChange={(e) => setBudgetText(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Flatmate name" htmlFor="set-flatmate">
              <Input
                id="set-flatmate"
                placeholder="e.g. Rohan"
                value={flatmateName}
                onChange={(e) => setFlatmateName(e.target.value)}
              />
            </Field>
            <Field
              label="Salary / budget cycle start day (1–28)"
              htmlFor="set-cycle-day"
              hint="1 = calendar month, or set your payday (e.g. 28 or 5)."
            >
              <Input
                id="set-cycle-day"
                type="number"
                min={1}
                max={28}
                value={salaryStartDay}
                onChange={(e) => setSalaryStartDay(e.target.value)}
                className="tabular"
              />
            </Field>
            <label className="flex items-start gap-2.5 text-sm cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={reserveBills}
                onChange={(e) => setReserveBills(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-teal-600"
              />
              <span>
                <span className="font-medium block">Reserve upcoming recurring bills</span>
                <span className="text-xs text-ink-muted">
                  Subtract bills due later this cycle before calculating Safe-to-Spend.
                </span>
              </span>
            </label>
          </div>
          {generalError && <p className="text-xs font-medium text-danger">{generalError}</p>}
          <Button type="submit">Save preferences</Button>
        </form>

        <div className="pt-4 border-t border-line space-y-2.5">
          <p className="text-xs font-semibold text-ink-muted">Appearance</p>
          <div className="grid grid-cols-3 gap-2 max-w-sm">
            {themeOptions.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => void setTheme(value)}
                className={`flex items-center justify-center gap-2 rounded-2xl border min-h-[44px] text-sm font-semibold transition-all cursor-pointer ${
                  theme === value
                    ? 'bg-accent-soft text-accent-ink border-accent/50'
                    : 'bg-surface-subtle text-ink-muted border-line hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Cards & Accounts */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Cards, banks &amp; cash</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Use short nicknames only (never store card numbers, CVV, or PINs).
            </p>
          </div>
          {!showSourceForm && (
            <Button
              variant="secondary"
              onClick={() => {
                resetSourceForm();
                setShowSourceForm(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add
            </Button>
          )}
        </div>

        {showSourceForm && (
          <form
            onSubmit={(e) => void handleSaveSource(e)}
            className="rounded-2xl border border-accent/30 bg-accent-soft/30 p-4 space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Nickname" htmlFor="src-name">
                <Input
                  id="src-name"
                  placeholder="e.g. RuPay Coral, Kotak Bank"
                  value={srcName}
                  onChange={(e) => setSrcName(e.target.value)}
                />
              </Field>
              <Field label="Type" htmlFor="src-type">
                <Select
                  id="src-type"
                  value={srcType}
                  onChange={(e) => setSrcType(e.target.value as PaymentSourceType)}
                >
                  <option value="credit_card">Credit card (incl. RuPay)</option>
                  <option value="bank">Bank account</option>
                  <option value="cash">Cash</option>
                </Select>
              </Field>
              {srcType === 'credit_card' && (
                <>
                  <Field label="Statement day (1–31)" htmlFor="src-stmt">
                    <Input
                      id="src-stmt"
                      type="number"
                      min={1}
                      max={31}
                      value={srcStmtDay}
                      onChange={(e) => setSrcStmtDay(e.target.value)}
                      className="tabular"
                    />
                  </Field>
                  <Field label="Due day (1–31)" htmlFor="src-due">
                    <Input
                      id="src-due"
                      type="number"
                      min={1}
                      max={31}
                      value={srcDueDay}
                      onChange={(e) => setSrcDueDay(e.target.value)}
                      className="tabular"
                    />
                  </Field>
                  <Field label="Credit limit (₹, optional)" htmlFor="src-limit">
                    <Input
                      id="src-limit"
                      inputMode="decimal"
                      placeholder="e.g. 50000"
                      value={srcLimitText}
                      onChange={(e) => setSrcLimitText(e.target.value)}
                      className="tabular"
                    />
                  </Field>
                  <Field label="Annual fee waiver target (₹, optional)" htmlFor="src-waiver">
                    <Input
                      id="src-waiver"
                      inputMode="decimal"
                      placeholder="e.g. 100000"
                      value={srcWaiverText}
                      onChange={(e) => setSrcWaiverText(e.target.value)}
                      className="tabular"
                    />
                  </Field>
                </>
              )}
              {srcType !== 'credit_card' && (
                <Field label="Opening balance (₹, optional)" htmlFor="src-opening">
                  <Input
                    id="src-opening"
                    inputMode="decimal"
                    placeholder="e.g. 25000"
                    value={srcOpeningText}
                    onChange={(e) => setSrcOpeningText(e.target.value)}
                    className="tabular"
                  />
                </Field>
              )}
            </div>
            {srcError && <p className="text-xs font-medium text-danger">{srcError}</p>}
            <div className="flex gap-2">
              <Button type="submit">{editingSourceId ? 'Update' : 'Add source'}</Button>
              <Button variant="ghost" onClick={resetSourceForm}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        <div className="divide-y divide-line">
          {sources.map((src) => {
            const Icon =
              src.type === 'credit_card' ? CreditCard : src.type === 'bank' ? Landmark : Wallet;
            return (
              <div
                key={src.id}
                className={`flex items-center justify-between gap-3 py-3 ${src.archived ? 'opacity-55' : ''}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-subtle text-ink-muted">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {src.name}{' '}
                      {src.archived && (
                        <span className="text-[11px] font-medium text-ink-soft">(archived)</span>
                      )}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {src.type === 'credit_card'
                        ? `Credit card · Statement day ${src.statementDay} · Due day ${src.dueDay}`
                        : src.type === 'bank'
                          ? 'Bank account'
                          : 'Cash'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Edit ${src.name}`}
                    onClick={() => openEditSource(src)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${src.archived ? 'Restore' : 'Archive'} ${src.name}`}
                    onClick={() => void setPaymentSourceArchived(src.id, !src.archived)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                  >
                    {src.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Payment apps */}
      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">Payment apps &amp; methods</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Where you initiated the payment (e.g. PhonePe, Google Pay, Kotak UPI).
          </p>
        </div>

        <form onSubmit={(e) => void handleSaveApp(e)} className="flex gap-2">
          <Input
            aria-label="Payment app name"
            placeholder="Add app (e.g. Paytm, Amazon Pay)…"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
          />
          <Button type="submit" className="shrink-0">
            {editingAppId ? 'Update' : 'Add'}
          </Button>
          {editingAppId && (
            <Button
              variant="ghost"
              onClick={() => {
                setEditingAppId(null);
                setAppName('');
              }}
            >
              Cancel
            </Button>
          )}
        </form>
        {appError && <p className="text-xs font-medium text-danger">{appError}</p>}

        <div className="divide-y divide-line">
          {apps.map((app) => (
            <div
              key={app.id}
              className={`flex items-center justify-between gap-3 py-2.5 ${app.archived ? 'opacity-55' : ''}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Smartphone className="h-4 w-4 text-ink-soft shrink-0" />
                <span className="text-sm font-medium truncate">
                  {app.name}{' '}
                  {app.archived && (
                    <span className="text-[11px] text-ink-soft">(archived)</span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Edit ${app.name}`}
                  onClick={() => {
                    setEditingAppId(app.id);
                    setAppName(app.name);
                  }}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`${app.archived ? 'Restore' : 'Archive'} ${app.name}`}
                  onClick={() => void setPaymentAppArchived(app.id, !app.archived)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  {app.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Categories */}
      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">Categories</h2>
          <p className="text-xs text-ink-muted mt-0.5">Group expenses for clean month-end summaries.</p>
        </div>

        <form onSubmit={(e) => void handleSaveCat(e)} className="flex flex-col sm:flex-row gap-2">
          <Input
            aria-label="Category name"
            placeholder="Category name (e.g. Gym)…"
            value={catName}
            onChange={(e) => {
              setCatName(e.target.value);
              if (catError) setCatError('');
            }}
          />
          <Input
            aria-label="Monthly limit in rupees"
            type="text"
            inputMode="decimal"
            placeholder="Limit ₹ (opt.)"
            value={catLimitText}
            onChange={(e) => setCatLimitText(e.target.value)}
            className="sm:max-w-[140px] tabular"
          />
          <div className="flex gap-2 shrink-0">
            <Button type="submit">{editingCatId ? 'Update' : 'Add'}</Button>
            {editingCatId && (
              <Button
                variant="ghost"
                onClick={() => {
                  setEditingCatId(null);
                  setCatName('');
                  setCatLimitText('');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
        {catError && <p className="text-xs font-medium text-danger">{catError}</p>}

        <div className="divide-y divide-line">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className={`flex items-center justify-between gap-3 py-2.5 ${cat.archived ? 'opacity-55' : ''}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Tag className="h-4 w-4 text-ink-soft shrink-0" />
                <div className="min-w-0">
                  <span className="text-sm font-medium truncate block">
                    {cat.name}{' '}
                    {cat.archived && (
                      <span className="text-[11px] text-ink-soft">(archived)</span>
                    )}
                  </span>
                  {cat.monthlyLimitPaise && (
                    <span className="text-[11px] text-ink-soft tabular">
                      Limit: {formatPaise(cat.monthlyLimitPaise)} / month
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Edit ${cat.name}`}
                  onClick={() => {
                    setEditingCatId(cat.id);
                    setCatName(cat.name);
                    setCatLimitText(
                      cat.monthlyLimitPaise
                        ? String(cat.monthlyLimitPaise / 100)
                        : '',
                    );
                  }}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`${cat.archived ? 'Restore' : 'Archive'} ${cat.name}`}
                  onClick={() => void setCategoryArchived(cat.id, !cat.archived)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  {cat.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Phase 7: Recurring expenses (rent, subscriptions) */}
      <RecurringSettingsCard
        rules={data.data?.recurring ?? []}
        categories={categories}
        apps={apps}
        sources={sources}
        flatmateName={flatmateName}
      />

      {/* Phase 7: Savings goals */}
      <SavingsGoalsCard goals={data.data?.goals ?? []} />

      {/* Optional AI Assistant (Phase 5 — off by default) */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold inline-flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent-ink" />
              AI Assistant (Optional · Gemini Free Tier)
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Enables Quick Add, Ask My Data, Screenshot-to-draft, and optional Monthly Insights. Everything else works completely offline without it.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              llmConfig.enabled
                ? 'bg-accent-soft text-accent-ink'
                : 'bg-surface-subtle text-ink-muted'
            }`}
          >
            {llmConfig.enabled ? 'On' : 'Off'}
          </span>
        </div>

        <div className="rounded-2xl border border-warn/40 bg-warn-soft/50 p-3.5 text-xs text-ink leading-relaxed flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-warn shrink-0 mt-0.5" />
          <p>
            <strong>Privacy notice:</strong> On the Gemini API free tier, Google may use submitted content to improve its products. KhataFlow only sends your typed text, today&apos;s date, and names of categories, apps, and card nicknames — never your history, balances, flatmate&apos;s real name, card numbers, or UPI IDs.
          </p>
        </div>

        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => {
              const checked = e.target.checked;
              setConsentChecked(checked);
              if (!checked) {
                setLlmConfig((prev) => ({
                  ...prev,
                  enabled: false,
                  consentAcceptedAt: null,
                  monthlyInsightsEnabled: false,
                }));
              }
            }}
            className="mt-1 h-4 w-4 accent-teal-600"
          />
          <span>I understand the free-tier notice and choose to enable optional AI features.</span>
        </label>

        <div className="space-y-2.5 pl-6">
          <label className={`flex items-center gap-2.5 text-sm ${consentChecked ? 'cursor-pointer' : 'opacity-50'}`}>
            <input
              type="checkbox"
              disabled={!consentChecked}
              checked={llmConfig.enabled}
              onChange={(e) => setLlmConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 accent-teal-600"
            />
            <span>Enable Quick Add, Ask My Data &amp; Screenshot to draft</span>
          </label>
          <label className={`flex items-center gap-2.5 text-sm ${consentChecked && llmConfig.enabled ? 'cursor-pointer' : 'opacity-50'}`}>
            <input
              type="checkbox"
              disabled={!consentChecked || !llmConfig.enabled}
              checked={llmConfig.monthlyInsightsEnabled}
              onChange={(e) =>
                setLlmConfig((prev) => ({ ...prev, monthlyInsightsEnabled: e.target.checked }))
              }
              className="h-4 w-4 accent-teal-600"
            />
            <span>Enable Monthly Insights (sends aggregated totals only)</span>
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 pt-1">
          <Field label="FastAPI backend URL" htmlFor="llm-url">
            <Input
              id="llm-url"
              placeholder="http://localhost:8000"
              value={llmConfig.backendUrl}
              onChange={(e) => setLlmConfig((prev) => ({ ...prev, backendUrl: e.target.value }))}
            />
          </Field>
          <Field label="Secret access token (optional when signed in)" htmlFor="llm-token" hint="Leave blank if you’re signed in with your account. Stored locally only.">
            <Input
              id="llm-token"
              type="password"
              placeholder="Matches server API_ACCESS_TOKEN"
              value={llmConfig.accessToken}
              onChange={(e) => setLlmConfig((prev) => ({ ...prev, accessToken: e.target.value }))}
            />
          </Field>
        </div>

        {llmStatus && (
          <p className={`text-xs font-medium ${llmStatus.ok ? 'text-accent-ink' : 'text-warn'}`}>
            {llmStatus.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={handleSaveLlm}>Save AI settings</Button>
          <Button variant="secondary" disabled={checkingLlm} onClick={() => void handleTestLlmConnection()}>
            {checkingLlm ? 'Checking…' : 'Test server connection'}
          </Button>
        </div>
      </Card>

      {/* Receive UPI ID & QR (shared privately with connected friends for 1-tap Pay) */}
      <UpiReceiveCard settings={data.data?.settings} />

      {/* Split Reminders & Browser Notifications */}
      <ReminderSettingsCard settings={data.data?.settings} />

      {/* Optional Cloud Sync & Multi-User Account (Phase 6) */}
      <SyncSettingsCard />

      {/* Phase 14 Security: Encrypted .kfbak backups, PIN app lock & active devices */}
      <SecuritySettingsCard />

      {/* Data, Backup & Restore */}
      <Card className="space-y-5">
        <div>
          <h2 className="text-base font-semibold">Backup, restore &amp; storage</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            All data stays on this device in IndexedDB. Export a JSON backup to move between devices or keep a safe copy.
          </p>
          {data.data?.settings.lastBackupAt && (
            <p className="text-xs text-accent-ink font-medium mt-1.5">
              Last backup:{' '}
              {formatDisplayDate(getTodayLocalDate(new Date(data.data.settings.lastBackupAt)))}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button onClick={() => void handleDownloadBackup()}>
            <Download className="h-4 w-4" />
            Download backup (JSON)
          </Button>
          <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-4 w-4" />
            Restore backup
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handlePickBackupFile(e)}
            className="hidden"
            aria-label="Choose backup JSON file"
          />
        </div>

        {backupError && (
          <p role="alert" className="text-xs font-medium text-danger">
            {backupError}
          </p>
        )}

        {pendingBackup && (
          <div className="rounded-2xl border border-warn/40 bg-warn-soft/50 p-4 space-y-3">
            <p className="text-sm font-semibold text-ink">
              Overwrite local data with this backup?
            </p>
            <p className="text-xs text-ink-muted tabular">
              Version {pendingBackup.version} · {pendingBackup.data.transactions.length} transactions ·{' '}
              {pendingBackup.data.paymentSources.length} cards/accounts ·{' '}
              {pendingBackup.data.paymentApps.length} apps ·{' '}
              {pendingBackup.data.categories.length} categories
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={restoring} onClick={() => void handleConfirmRestore()}>
                {restoring ? 'Restoring…' : 'Confirm overwrite & restore'}
              </Button>
              <Button variant="secondary" onClick={() => setPendingBackup(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-line space-y-3">
          {!confirmDeleteAll ? (
            <Button variant="danger" onClick={() => setConfirmDeleteAll(true)}>
              <Trash2 className="h-4 w-4" />
              Delete all data
            </Button>
          ) : (
            <div className="rounded-2xl bg-danger-soft p-4 space-y-3">
              <p className="text-sm font-semibold text-danger">
                Delete every transaction, card, app, and setting on this device?
              </p>
              <p className="text-xs text-ink-muted">
                This cannot be undone unless you have a JSON backup. Starter apps and categories will be restored afterward.
              </p>
              <div className="flex gap-2">
                <Button variant="danger" onClick={() => void handleDeleteAll()}>
                  Yes, delete everything
                </Button>
                <Button variant="secondary" onClick={() => setConfirmDeleteAll(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
