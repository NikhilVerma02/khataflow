import { Plus, Receipt, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, Field, Input } from '../../components/ui';
import {
  computeItemizedReceiptSplit,
  formatPaise,
  parseRupeesToPaise,
  type ReceiptItemOwner,
  type ReceiptLineItem,
} from '../../domain';

function makeLineId(): string {
  return `line-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
}

function parseLineText(raw: string): ReceiptLineItem[] {
  const out: ReceiptLineItem[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const match = /^(.*?)[\s₹Rs.:-]+(\d+(?:\.\d{1,2})?)\s*$/i.exec(clean);
    if (!match?.[1] || !match[2]) continue;
    try {
      const amountPaise = parseRupeesToPaise(match[2]);
      if (amountPaise > 0) {
        out.push({
          id: makeLineId(),
          name: match[1].trim().slice(0, 60),
          amountPaise,
          owner: 'split',
        });
      }
    } catch {
      // skip malformed line
    }
  }
  return out;
}

export function ItemizedSplitModal({
  open,
  onClose,
  partnerName,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  partnerName: string;
  onApply: (draft: { grandTotalPaise: number; sharedPaise: number; note: string }) => void;
}) {
  const [items, setItems] = useState<ReceiptLineItem[]>([
    { id: makeLineId(), name: 'Groceries', amountPaise: 12000, owner: 'split' },
  ]);
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [taxText, setTaxText] = useState('0');
  const [discountText, setDiscountText] = useState('0');
  const [bulkText, setBulkText] = useState('');

  const result = useMemo(() => {
    let tax: number;
    let disc: number;
    try {
      tax = taxText.trim() ? parseRupeesToPaise(taxText) : 0;
    } catch {
      tax = 0;
    }
    try {
      disc = discountText.trim() ? parseRupeesToPaise(discountText) : 0;
    } catch {
      disc = 0;
    }
    return computeItemizedReceiptSplit(items, tax, disc);
  }, [items, taxText, discountText]);

  if (!open) return null;

  const addItem = () => {
    try {
      const amt = parseRupeesToPaise(newPrice);
      if (!newName.trim() || amt <= 0) return;
      setItems((prev) => [
        ...prev,
        { id: makeLineId(), name: newName.trim().slice(0, 60), amountPaise: amt, owner: 'split' },
      ]);
      setNewName('');
      setNewPrice('');
    } catch {
      // ignore invalid price
    }
  };

  const setOwner = (id: string, owner: ReceiptItemOwner) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, owner } : it)));
  };

  const handleParseBulk = () => {
    const parsed = parseLineText(bulkText);
    if (parsed.length > 0) {
      setItems((prev) => [...prev, ...parsed]);
      setBulkText('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-5 sm:p-6 space-y-4 float-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold inline-flex items-center gap-2">
              <Receipt className="h-5 w-5 text-accent-ink" />
              Itemized Bill Splitter
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Assign each item to Mine, {partnerName}, or 50/50 — tax &amp; discount split proportionally.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Paste OCR / receipt lines */}
        <div className="rounded-2xl bg-surface-subtle/70 border border-line p-3 space-y-2">
          <textarea
            rows={2}
            placeholder={'Paste bill lines, e.g.\nPaneer 120\nDrinks 480\nChips 40'}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
          />
          <Button variant="secondary" className="min-h-[34px] text-xs px-3" onClick={handleParseBulk}>
            Parse lines
          </Button>
        </div>

        {/* Add single line */}
        <div className="grid grid-cols-[1fr_92px_auto] gap-2">
          <Input
            placeholder="Item name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Input
            placeholder="₹"
            inputMode="decimal"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            className="tabular"
          />
          <Button variant="secondary" className="px-3" onClick={addItem}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {/* Items list */}
        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-line bg-surface-subtle/40 p-2.5 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{item.name}</p>
                <p className="text-xs text-ink-muted tabular">{formatPaise(item.amountPaise)}</p>
              </div>
              <div className="flex items-center gap-1">
                {(['me', 'split', 'friend'] as const).map((owner) => (
                  <button
                    key={owner}
                    type="button"
                    onClick={() => setOwner(item.id, owner)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      item.owner === owner
                        ? 'bg-accent text-accent-contrast'
                        : 'bg-surface border border-line text-ink-muted'
                    }`}
                  >
                    {owner === 'me' ? 'Mine' : owner === 'split' ? '50/50' : partnerName.split(' ')[0]}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                  className="ml-1 h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-soft hover:text-danger cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Tax / delivery (₹)" htmlFor="itemized-tax">
            <Input
              id="itemized-tax"
              inputMode="decimal"
              value={taxText}
              onChange={(e) => setTaxText(e.target.value)}
              className="tabular"
            />
          </Field>
          <Field label="Discount (₹)" htmlFor="itemized-disc">
            <Input
              id="itemized-disc"
              inputMode="decimal"
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
              className="tabular"
            />
          </Field>
        </div>

        <div className="rounded-2xl bg-accent-soft/50 border border-accent/30 p-3.5 grid grid-cols-3 text-center gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-soft">Grand total</p>
            <p className="text-sm font-bold tabular">{formatPaise(result.grandTotalPaise)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-soft">My share</p>
            <p className="text-sm font-bold tabular text-accent-ink">{formatPaise(result.myPaise)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-ink-soft">{partnerName} owes</p>
            <p className="text-sm font-bold tabular text-warn">{formatPaise(result.friendPaise)}</p>
          </div>
        </div>

        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={result.grandTotalPaise <= 0}
            onClick={() => {
              const summary = items.map((i) => `${i.name}(${i.owner})`).join(', ');
              onApply({
                grandTotalPaise: result.grandTotalPaise,
                sharedPaise: result.sharedEquivalentPaise,
                note: `Itemized: ${summary}`.slice(0, 240),
              });
              onClose();
            }}
          >
            Apply to expense form
          </Button>
        </div>
      </div>
    </div>
  );
}
