import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Landmark,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  Trash2,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FancySelect } from '../../components/FancySelect';
import { Button, Card, Field, Input } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { useAuth } from '../auth/AuthContext';
import { addReminder, loadReminderPrefs } from '../reminders/remindersStore';
import { shareOrCopyText } from '../summary/shareSummary';
import { requestQuickAddDraft } from '../llm/llmClient';
import { loadLLMConfig } from '../llm/llmConfig';
import { ItemizedSplitModal } from '../llm/ItemizedSplitModal';
import { ScreenshotModal } from '../llm/ScreenshotModal';
import { VoiceMicButton } from '../llm/VoiceMicButton';
import {
  evaluateMultiSplit,
  ME_MEMBER_ID,
  MultiSplitBuilder,
  type MultiSplitState,
} from './MultiSplitBuilder';
import {
  createTransaction,
  formatUserError,
  getMerchantMemory,
  getSettings,
  getTransactionById,
  listCategories,
  listMerchantSuggestions,
  listPaymentApps,
  listPaymentSources,
  listPeople,
  restoreTransaction,
  softDeleteTransaction,
  updateTransaction,
  useLiveQuery,
} from '../../data';
import {
  computeTransactionImpact,
  formatDisplayMonth,
  formatPaise,
  getStatementMonthForDate,
  getTodayLocalDate,
  parseRupeesToPaise,
  predictCategoryId,
  resolveSharedPaise,
  type PaidBy,
  type ReimbursementStatus,
  type SplitMode,
  type TransactionType,
} from '../../domain';

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'refund', label: 'Refund' },
  { value: 'settlement', label: 'Settlement' },
  { value: 'transfer', label: 'Bill transfer' },
];

const SPLIT_OPTIONS: { value: SplitMode; label: string }[] = [
  { value: 'only_mine', label: 'Only mine' },
  { value: 'half', label: 'Split 50/50' },
  { value: 'partial', label: 'Part of it' },
];

function paiseToInput(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? String(rupees) : `${rupees}.${String(rem).padStart(2, '0')}`;
}

