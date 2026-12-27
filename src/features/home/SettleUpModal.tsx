import { ArrowRight, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Chip, Field, Input } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { createTransaction, formatUserError } from '../../data';
import { formatPaise, getTodayLocalDate, parseRupeesToPaise, type PaidBy } from '../../domain';

export function SettleUpModal({
  open,
  onClose,
  flatmateName,
  runningBalancePaise,
  splitWithId,
}: {
  open: boolean;
  onClose: () => void;
  flatmateName: string;
  runningBalancePaise: number;
  splitWithId?: string;
}) {
  const { showToast } = useToast();
  const [direction, setDirection] = useState<PaidBy>('flatmate');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(getTodayLocalDate);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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
  }, [open, runningBalancePaise]);

  if (!open) return null;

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settle-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-6 space-y-5 float-surface animate-enter"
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

          <Field label="Note (optional)" htmlFor="settle-note">
            <Input
              id="settle-note"
              placeholder="e.g. Paid via PhonePe"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <p className="text-[11px] text-ink-soft">
            Settlements update only the flatmate balance — never your expense or monthly budget.
          </p>

          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="flex-1">
              {saving ? 'Saving…' : 'Record settlement'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
