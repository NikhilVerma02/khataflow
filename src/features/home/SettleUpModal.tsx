import { ArrowRight, Copy, ExternalLink, QrCode, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Chip, Field, Input } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { createTransaction, formatUserError } from '../../data';
import {
  buildUpiPaymentLink,
  formatPaise,
  getTodayLocalDate,
  isValidUpiId,
  parseRupeesToPaise,
  type PaidBy,
} from '../../domain';

export function SettleUpModal({
  open,
  onClose,
  flatmateName,
  runningBalancePaise,
  splitWithId,
  upiId,
  upiQrDataUrl,
}: {
  open: boolean;
  onClose: () => void;
  flatmateName: string;
  runningBalancePaise: number;
  splitWithId?: string;
  upiId?: string;
  upiQrDataUrl?: string;
}) {
  const { showToast } = useToast();
  const [direction, setDirection] = useState<PaidBy>('flatmate');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(getTodayLocalDate);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Positive balance = flatmate owes me -> default: flatmate pays me
    // Negative balance = I owe flatmate -> default: I pay flatmate
    setDirection(runningBalancePaise >= 0 ? 'flatmate' : 'me');
    const abs = Math.abs(runningBalancePaise);
    if (abs > 0) {
      const rupees = Math.floor(abs / 100);
      const rem = abs % 100;
      setAmountText(rem === 0 ? String(rupees) : `${rupees}.${String(rem).padStart(2, '0')}`);
    } else {
      setAmountText('');
    }
    setDate(getTodayLocalDate());
    setNote('');
    setError('');
    setShowQr(false);
  }, [open, runningBalancePaise]);

  const parsedPaise = useMemo(() => {
    try {
      const p = parseRupeesToPaise(amountText);
      return p > 0 ? p : 0;
    } catch {
      return 0;
    }
  }, [amountText]);

  const validPayeeUpi = Boolean(upiId && isValidUpiId(upiId));
  const upiHref = useMemo(() => {
    if (direction !== 'me' || !validPayeeUpi || !upiId) return null;
    try {
      return buildUpiPaymentLink({
        upiId,
        payeeName: flatmateName,
        amountPaise: parsedPaise > 0 ? parsedPaise : undefined,
        note: `KhataFlow settlement to ${flatmateName}`,
      });
    } catch {
      return null;
    }
  }, [direction, validPayeeUpi, upiId, flatmateName, parsedPaise]);

  if (!open) return null;

  const handleCopyUpi = async () => {
    if (!upiId) return;
    try {
      await navigator.clipboard.writeText(upiId);
      showToast({ message: `Copied ${upiId}`, tone: 'success' });
    } catch {
      showToast({ message: `UPI ID: ${upiId}` });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    let amountPaise: number;
    try {
      amountPaise = parseRupeesToPaise(amountText);
      if (amountPaise <= 0) {
        setError('Enter an amount greater than ₹0.');
        return;
      }
    } catch {
      setError('Enter a valid rupee amount (up to 2 decimals).');
      return;
    }

    setSaving(true);
    try {
      await createTransaction({
        type: 'settlement',
        date,
        amountPaise,
        merchant:
          direction === 'flatmate'
            ? `${flatmateName} settled up`
            : `Settled with ${flatmateName}`,
        paidBy: direction,
        splitMode: 'only_mine',
        sharedPaise: 0,
        splitWithId,
        note: note.trim(),
      });
      showToast({
        message: `Settlement of ${formatPaise(amountPaise)} recorded`,
        tone: 'success',
      });
      onClose();
    } catch (err) {
      setError(formatUserError(err, 'Could not save settlement.'));
    } finally {
      setSaving(false);
    }
  };

  const showPayPanel = direction === 'me' && (validPayeeUpi || Boolean(upiQrDataUrl));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settle-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-6 space-y-5 float-surface animate-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="settle-title" className="text-lg font-bold tracking-[-0.02em]">
              Settle up with {flatmateName}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5 tabular">
              {runningBalancePaise === 0
                ? 'Currently all settled up. You can still record an advance payment.'
                : runningBalancePaise > 0
                  ? `${flatmateName} owes you ${formatPaise(runningBalancePaise)}`
                  : `You owe ${flatmateName} ${formatPaise(Math.abs(runningBalancePaise))}`}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settle up dialog"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <Field label="Direction">
            <div className="flex flex-wrap gap-2">
              <Chip selected={direction === 'flatmate'} onClick={() => setDirection('flatmate')}>
                {flatmateName} <ArrowRight className="h-3.5 w-3.5" /> Me
              </Chip>
              <Chip selected={direction === 'me'} onClick={() => setDirection('me')}>
                Me <ArrowRight className="h-3.5 w-3.5" /> {flatmateName}
              </Chip>
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)" htmlFor="settle-amount" error={error}>
              <Input
                id="settle-amount"
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={amountText}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  if (error) setError('');
                }}
                autoFocus
                className="tabular font-semibold"
              />
            </Field>
            <Field label="Date" htmlFor="settle-date">
              <Input
                id="settle-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="tabular"
              />
            </Field>
          </div>

          {showPayPanel && (
            <div className="rounded-2xl border border-accent/35 bg-accent-soft/40 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-accent-ink">
                    Pay {flatmateName} directly
                  </p>
                  {upiId && (
                    <p className="text-xs font-mono text-ink truncate mt-0.5">{upiId}</p>
                  )}
                </div>
                {upiId && (
                  <button
                    type="button"
                    onClick={() => void handleCopyUpi()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-surface px-2.5 min-h-[34px] text-[11px] font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    Copy ID
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {upiHref && (
                  <a
                    href={upiHref}
                    onClick={() => {
                      if (!note.trim()) setNote('Paid via UPI');
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent text-accent-contrast px-3 min-h-[42px] text-xs font-semibold hover:bg-accent-hover transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {parsedPaise > 0
                      ? `Pay ${formatPaise(parsedPaise)} via UPI`
                      : 'Pay via UPI'}
                  </a>
                )}
                {upiQrDataUrl && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-[42px] text-xs px-3"
                    onClick={() => setShowQr((v) => !v)}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {showQr ? 'Hide QR' : 'Show QR'}
                  </Button>
                )}
              </div>

              {showQr && upiQrDataUrl && (
                <div className="rounded-2xl bg-white p-3 border border-line max-w-[220px] mx-auto shadow-xs">
                  <img
                    src={upiQrDataUrl}
                    alt={`${flatmateName}'s UPI receive QR code`}
                    className="w-full h-auto rounded-lg object-contain"
                  />
                  <p className="text-[11px] text-center text-slate-700 font-semibold mt-1.5">
                    Scan in GPay, PhonePe or Paytm
                  </p>
                </div>
              )}

              <p className="text-[10px] text-ink-soft leading-relaxed">
                After paying directly in your UPI app, tap <strong>I&apos;ve paid — record settlement</strong> below to clear both balances and notify {flatmateName}.
              </p>
            </div>
          )}

          <Field label="Note / UTR ref (optional)" htmlFor="settle-note">
            <Input
              id="settle-note"
              placeholder="e.g. Paid via PhonePe / GPay"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <p className="text-[11px] text-ink-soft">
            Settlements update only the balance — never your expense or monthly budget.
          </p>

          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="flex-1">
              {saving
                ? 'Saving…'
                : showPayPanel
                  ? "I've paid — record"
                  : 'Record settlement'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
