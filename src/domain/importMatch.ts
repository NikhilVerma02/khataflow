import { diffDaysLocal } from './alerts';
import { formatLocalDateISO, isValidLocalDate } from './date';
import { parseRupeesToPaise } from './money';
import type { ImportedStatementRow, LocalDate, Transaction } from './types';

function normalizeMerchant(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseFlexibleDate(raw: string): LocalDate | null {
  const s = raw.trim().replace(/^"|"$/g, '');
  if (isValidLocalDate(s)) return s;

  // DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const yearRaw = Number(dmy[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    try {
      return formatLocalDateISO({ year, month, day });
    } catch {
      return null;
    }
  }
  return null;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

/**
 * Pure client-side CSV statement parser (works completely offline!).
 * Auto-detects date, description/merchant, debit/credit/amount columns.
 */
export function parseStatementCsv(csvText: string): ImportedStatementRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headerCells = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const dateIdx = headerCells.findIndex((h) => h.includes('date'));
  const descIdx = headerCells.findIndex(
    (h) => h.includes('merchant') || h.includes('description') || h.includes('narration') || h.includes('particular'),
  );
  const amountIdx = headerCells.findIndex((h) => h === 'amount' || h.includes('amount'));
  const debitIdx = headerCells.findIndex((h) => h.includes('debit') || h.includes('withdrawal'));
  const creditIdx = headerCells.findIndex((h) => h.includes('credit') || h.includes('deposit'));
  const typeIdx = headerCells.findIndex((h) => h === 'type' || h.includes('dr/cr'));

  if (dateIdx < 0 || descIdx < 0 || (amountIdx < 0 && debitIdx < 0 && creditIdx < 0)) {
    return [];
  }

  const rows: ImportedStatementRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]!;
    const cols = splitCsvLine(line);
    const date = parseFlexibleDate(cols[dateIdx] ?? '');
    if (!date) continue;

    const merchant = (cols[descIdx] ?? '').replace(/^'/, '').trim().slice(0, 100);
    if (!merchant) continue;

    let amountPaise = 0;
    let type: 'expense' | 'refund' = 'expense';

    const tryParse = (raw: string | undefined): number => {
      if (!raw) return 0;
      const cleaned = raw.replace(/[₹$,\s]/g, '').replace(/Cr|Dr/gi, '');
      if (!cleaned || cleaned === '-') return 0;
      const neg = cleaned.startsWith('-');
      try {
        const val = parseRupeesToPaise(neg ? cleaned.slice(1) : cleaned);
        return neg ? -val : val;
      } catch {
        return 0;
      }
    };

    if (debitIdx >= 0 || creditIdx >= 0) {
      const dr = tryParse(cols[debitIdx]);
      const cr = tryParse(cols[creditIdx]);
      if (dr > 0) {
        amountPaise = dr;
        type = 'expense';
      } else if (cr > 0) {
        amountPaise = cr;
        type = 'refund';
      }
    } else if (amountIdx >= 0) {
      const rawAmt = cols[amountIdx] ?? '';
      const signed = tryParse(rawAmt);
      const typeFlag = (cols[typeIdx] ?? '').toLowerCase();
      if (signed < 0) {
        amountPaise = Math.abs(signed);
        type = 'refund';
      } else {
        amountPaise = signed;
        type =
          typeFlag.includes('cr') || typeFlag.includes('refund') || /cr$/i.test(rawAmt.trim())
            ? 'refund'
            : 'expense';
      }
    }

    if (amountPaise <= 0) continue;
    rows.push({ date, merchant, amountPaise, type, rawLine: line });
  }

  return rows;
}

export interface DuplicateCandidateResult {
  row: ImportedStatementRow;
  isDuplicate: boolean;
  matchedTransactionId?: string;
}

/**
 * Flags imported statement rows that likely duplicate an existing transaction
 * (same amountPaise, date within ±2 days, and overlapping normalized merchant).
 */
export function detectDuplicateImports(
  rows: readonly ImportedStatementRow[],
  existing: readonly Transaction[],
): DuplicateCandidateResult[] {
  const active = existing.filter((t) => !t.deletedAt && (t.type === 'expense' || t.type === 'refund'));

  return rows.map((row) => {
    const normRow = normalizeMerchant(row.merchant);
    const match = active.find((tx) => {
      if (tx.amountPaise !== row.amountPaise) return false;
      if (tx.type !== row.type) return false;
      if (Math.abs(diffDaysLocal(tx.date, row.date)) > 2) return false;
      const normTx = normalizeMerchant(tx.merchant);
      if (!normTx || !normRow) return true;
      return normTx.includes(normRow) || normRow.includes(normTx) || normTx === normRow;
    });

    return {
      row,
      isDuplicate: Boolean(match),
      matchedTransactionId: match?.id,
    };
  });
}