export function AddTransactionPage() {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const { user } = useAuth();
  const amountRef = useRef<HTMLInputElement>(null);

  const refsQuery = useLiveQuery(
    async () => {
      const [settings, sources, apps, categories, people, merchants, existing] = await Promise.all([
        getSettings(),
        listPaymentSources({ includeArchived: true }),
        listPaymentApps({ includeArchived: true }),
        listCategories({ includeArchived: true }),
        listPeople({ includeArchived: true }),
        listMerchantSuggestions(),
        id ? getTransactionById(id) : Promise.resolve(undefined),
      ]);
      return { settings, sources, apps, categories, people, merchants, existing };
    },
    [id],
  );

  const initialType = (searchParams.get('type') as TransactionType | null) ?? 'expense';
  const [type, setType] = useState<TransactionType>(
    TYPE_OPTIONS.some((t) => t.value === initialType) ? initialType : 'expense',
  );
  const [amountText, setAmountText] = useState('');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(getTodayLocalDate);
  const [categoryId, setCategoryId] = useState('');
  const [paidBy, setPaidBy] = useState<PaidBy>('me');
  const [appId, setAppId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [splitMode, setSplitMode] = useState<SplitMode>('only_mine');
  const [splitWithId, setSplitWithId] = useState('');
  const [sharedText, setSharedText] = useState('');
  const [statementOverride, setStatementOverride] = useState('');
  const [paysStatementSourceId, setPaysStatementSourceId] = useState('');
  const [paysStatementMonth, setPaysStatementMonth] = useState('');
  const [originalCurrency, setOriginalCurrency] = useState('');
  const [originalAmountText, setOriginalAmountText] = useState('');
  const [fxRateNote, setFxRateNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [reimbursementStatus, setReimbursementStatus] = useState<ReimbursementStatus>('pending');
  const [note, setNote] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [appliedMemoryFor, setAppliedMemoryFor] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [itemizedOpen, setItemizedOpen] = useState(false);
  const [multiSplit, setMultiSplit] = useState<MultiSplitState>({
    enabled: false,
    mode: 'equal',
    selectedIds: [],
    weights: {},
  });

  // Quick Add (Phase 5 optional LLM — fills form draft only, never auto-saves)
  const llmConfig = useMemo(() => loadLLMConfig(), []);
  const [quickText, setQuickText] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState('');
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [sharedScreenshot, setSharedScreenshot] = useState<File | null>(null);

  // Pick up Android PWA Share Target screenshot from local Cache Storage (if present)
  useEffect(() => {
    if (searchParams.get('shared') !== 'screenshot' || typeof caches === 'undefined') return;
    let active = true;
    (async () => {
      try {
        const cache = await caches.open('khataflow-shared-image');
        const res = await cache.match('latest-screenshot');
        if (!res) return;
        const blob = await res.blob();
        await cache.delete('latest-screenshot');
        if (active) {
          const file = new File([blob], 'shared-payment.png', { type: blob.type || 'image/png' });
          setSharedScreenshot(file);
          setScreenshotOpen(true);
        }
      } catch {
        // Ignore cache access errors
      }
    })();
    return () => {
      active = false;
    };
  }, [searchParams]);

  const handleQuickAdd = async (textOverride?: string) => {
    const raw = (textOverride ?? quickText).trim();
    if (!raw || !refsQuery.data) return;
    setQuickError('');
    setQuickLoading(true);
    try {
      const draft = await requestQuickAddDraft(
        llmConfig,
        {
          text: raw,
          today: getTodayLocalDate(),
          categories: refsQuery.data.categories.filter((c) => !c.archived).map((c) => c.name),
          apps: refsQuery.data.apps.filter((a) => !a.archived).map((a) => a.name),
          sources: refsQuery.data.sources.filter((s) => !s.archived).map((s) => s.name),
        },
        Boolean(user),
      );

      setType('expense');
      if (draft.amount) setAmountText(draft.amount);
      if (draft.merchant) setMerchant(draft.merchant);
      if (draft.date) setDate(draft.date);
      if (draft.paidBy) setPaidBy(draft.paidBy);
      if (draft.category) {
        const match = refsQuery.data.categories.find(
          (c) => c.name.toLowerCase() === draft.category!.toLowerCase(),
        );
        if (match) setCategoryId(match.id);
      }
      if (draft.app && draft.paidBy !== 'flatmate') {
        const match = refsQuery.data.apps.find(
          (a) => a.name.toLowerCase() === draft.app!.toLowerCase(),
        );
        if (match) setAppId(match.id);
      }
      if (draft.source && draft.paidBy !== 'flatmate') {
        const match = refsQuery.data.sources.find(
          (s) => s.name.toLowerCase() === draft.source!.toLowerCase(),
        );
        if (match) setSourceId(match.id);
      }
      if (draft.splitMode) setSplitMode(draft.splitMode);
      if (draft.splitMode === 'partial' && draft.sharedAmount) {
        setSharedText(draft.sharedAmount);
      }
      setErrors({});
      showToast({
        message: 'Draft filled — review and tap Save to confirm',
        tone: 'success',
      });
    } catch (err) {
      // Keep the user's typed text intact on any failure
      setQuickError(err instanceof Error ? err.message : 'Quick add failed. Type manually below.');
    } finally {
      setQuickLoading(false);
    }
  };

  useEffect(() => {
    if (!refsQuery.data || hydrated) return;
    const { existing, sources, apps, categories, people } = refsQuery.data;
    if (isEditing && existing) {
      setType(existing.type);
      setAmountText(paiseToInput(existing.amountPaise));
      setMerchant(existing.merchant);
      setDate(existing.date);
      setCategoryId(existing.categoryId ?? '');
      setPaidBy(existing.paidBy);
      setAppId(existing.appId ?? '');
      setSourceId(existing.sourceId ?? '');
      setSplitMode(existing.splitMode);
      setSplitWithId(existing.splitWithId ?? people.find((p) => !p.archived)?.id ?? '');
      setSharedText(existing.splitMode === 'partial' ? paiseToInput(existing.sharedPaise) : '');
      setStatementOverride(existing.statementOverride ?? '');
      setPaysStatementSourceId(existing.paysStatementSourceId ?? '');
      setPaysStatementMonth(existing.paysStatementMonth ?? '');
      setOriginalCurrency(existing.originalCurrency ?? '');
      setOriginalAmountText(
        existing.originalAmountMinor !== undefined ? String(existing.originalAmountMinor / 100) : '',
      );
      setFxRateNote(existing.fxRateNote ?? '');
      setTags(existing.tags ?? []);
      setReimbursementStatus(existing.reimbursementStatus ?? 'pending');
      setNote(existing.note);
      if (
        existing.note ||
        existing.statementOverride ||
        existing.paysStatementSourceId ||
        existing.originalCurrency ||
        (existing.tags?.length ?? 0) > 0
      ) {
        setShowMore(true);
      }
      setHydrated(true);
    } else if (!isEditing) {
      const firstActiveCat = categories.find((c) => !c.archived);
      const firstActiveApp = apps.find((a) => !a.archived);
      const firstActiveSource = sources.find((s) => !s.archived);
      const firstActivePerson = people.find((p) => !p.archived);
      if (firstActiveCat) setCategoryId(firstActiveCat.id);
      if (firstActiveApp) setAppId(firstActiveApp.id);
      if (firstActiveSource) setSourceId(firstActiveSource.id);
      if (firstActivePerson) setSplitWithId(firstActivePerson.id);
      setHydrated(true);
      window.setTimeout(() => amountRef.current?.focus(), 60);
    }
  }, [refsQuery.data, hydrated, isEditing]);

  const applyMerchantDefaults = async (name: string) => {
    if (isEditing || (type !== 'expense' && type !== 'refund')) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const mem = await getMerchantMemory(trimmed);
    if (!mem) {
      // Offline self-learning auto-categorizer fallback (Phase 12)
      const guess = predictCategoryId(
        trimmed,
        [],
        refsQuery.data?.categories ?? [],
      );
      if (guess) setCategoryId(guess);
      return;
    }
    if (mem.categoryId) setCategoryId(mem.categoryId);
    if (mem.paidBy) setPaidBy(mem.paidBy);
    if (mem.paidBy !== 'flatmate') {
      if (mem.appId) setAppId(mem.appId);
      if (mem.sourceId) setSourceId(mem.sourceId);
    }
    if (isEditing && mem.splitMode) setSplitMode(mem.splitMode);
    setAppliedMemoryFor(mem.merchant);
  };

  const visibleSources = useMemo(() => {
    const all = refsQuery.data?.sources ?? [];
    return all.filter((s) => !s.archived || s.id === sourceId);
  }, [refsQuery.data?.sources, sourceId]);

  const visibleApps = useMemo(() => {
    const all = refsQuery.data?.apps ?? [];
    return all.filter((a) => !a.archived || a.id === appId);
  }, [refsQuery.data?.apps, appId]);

  const visibleCategories = useMemo(() => {
    const all = refsQuery.data?.categories ?? [];
    return all.filter((c) => !c.archived || c.id === categoryId);
  }, [refsQuery.data?.categories, categoryId]);

  const visiblePeople = useMemo(() => {
    const all = refsQuery.data?.people ?? [];
    return all.filter((p) => !p.archived || p.id === splitWithId);
  }, [refsQuery.data?.people, splitWithId]);

  const selectedPerson = visiblePeople.find((p) => p.id === splitWithId) ?? visiblePeople[0];
  const flatmateName = selectedPerson?.name ?? refsQuery.data?.settings.flatmateName ?? 'Flatmate';
  const needsPersonPicker =
    type === 'settlement' ||
    ((type === 'expense' || type === 'refund') &&
      (paidBy === 'flatmate' || (isEditing && splitMode !== 'only_mine')));
  const selectedSource = visibleSources.find((s) => s.id === sourceId);

  const cycleHint = useMemo(() => {
    if (
      paidBy === 'flatmate' ||
      type === 'settlement' ||
      selectedSource?.type !== 'credit_card' ||
      !selectedSource.statementDay
    ) {
      return null;
    }
    try {
      const month = getStatementMonthForDate(
        date,
        selectedSource.statementDay,
        statementOverride || undefined,
      );
      return formatDisplayMonth(month);
    } catch {
      return null;
    }
  }, [paidBy, type, selectedSource, date, statementOverride]);

  const livePreview = useMemo(() => {
    if (!amountText.trim()) return null;
    try {
      const amountPaise = parseRupeesToPaise(amountText);
      if (amountPaise <= 0) return null;
      if (type === 'settlement') {
        const impact = computeTransactionImpact({
          type,
          amountPaise,
          paidBy,
          splitMode: 'only_mine',
          sharedPaise: 0,
        });
        return { amountPaise, impact };
      }
      if (type === 'transfer') {
        return {
          amountPaise,
          impact: { myExpensePaise: 0, balanceDeltaPaise: 0, cardImpactPaise: 0, flatmateSharePaise: 0 },
        };
      }
      // New Add flow: read directly from MultiSplitBuilder so top pill always matches checkboxes
      if (!isEditing && (type === 'expense' || type === 'refund')) {
        if (!multiSplit.enabled) {
          const sign = type === 'refund' ? -1 : 1;
          return {
            amountPaise,
            impact: {
              myExpensePaise: sign * amountPaise,
              balanceDeltaPaise: 0,
              cardImpactPaise: paidBy === 'me' ? sign * amountPaise : 0,
              flatmateSharePaise: 0,
            },
            label: undefined as string | undefined,
          };
        }
        const ev = evaluateMultiSplit(amountPaise, multiSplit, visiblePeople);
        if (!ev.valid) return null;
        const sign = type === 'refund' ? -1 : 1;
        const friendAllocs = ev.allocations.filter((a) => !a.isMe && a.amountPaise > 0);
        const targetLabel =
          paidBy === 'flatmate'
            ? flatmateName
            : friendAllocs.length === 1
              ? friendAllocs[0]!.name
              : friendAllocs.length > 1
                ? `${friendAllocs.length} friends`
                : flatmateName;
        if (paidBy === 'me') {
          return {
            amountPaise,
            impact: {
              myExpensePaise: sign * ev.mySharePaise,
              balanceDeltaPaise: sign * ev.friendsTotalPaise,
              cardImpactPaise: sign * amountPaise,
              flatmateSharePaise: sign * ev.friendsTotalPaise,
            },
            label: targetLabel,
          };
        }
        return {
          amountPaise,
          impact: {
            myExpensePaise: sign * ev.mySharePaise,
            balanceDeltaPaise: -sign * ev.mySharePaise,
            cardImpactPaise: 0,
            flatmateSharePaise: sign * (amountPaise - ev.mySharePaise),
          },
          label: targetLabel,
        };
      }

      const customShared = splitMode === 'partial' ? parseRupeesToPaise(sharedText) : undefined;
      const sharedPaise = resolveSharedPaise(amountPaise, splitMode, customShared);
      const impact = computeTransactionImpact({ type, amountPaise, paidBy, splitMode, sharedPaise });
      return { amountPaise, impact, label: flatmateName };
    } catch {
      return null;
    }
  }, [amountText, type, paidBy, splitMode, sharedText, isEditing, multiSplit, visiblePeople, flatmateName]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    let amountPaise = 0;
    try {
      amountPaise = parseRupeesToPaise(amountText);
      if (amountPaise <= 0) {
        nextErrors.amount = 'Enter an amount greater than ₹0.';
      }
    } catch {
      nextErrors.amount = 'Enter a valid rupee amount (up to 2 decimals).';
    }

    let sharedPaise: number | undefined;
    if (type === 'expense' || type === 'refund') {
      if (!merchant.trim()) {
        nextErrors.merchant = 'Enter where you spent (e.g. Zepto, Rent).';
      }
      if (isEditing && splitMode === 'partial') {
        try {
          sharedPaise = parseRupeesToPaise(sharedText);
          if (sharedPaise <= 0 || (amountPaise > 0 && sharedPaise > amountPaise)) {
            nextErrors.shared = `Enter an amount between ₹0.01 and ${formatPaise(amountPaise)}.`;
          }
        } catch {
          nextErrors.shared = 'Enter a valid shared amount.';
        }
      } else if (splitMode === 'half') {
        sharedPaise = amountPaise;
      } else {
        sharedPaise = 0;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    // New PhonePe / Splitwise-style multi-member split save path (exact paise, zero double counting)
    if (!isEditing && (type === 'expense' || type === 'refund') && multiSplit.enabled) {
      const evaluated = evaluateMultiSplit(amountPaise, multiSplit, visiblePeople);
      if (!evaluated.valid) {
        setErrors({ form: evaluated.error ?? 'Check your split selection.' });
        return;
      }

      setErrors({});
      setSubmitting(true);
      try {
        const modeLabel =
          multiSplit.mode === 'equal'
            ? 'equal'
            : multiSplit.mode === 'exact'
              ? 'exact'
              : multiSplit.mode === 'percent'
                ? 'percent'
                : 'shares';
        const baseTags = tags.length > 0 ? tags : undefined;
        const baseReimb = tags.includes('Work Claim') ? reimbursementStatus : undefined;
        const baseFxCur = originalCurrency.trim() || undefined;
        const baseFxAmt =
          baseFxCur && originalAmountText.trim()
            ? Math.round((Number(originalAmountText) || 0) * 100)
            : undefined;
        const baseFxNote = baseFxCur && fxRateNote.trim() ? fxRateNote.trim() : undefined;
        const stmtOvr =
          paidBy === 'me' && statementOverride ? statementOverride : undefined;
        const splitSummaryNote = `Split of ${formatPaise(amountPaise)} (${evaluated.allocations.length} people · ${modeLabel})${note.trim() ? ` · ${note.trim()}` : ''}`.slice(0, 290);

        if (paidBy === 'me') {
          const meAlloc = evaluated.allocations.find((a) => a.isMe);
          const friendAllocs = evaluated.allocations.filter((a) => !a.isMe && a.amountPaise > 0);

          if (meAlloc && meAlloc.amountPaise > 0) {
            await createTransaction({
              type,
              date,
              amountPaise: meAlloc.amountPaise,
              merchant: merchant.trim(),
              categoryId: categoryId || undefined,
              paidBy: 'me',
              appId: appId || undefined,
              sourceId: sourceId || undefined,
              splitMode: 'only_mine',
              sharedPaise: 0,
              statementOverride: stmtOvr,
              originalCurrency: baseFxCur,
              originalAmountMinor: baseFxAmt,
              fxRateNote: baseFxNote,
              tags: baseTags,
              reimbursementStatus: baseReimb,
              note: splitSummaryNote,
            });
          }

          for (const fa of friendAllocs) {
            await createTransaction({
              type,
              date,
              amountPaise: fa.amountPaise,
              merchant: merchant.trim(),
              categoryId: categoryId || undefined,
              paidBy: 'me',
              appId: appId || undefined,
              sourceId: sourceId || undefined,
              splitMode: 'partial',
              sharedPaise: fa.amountPaise,
              friendSharePaise: fa.amountPaise,
              splitWithId: fa.id,
              statementOverride: stmtOvr,
              originalCurrency: baseFxCur,
              originalAmountMinor: baseFxAmt,
              fxRateNote: baseFxNote,
              tags: baseTags,
              reimbursementStatus: baseReimb,
              note: splitSummaryNote,
            });
          }

          showToast({
            message: `Split ${formatPaise(amountPaise)} across ${evaluated.allocations.length} people (My share ${formatPaise(evaluated.mySharePaise)})`,
            tone: 'success',
          });
        } else {
          // Friend paid: record only my checked share owed to the payer
          if (evaluated.mySharePaise <= 0) {
            setErrors({ form: 'Check "Me" when a friend paid and you owe part of the bill.' });
            setSubmitting(false);
            return;
          }
          await createTransaction({
            type,
            date,
            amountPaise: evaluated.mySharePaise,
            merchant: merchant.trim(),
            categoryId: categoryId || undefined,
            paidBy: 'flatmate',
            splitMode: 'only_mine',
            sharedPaise: 0,
            splitWithId: splitWithId || selectedPerson?.id || undefined,
            tags: baseTags,
            reimbursementStatus: baseReimb,
            note: splitSummaryNote,
          });
          showToast({
            message: `Saved your ${formatPaise(evaluated.mySharePaise)} share owed to ${flatmateName}`,
            tone: 'success',
          });
        }

        navigate('/history');
      } catch (err) {
        setErrors({ form: formatUserError(err, 'Could not save split. Please check inputs.') });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const payload = {
        type,
        date,
        amountPaise,
        merchant: merchant.trim(),
        categoryId: type === 'expense' || type === 'refund' ? categoryId || undefined : undefined,
        paidBy: type === 'transfer' ? ('me' as PaidBy) : paidBy,
        appId:
          type === 'settlement' || (paidBy === 'flatmate' && type !== 'transfer')
            ? undefined
            : appId || undefined,
        sourceId:
          type === 'settlement' || (paidBy === 'flatmate' && type !== 'transfer')
            ? undefined
            : sourceId || undefined,
        splitMode: type === 'expense' || type === 'refund' ? splitMode : ('only_mine' as SplitMode),
        sharedPaise: type === 'expense' || type === 'refund' ? sharedPaise : 0,
        statementOverride:
          paidBy === 'me' && (type === 'expense' || type === 'refund') && statementOverride
            ? statementOverride
            : undefined,
        splitWithId: needsPersonPicker ? splitWithId || selectedPerson?.id || undefined : undefined,
        paysStatementSourceId:
          type === 'transfer' && paysStatementSourceId ? paysStatementSourceId : undefined,
        paysStatementMonth:
          type === 'transfer' && paysStatementSourceId && paysStatementMonth
            ? paysStatementMonth
            : undefined,
        originalCurrency: originalCurrency.trim() || undefined,
        originalAmountMinor:
          originalCurrency.trim() && originalAmountText.trim()
            ? Math.round((Number(originalAmountText) || 0) * 100)
            : undefined,
        fxRateNote: originalCurrency.trim() && fxRateNote.trim() ? fxRateNote.trim() : undefined,
        tags: tags.length > 0 ? tags : undefined,
        reimbursementStatus: tags.includes('Work Claim') ? reimbursementStatus : undefined,
        note: note.trim(),
      };

      if (isEditing && id) {
        await updateTransaction(id, payload);
        showToast({ message: 'Transaction updated', tone: 'success' });
        navigate('/history');
      } else {
        const created = await createTransaction(payload);
        const involvesSplit =
          type === 'settlement' ||
          ((type === 'expense' || type === 'refund') &&
            (payload.splitMode !== 'only_mine' || payload.paidBy === 'flatmate'));

        if (involvesSplit && loadReminderPrefs().remindOnOutgoingSplits) {
          const targetName = selectedPerson?.name ?? flatmateName;
          const impact = computeTransactionImpact(created);
          const detail =
            type === 'settlement'
              ? payload.paidBy === 'me'
                ? `You paid ${targetName} ${formatPaise(amountPaise)}`
                : `${targetName} paid you ${formatPaise(amountPaise)}`
              : impact.balanceDeltaPaise > 0
                ? `${targetName} owes ${formatPaise(impact.balanceDeltaPaise)}`
                : impact.balanceDeltaPaise < 0
                  ? `You owe ${formatPaise(Math.abs(impact.balanceDeltaPaise))}`
                  : formatPaise(amountPaise);
          const rem = addReminder({
            dedupeKey: `outgoing:${created.id}`,
            kind: type === 'settlement' ? 'settlement' : 'outgoing_split',
            title:
              type === 'settlement'
                ? `Settlement with ${targetName}`
                : `Split added with ${targetName}`,
            message: `${payload.merchant || (type === 'settlement' ? 'Settlement' : 'Shared expense')} · ${formatPaise(amountPaise)} total · ${detail}`,
            personName: targetName,
            merchant: payload.merchant || (type === 'settlement' ? 'Settlement' : 'Shared expense'),
            date: payload.date,
            amountPaise,
            balanceDeltaPaise: impact.balanceDeltaPaise,
            txId: created.id,
            fireBrowserNotification: false,
          });
          showToast({
            message:
              type === 'settlement'
                ? 'Settlement recorded'
                : `Split saved · ${detail}`,
            tone: 'success',
            actionLabel: rem && impact.balanceDeltaPaise > 0 ? 'Send reminder' : undefined,
            onAction: rem
              ? async () => {
                  const res = await shareOrCopyText(rem.title, rem.shareText);
                  showToast({
                    message: res === 'shared' ? 'Reminder sent!' : 'Reminder copied!',
                    tone: 'success',
                  });
                }
              : undefined,
            durationMs: 6500,
          });
        } else {
          showToast({
            message:
              type === 'transfer'
                ? 'Bill transfer recorded'
                : `${formatPaise(amountPaise)} saved`,
            tone: 'success',
          });
        }
        navigate('/history');
      }
    } catch (err) {
      setErrors({
        form: formatUserError(err, 'Could not save transaction. Please check inputs.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    await softDeleteTransaction(id);
    showToast({
      message: 'Transaction deleted',
      actionLabel: 'Undo',
      onAction: async () => {
        await restoreTransaction(id);
      },
    });
    navigate('/history');
  };

  if (refsQuery.loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-44 rounded-2xl bg-surface-subtle animate-pulse" />
        <div className="h-36 rounded-3xl bg-surface-subtle animate-pulse" />
        <div className="h-64 rounded-3xl bg-surface-subtle animate-pulse" />
      </div>
    );
  }

  if (isEditing && !refsQuery.data?.existing) {
    return (
      <Card className="text-center space-y-4 py-12">
        <p className="text-base font-semibold">Transaction not found</p>
        <p className="text-sm text-ink-muted">It may have been deleted.</p>
        <Button onClick={() => navigate('/history')}>Back to History</Button>
      </Card>
    );
  }

  const merchantSuggestions = (refsQuery.data?.merchants ?? []).slice(0, 6);
  const isReadOnlyPartnerEntry = Boolean(isEditing && refsQuery.data?.existing?.sharedFromPartner);
  const showPaymentFields = type === 'transfer' || (type !== 'settlement' && paidBy === 'me');
  const showCategoryAndSplit = type === 'expense' || type === 'refund';

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-surface text-ink-muted hover:text-ink cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em]">
              {isEditing ? (isReadOnlyPartnerEntry ? 'Shared entry (read-only)' : 'Edit entry') : 'Add entry'}
            </h1>
            <p className="text-xs text-ink-soft">
              {isEditing
                ? isReadOnlyPartnerEntry
                  ? `Added by ${flatmateName} — only they can edit or delete it`
                  : 'Update details and save'
                : 'Quickly log any payment in seconds'}
            </p>
          </div>
        </div>
        {isEditing && !isReadOnlyPartnerEntry && (
          <Button variant="danger" onClick={() => void handleDelete()} aria-label="Delete transaction">
            <Trash2 className="h-4 w-4" />
            <span className="hidden sm:inline">Delete</span>
          </Button>
        )}
      </div>

      {isReadOnlyPartnerEntry && (
        <div className="mb-4 rounded-2xl border border-warn/40 bg-warn-soft/50 px-4 py-3 text-xs text-ink">
          This split entry was added by <strong>{refsQuery.data?.existing?.sharedPartnerEmail || flatmateName}</strong>. Only the person who created it can edit or delete it.
        </div>
      )}

      {/* Quick Add (above form, draft-only) */}
      {!isEditing && (
        <div className="mb-4">
          {llmConfig.enabled ? (
            <Card className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-ink">
                  <Sparkles className="h-3.5 w-3.5" />
                  Quick add (AI draft — you confirm before saving)
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setItemizedOpen(true)}
                    className="inline-flex items-center gap-1 rounded-xl bg-surface-subtle px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-line-strong border border-line cursor-pointer"
                  >
                    Itemized split
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenshotOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-surface-subtle px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-line-strong border border-line cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Screenshot
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <Input
                  aria-label="Quick add text"
                  placeholder='e.g. "420 zepto gpay rupay split half"'
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickAdd();
                    }
                  }}
                />
                <VoiceMicButton
                  onTranscript={(spoken) => {
                    setQuickText(spoken);
                    void handleQuickAdd(spoken);
                  }}
                />
                <Button
                  type="button"
                  disabled={quickLoading || !quickText.trim()}
                  onClick={() => void handleQuickAdd()}
                  className="shrink-0"
                >
                  {quickLoading ? 'Parsing…' : 'Fill'}
                </Button>
              </div>
              {quickError && (
                <p role="alert" className="text-xs font-medium text-danger flex flex-wrap items-center gap-2">
                  <span>{quickError}</span>
                  {quickError.toLowerCase().includes('settings') && (
                    <Link to="/settings" className="underline font-semibold text-accent-ink">
                      Open Settings
                    </Link>
                  )}
                </p>
              )}
            </Card>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-ink-soft" />
                Quick add &amp; screenshot OCR are off.
              </span>
              <Link to="/settings" className="font-semibold text-accent-ink hover:underline">
                Enable in Settings
              </Link>
            </div>
          )}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {/* Type selector + Hero Amount */}
        <Card className="hero-gradient space-y-5">
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-surface-subtle p-1">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setType(opt.value);
                  setErrors({});
                }}
                className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  type === opt.value
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="text-center py-2">
            <label htmlFor="tx-amount" className="sr-only">
              Amount in rupees
            </label>
            <div className="inline-flex items-baseline justify-center gap-1 max-w-full">
              <span className="text-3xl sm:text-4xl font-bold text-ink-soft select-none">₹</span>
              <input
                ref={amountRef}
                id="tx-amount"
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={amountText}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  if (errors.amount) setErrors((prev) => ({ ...prev, amount: '' }));
                }}
                className="w-48 sm:w-64 bg-transparent text-center text-5xl sm:text-6xl font-bold tracking-[-0.04em] tabular text-ink placeholder:text-ink-soft/40 outline-none"
              />
            </div>
            {errors.amount && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger">
                {errors.amount}
              </p>
            )}
          </div>

          {/* Live impact preview */}
          {livePreview && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {type === 'settlement' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-info-soft text-info px-3.5 py-1.5 text-xs font-semibold tabular">
                  {paidBy === 'me'
                    ? `You paid ${flatmateName} ${formatPaise(livePreview.amountPaise)} · expense unchanged`
                    : `${flatmateName} paid you ${formatPaise(livePreview.amountPaise)} · expense unchanged`}
                </span>
              ) : type === 'transfer' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle text-ink-muted px-3.5 py-1.5 text-xs font-semibold">
                  Transfer only — excluded from expense, budget &amp; balance
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-surface border border-line px-3 py-1.5 text-xs font-semibold tabular">
                    My expense: {formatPaise(livePreview.impact.myExpensePaise)}
                  </span>
                  {livePreview.impact.balanceDeltaPaise !== 0 && (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold tabular ${
                        livePreview.impact.balanceDeltaPaise > 0
                          ? 'bg-accent-soft text-accent-ink'
                          : 'bg-warn-soft text-warn'
                      }`}
                    >
                      {livePreview.impact.balanceDeltaPaise > 0
                        ? `${livePreview.label ?? flatmateName} owes ${formatPaise(livePreview.impact.balanceDeltaPaise)}`
                        : `You owe ${formatPaise(Math.abs(livePreview.impact.balanceDeltaPaise))}`}
                    </span>
                  )}
                </>
              )}
            </div>
          )}
        </Card>

        {/* Core details */}
        <Card className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field
              label={type === 'settlement' ? 'Description (optional)' : type === 'transfer' ? 'Card bill description' : 'Merchant'}
              htmlFor="tx-merchant"
              error={errors.merchant}
            >
              <Input
                id="tx-merchant"
                list="merchant-suggestions"
                placeholder={
                  type === 'settlement'
                    ? 'e.g. Monthly settlement'
                    : type === 'transfer'
                      ? 'e.g. RuPay bill payment'
                      : 'Zepto, BigBasket, Flipkart…'
                }
                value={merchant}
                onChange={(e) => {
                  setMerchant(e.target.value);
                  setAppliedMemoryFor(null);
                  if (errors.merchant) setErrors((prev) => ({ ...prev, merchant: '' }));
                }}
                onBlur={() => void applyMerchantDefaults(merchant)}
              />
              <datalist id="merchant-suggestions">
                {(refsQuery.data?.merchants ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>

            <Field label="Date" htmlFor="tx-date">
              <Input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="tabular"
              />
            </Field>
          </div>

          {showCategoryAndSplit && !isEditing && merchantSuggestions.length > 0 && (
            <div className="space-y-2">
              <Field label="Quick pick merchant" htmlFor="tx-merchant-pick">
                <FancySelect
                  id="tx-merchant-pick"
                  value={
                    merchantSuggestions.find(
                      (m) => m.toLowerCase() === merchant.trim().toLowerCase(),
                    ) ?? ''
                  }
                  placeholder="Choose a saved merchant…"
                  options={merchantSuggestions.map((name) => ({
                    value: name,
                    label: name,
                    icon: <Store className="h-4 w-4" />,
                  }))}
                  onChange={(name) => {
                    setMerchant(name);
                    void applyMerchantDefaults(name);
                    if (errors.merchant) setErrors((prev) => ({ ...prev, merchant: '' }));
                  }}
                />
              </Field>
              {appliedMemoryFor && (
                <p className="inline-flex items-center gap-1.5 text-xs text-accent-ink font-medium">
                  <Sparkles className="h-3.5 w-3.5" />
                  Applied your last choices for {appliedMemoryFor}
                </p>
              )}
            </div>
          )}

          {/* Clean 2-column dropdown grid */}
          <div className="grid sm:grid-cols-2 gap-4">
            {/* Who paid */}
            {type !== 'transfer' && (
              <Field
                label={type === 'settlement' ? 'Who transferred money?' : 'Who paid?'}
                htmlFor="tx-paid-by"
              >
                <FancySelect
                  id="tx-paid-by"
                  value={paidBy}
                  onChange={(val) => setPaidBy(val as PaidBy)}
                  searchable={false}
                  options={[
                    {
                      value: 'me',
                      label: type === 'settlement' ? `I paid ${flatmateName}` : 'Me',
                      description:
                        type === 'settlement'
                          ? 'Reduces what I owe'
                          : 'Paid from my account or card',
                      icon: <User className="h-4 w-4" />,
                    },
                    {
                      value: 'flatmate',
                      label: type === 'settlement' ? `${flatmateName} paid me` : flatmateName,
                      description:
                        type === 'settlement'
                          ? 'Reduces what they owe me'
                          : 'Excluded from my cards & apps',
                      icon: <Users className="h-4 w-4" />,
                    },
                  ]}
                />
              </Field>
            )}

            {/* Category */}
            {showCategoryAndSplit && (
              <Field label="Category" htmlFor="tx-category">
                <FancySelect
                  id="tx-category"
                  value={categoryId}
                  onChange={setCategoryId}
                  placeholder="Choose category…"
                  options={visibleCategories.map((cat) => ({
                    value: cat.id,
                    label: cat.name,
                    description: cat.monthlyLimitPaise
                      ? `Limit ${formatPaise(cat.monthlyLimitPaise)} / month`
                      : undefined,
                    icon: <Tag className="h-4 w-4" />,
                  }))}
                />
              </Field>
            )}

            {/* Paid via */}
            {showPaymentFields && (
              <Field label="Paid via (app / method)" htmlFor="tx-app">
                <FancySelect
                  id="tx-app"
                  value={appId}
                  onChange={setAppId}
                  placeholder="Choose app or method…"
                  options={visibleApps.map((app) => {
                    const lower = app.name.toLowerCase();
                    const Icon = lower.includes('card')
                      ? CreditCard
                      : lower.includes('cash')
                        ? Wallet
                        : Smartphone;
                    return {
                      value: app.id,
                      label: app.name,
                      icon: <Icon className="h-4 w-4" />,
                    };
                  })}
                />
              </Field>
            )}

            {/* Paid from */}
            {showPaymentFields && (
              <Field
                label="Paid from (account / card)"
                htmlFor="tx-source"
                hint={
                  cycleHint
                    ? `Goes into ${selectedSource?.name}'s ${cycleHint} statement`
                    : selectedSource?.type === 'credit_card'
                      ? undefined
                      : 'UPI funded by a RuPay card counts on that card’s statement.'
                }
              >
                <FancySelect
                  id="tx-source"
                  value={sourceId}
                  onChange={setSourceId}
                  placeholder="Choose account or card…"
                  options={visibleSources.map((src) => {
                    const Icon =
                      src.type === 'credit_card'
                        ? CreditCard
                        : src.type === 'bank'
                          ? Landmark
                          : Wallet;
                    return {
                      value: src.id,
                      label: src.name,
                      description:
                        src.type === 'credit_card'
                          ? `Credit card · Statement day ${src.statementDay ?? 14}`
                          : src.type === 'bank'
                            ? 'Bank account'
                            : 'Cash wallet',
                      icon: <Icon className="h-4 w-4" />,
                    };
                  })}
                  footer={
                    <button
                      type="button"
                      onClick={() => navigate('/settings')}
                      className="text-xs font-semibold text-accent-ink hover:underline cursor-pointer"
                    >
                      + Add or manage cards &amp; banks in Settings
                    </button>
                  }
                />
              </Field>
            )}

            {/* Split mode: clean new Multi-Member Builder on Add, classic editor on Edit */}
            {showCategoryAndSplit && !isEditing && (
              <MultiSplitBuilder
                amountPaise={(() => {
                  try {
                    const p = parseRupeesToPaise(amountText || '0');
                    return p > 0 ? p : 0;
                  } catch {
                    return 0;
                  }
                })()}
                people={visiblePeople}
                state={multiSplit}
                onChange={setMultiSplit}
              />
            )}

            {showCategoryAndSplit && isEditing && (
              <Field label={`Split with ${flatmateName}`} htmlFor="tx-split-mode">
                <FancySelect
                  id="tx-split-mode"
                  value={splitMode}
                  searchable={false}
                  onChange={(val) => {
                    setSplitMode(val as SplitMode);
                    if (errors.shared) setErrors((prev) => ({ ...prev, shared: '' }));
                  }}
                  options={SPLIT_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label:
                      opt.value === 'only_mine' && paidBy === 'flatmate'
                        ? 'Bought for me'
                        : opt.label,
                    description:
                      opt.value === 'only_mine'
                        ? paidBy === 'flatmate'
                          ? 'Full amount counts as my expense'
                          : '100% my expense — no split'
                        : opt.value === 'half'
                          ? 'Split total amount equally 50/50'
                          : 'Enter a specific shared amount S',
                    icon:
                      opt.value === 'only_mine' ? (
                        <User className="h-4 w-4" />
                      ) : (
                        <Users className="h-4 w-4" />
                      ),
                  }))}
                />
              </Field>
            )}

            {/* Person picker: lists every user added on the People page */}
            {needsPersonPicker && (
              <Field
                label={type === 'settlement' ? 'Settle with' : 'Select person to split with'}
                htmlFor="tx-split-person"
              >
                <FancySelect
                  id="tx-split-person"
                  value={splitWithId || selectedPerson?.id || ''}
                  onChange={setSplitWithId}
                  placeholder="Choose member…"
                  options={visiblePeople.map((person) => ({
                    value: person.id,
                    label: person.name,
                    badge: person.connectionId ? 'Connected' : 'Local',
                    badgeTone: person.connectionId ? 'accent' : 'muted',
                    description: person.connectionId
                      ? person.email ?? 'Syncs 2-way automatically'
                      : person.note || 'Local split contact',
                    icon: (
                      <span className="text-xs font-bold uppercase">
                        {(person.name[0] ?? '?').toUpperCase()}
                      </span>
                    ),
                  }))}
                  footer={
                    <Link
                      to="/people"
                      className="inline-flex text-xs font-semibold text-accent-ink hover:underline"
                    >
                      + Add or connect members on People
                    </Link>
                  }
                />
              </Field>
            )}
          </div>

          {showCategoryAndSplit && isEditing && splitMode === 'partial' && (
            <div className="max-w-xs pt-1">
              <Field
                label="Shared amount S (₹)"
                htmlFor="tx-shared"
                error={errors.shared}
                hint="Half of S is split between you and your flatmate."
              >
                <Input
                  id="tx-shared"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 600"
                  value={sharedText}
                  onChange={(e) => {
                    setSharedText(e.target.value);
                    if (errors.shared) setErrors((prev) => ({ ...prev, shared: '' }));
                  }}
                  className="tabular"
                />
              </Field>
            </div>
          )}

          {/* Collapsible extras */}
          <div className="pt-1 border-t border-line">
            <button
              type="button"
              onClick={() => setShowMore((prev) => !prev)}
              className="flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink min-h-[40px] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Note &amp; statement override
              {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showMore && (
              <div className="grid sm:grid-cols-2 gap-4 pt-2">
                <Field label="Note (optional)" htmlFor="tx-note" className="sm:col-span-2">
                  <Input
                    id="tx-note"
                    placeholder="Milk, veggies, weekend order…"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </Field>
                {showPaymentFields && selectedSource?.type === 'credit_card' && type !== 'transfer' && (
                  <Field
                    label="Move to statement month (optional)"
                    htmlFor="tx-stmt-override"
                    hint="Use if the bank posted this transaction late."
                  >
                    <Input
                      id="tx-stmt-override"
                      type="month"
                      value={statementOverride}
                      onChange={(e) => setStatementOverride(e.target.value)}
                      className="tabular"
                    />
                  </Field>
                )}
                {type === 'transfer' && (
                  <>
                    <Field label="Paying card bill for (optional)" htmlFor="tx-pay-card">
                      <select
                        id="tx-pay-card"
                        value={paysStatementSourceId}
                        onChange={(e) => setPaysStatementSourceId(e.target.value)}
                        className="w-full rounded-2xl border border-line bg-surface px-3.5 min-h-[44px] text-sm text-ink"
                      >
                        <option value="">Not linked to a card</option>
                        {visibleSources
                          .filter((s) => s.type === 'credit_card')
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                    {paysStatementSourceId && (
                      <Field label="Statement month paid" htmlFor="tx-pay-month">
                        <Input
                          id="tx-pay-month"
                          type="month"
                          value={paysStatementMonth}
                          onChange={(e) => setPaysStatementMonth(e.target.value)}
                          className="tabular"
                        />
                      </Field>
                    )}
                  </>
                )}
                <div className="sm:col-span-2 space-y-2">
                  <p className="text-xs font-semibold text-ink-muted">Tax &amp; work claim tags (optional)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['Work Claim', 'HRA', '80C', '80D', 'Medical'].map((tag) => {
                      const active = tags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setTags((prev) =>
                              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                            )
                          }
                          className={`rounded-xl px-2.5 py-1 text-xs font-semibold border cursor-pointer ${
                            active
                              ? 'bg-accent text-accent-contrast border-accent'
                              : 'bg-surface-subtle text-ink-muted border-line'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  {tags.includes('Work Claim') && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-xs text-ink-muted">Claim status:</span>
                      {(['pending', 'submitted', 'reimbursed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setReimbursementStatus(st)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize cursor-pointer ${
                            reimbursementStatus === st
                              ? 'bg-accent-soft text-accent-ink border border-accent/40'
                              : 'bg-surface-subtle text-ink-muted border border-line'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Field label="Foreign currency (optional)" htmlFor="tx-fx-cur">
                  <Input
                    id="tx-fx-cur"
                    placeholder="e.g. USD, EUR, AED, THB"
                    maxLength={6}
                    value={originalCurrency}
                    onChange={(e) => setOriginalCurrency(e.target.value.toUpperCase())}
                  />
                </Field>
                {originalCurrency.trim() && (
                  <>
                    <Field label={`Amount in ${originalCurrency}`} htmlFor="tx-fx-amt">
                      <Input
                        id="tx-fx-amt"
                        inputMode="decimal"
                        placeholder="e.g. 25.00"
                        value={originalAmountText}
                        onChange={(e) => setOriginalAmountText(e.target.value)}
                        className="tabular"
                      />
                    </Field>
                    <Field label="FX rate note (optional)" htmlFor="tx-fx-note" className="sm:col-span-2">
                      <Input
                        id="tx-fx-note"
                        placeholder="e.g. 1 USD = ₹85.20"
                        value={fxRateNote}
                        onChange={(e) => setFxRateNote(e.target.value)}
                      />
                    </Field>
                  </>
                )}
              </div>
            )}
          </div>
        </Card>

        {errors.form && (
          <p role="alert" className="rounded-2xl bg-danger-soft text-danger px-4 py-3 text-sm font-medium">
            {errors.form}
          </p>
        )}

        <div className="flex gap-3 pt-1">
          <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => navigate(-1)}>
            {isReadOnlyPartnerEntry ? 'Back' : 'Cancel'}
          </Button>
          {!isReadOnlyPartnerEntry && (
            <Button type="submit" disabled={submitting} className="flex-1 min-h-[50px] text-[15px]">
              {submitting ? 'Saving…' : isEditing ? 'Save changes' : 'Save transaction'}
            </Button>
          )}
        </div>
      </form>

      <ScreenshotModal
        open={screenshotOpen}
        onClose={() => {
          setScreenshotOpen(false);
          setSharedScreenshot(null);
        }}
        initialFile={sharedScreenshot}
        onUseText={(masked) => {
          setQuickText(masked);
          void handleQuickAdd(masked);
        }}
      />

      <ItemizedSplitModal
        open={itemizedOpen}
        onClose={() => setItemizedOpen(false)}
        partnerName={flatmateName}
        onApply={({ grandTotalPaise, sharedPaise, note: itemizedNote }) => {
          setType('expense');
          setPaidBy('me');
          setAmountText((grandTotalPaise / 100).toFixed(2).replace(/\.00$/, ''));
          if (sharedPaise > 0) {
            const friendShare = Math.floor(sharedPaise / 2);
            const myShare = grandTotalPaise - friendShare;
            const targetId = splitWithId || selectedPerson?.id;
            if (targetId) {
              setMultiSplit({
                enabled: true,
                mode: 'exact',
                selectedIds: myShare > 0 ? [ME_MEMBER_ID, targetId] : [targetId],
                weights: {
                  [ME_MEMBER_ID]: (myShare / 100).toFixed(2).replace(/\.00$/, ''),
                  [targetId]: (friendShare / 100).toFixed(2).replace(/\.00$/, ''),
                },
              });
            }
          } else {
            setMultiSplit((prev) => ({ ...prev, enabled: false }));
          }
          setNote(itemizedNote);
          showToast({ message: 'Itemized split applied to form!', tone: 'success' });
        }}
      />
    </div>
  );
}
