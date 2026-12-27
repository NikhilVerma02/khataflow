import { AlertCircle, CheckCircle2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Field, Select } from '../../components/ui';
import { createTransaction, formatUserError } from '../../data';
import {
  detectDuplicateImports,
  formatDisplayDate,
  formatPaise,
  parseStatementCsv,
  type Category,
  type DuplicateCandidateResult,
  type ImportedStatementRow,
  type PaymentSource,
  type Transaction,
} from '../../domain';
import { loadSyncConfig } from '../sync/syncClient';

/**
 * Bank & Credit Card statement CSV / PDF import with smart duplicate detection.
 * - CSV is parsed 100% locally offline.
 * - PDF uses FastAPI /api/import/pdf (pdfplumber).
 * - Duplicate rows are automatically unchecked so users never double-import.
 */
export function ImportStatementModal({
  open,
  onClose,
  existingTransactions,
  sources,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  existingTransactions: Transaction[];
  sources: PaymentSource[];
  categories: Category[];
}) {
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [candidates, setCandidates] = useState<DuplicateCandidateResult[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setCandidates([]);
    setSelected(new Set());
    setLoading(true);

    try {
      let rows: ImportedStatementRow[] = [];
      if (file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv') {
        const text = await file.text();
        rows = parseStatementCsv(text);
        if (rows.length === 0) {
          throw new Error(
            'Could not find Date, Description/Merchant, and Amount/Debit/Credit columns in this CSV.',
          );
        }
      } else if (file.name.toLowerCase().endsWith('.pdf')) {
        const serverUrl = loadSyncConfig().serverUrl.trim().replace(/\/+$/, '');
        if (!serverUrl) {
          throw new Error('Configure your backend server URL in Settings to parse PDF statements.');
        }
        const form = new FormData();
        form.append('file', file);
        const res = await fetch(`${serverUrl}/api/import/pdf`, { method: 'POST', body: form });
        if (!res.ok) {
          let msg = `PDF import failed (HTTP ${res.status}).`;
          try {
            const j = (await res.json()) as { detail?: { message?: string } };
            if (j.detail?.message) msg = j.detail.message;
          } catch {
            // ignore
          }
          throw new Error(msg);
        }
        const data = (await res.json()) as { rows: ImportedStatementRow[] };
        rows = data.rows ?? [];
        if (rows.length === 0) {
          throw new Error('No transaction rows were detected in this PDF.');
        }
      } else {
        throw new Error('Please choose a .csv or .pdf bank/card statement file.');
      }

      const checked = detectDuplicateImports(rows, existingTransactions);
      setCandidates(checked);
      const initialSelected = new Set<number>();
      checked.forEach((item, idx) => {
        if (!item.isDuplicate) initialSelected.add(idx);
      });
      setSelected(initialSelected);
    } catch (err) {
      setError(formatUserError(err, 'Could not read statement file.'));
    } finally {
      setLoading(false);
    }
  };

  const toggleIndex = (idx: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleImport = async () => {
    const toImport = candidates.filter((_, idx) => selected.has(idx));
    if (toImport.length === 0) return;
    setImporting(true);
    setError('');
    try {
      for (const { row } of toImport) {
        await createTransaction({
          type: row.type,
          date: row.date,
          amountPaise: row.amountPaise,
          merchant: row.merchant,
          categoryId: categoryId || undefined,
          paidBy: 'me',
          appId: undefined,
          sourceId: sourceId || undefined,
          splitMode: 'only_mine',
          sharedPaise: 0,
          note: 'Imported from statement',
        });
      }
      showToast({
        message: `Imported ${toImport.length} ${toImport.length === 1 ? 'transaction' : 'transactions'}`,
        tone: 'success',
      });
      setCandidates([]);
      setSelected(new Set());
      onClose();
    } catch (err) {
      setError(formatUserError(err, 'Import failed.'));
    } finally {
      setImporting(false);
    }
  };

  const dupCount = candidates.filter((c) => c.isDuplicate).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-line bg-surface p-6 space-y-4 float-surface animate-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="import-title" className="text-lg font-bold tracking-[-0.02em]">
              Import statement (CSV / PDF)
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              CSV parses offline right in your browser. PDF uses your backend&apos;s <code>pdfplumber</code> parser. Potential duplicates are unchecked automatically.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close import modal"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Account / card" htmlFor="imp-source">
            <Select
              id="imp-source"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              <option value="">Unspecified</option>
              {sources
                .filter((s) => !s.archived)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Default category" htmlFor="imp-cat">
            <Select
              id="imp-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Uncategorized</option>
              {categories
                .filter((c) => !c.archived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,.pdf,text/csv,application/pdf"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <Button
          variant="secondary"
          disabled={loading}
          onClick={() => fileRef.current?.click()}
          className="w-full"
        >
          <Upload className="h-4 w-4" />
          {loading ? 'Reading statement…' : 'Choose CSV or PDF statement'}
        </Button>

        {error && (
          <p role="alert" className="text-xs font-medium text-danger rounded-xl bg-danger-soft px-3 py-2">
            {error}
          </p>
        )}

        {candidates.length > 0 && (
          <>
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                Found <strong>{candidates.length}</strong> rows ·{' '}
                <strong className="text-warn">{dupCount} possible duplicate(s)</strong> unchecked
              </span>
              <span>{selected.size} selected</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-line rounded-2xl border border-line bg-surface-subtle/40 min-h-[120px] max-h-[300px]">
              {candidates.map((item, idx) => (
                <label
                  key={`${item.row.date}-${idx}`}
                  className="flex items-center gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-surface-subtle"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(idx)}
                    onChange={() => toggleIndex(idx)}
                    className="h-4 w-4 accent-teal-600 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold truncate">{item.row.merchant}</span>
                      {item.isDuplicate ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft text-warn px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <AlertCircle className="h-3 w-3" />
                          Duplicate
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft text-accent-ink px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <CheckCircle2 className="h-3 w-3" />
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-soft tabular">
                      {formatDisplayDate(item.row.date)} · {item.row.type}
                    </p>
                  </div>
                  <span className="text-sm font-bold tabular shrink-0">
                    {item.row.type === 'refund' ? '+' : ''}
                    {formatPaise(item.row.amountPaise)}
                  </span>
                </label>
              ))}
            </div>
          </>
        )}

        <div className="flex gap-2 pt-1">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={selected.size === 0 || importing}
            onClick={() => void handleImport()}
          >
            {importing ? 'Importing…' : `Import ${selected.size} selected`}
          </Button>
        </div>
      </div>
    </div>
  );
}
