import { addMonths } from './date';
import { parseRupeesToPaise } from './money';
import type { Category, Paise, Person, YearMonth } from './types';

export interface ParsedHistoryFilter {
  month?: YearMonth;
  categoryId?: string;
  personId?: string;
  minAmountPaise?: Paise;
  maxAmountPaise?: Paise;
  sharedOnly?: boolean;
  queryText?: string;
  chips: string[];
}

/**
 * Deterministic, safe natural-language History filter bar parser (zero SQL, zero LLM needed).
 * Example: "ashu food > 500 last month" -> { personId, categoryId, minAmountPaise: 50000, month }
 */
export function parseNaturalHistoryFilter(
  rawInput: string,
  categories: readonly Category[],
  people: readonly Person[],
  today: string,
): ParsedHistoryFilter {
  let working = rawInput.trim().toLowerCase();
  const chips: string[] = [];
  const result: ParsedHistoryFilter = { chips };
  const currentYm = today.slice(0, 7);

  if (!working) return result;

  // Relative month phrases
  if (/\blast\s+month\b/.test(working)) {
    result.month = addMonths(currentYm, -1);
    chips.push(`Month: ${result.month}`);
    working = working.replace(/\blast\s+month\b/g, ' ');
  } else if (/\bthis\s+month\b/.test(working)) {
    result.month = currentYm;
    chips.push(`Month: ${result.month}`);
    working = working.replace(/\bthis\s+month\b/g, ' ');
  }

  // Amount comparisons (> 500, above 500, < 200, under 200)
  const gtMatch = /(?:>|>=|over|above|more than)\s*₹?\s*(\d+(?:\.\d{1,2})?)/.exec(working);
  if (gtMatch?.[1]) {
    try {
      result.minAmountPaise = parseRupeesToPaise(gtMatch[1]);
      chips.push(`≥ ₹${gtMatch[1]}`);
      working = working.replace(gtMatch[0], ' ');
    } catch {
      // ignore invalid number
    }
  }
  const ltMatch = /(?:<|<=|under|below|less than)\s*₹?\s*(\d+(?:\.\d{1,2})?)/.exec(working);
  if (ltMatch?.[1]) {
    try {
      result.maxAmountPaise = parseRupeesToPaise(ltMatch[1]);
      chips.push(`≤ ₹${ltMatch[1]}`);
      working = working.replace(ltMatch[0], ' ');
    } catch {
      // ignore invalid number
    }
  }

  // Shared / split keywords
  if (/\b(shared|split|splits|unsettled)\b/.test(working)) {
    result.sharedOnly = true;
    chips.push('Shared only');
    working = working.replace(/\b(shared|split|splits|unsettled)\b/g, ' ');
  }

  // Match people by first word / full name
  for (const p of people) {
    if (p.deletedAt) continue;
    const pname = p.name.trim().toLowerCase();
    const firstWord = pname.split(/\s+/)[0] ?? '';
    if (pname && (working.includes(pname) || (firstWord.length >= 3 && working.includes(firstWord)))) {
      result.personId = p.id;
      chips.push(`Person: ${p.name}`);
      working = working.replace(pname, ' ').replace(firstWord, ' ');
      break;
    }
  }

  // Match category names
  for (const c of categories) {
    if (c.deletedAt) continue;
    const cname = c.name.trim().toLowerCase();
    if (cname.length >= 3 && working.includes(cname)) {
      result.categoryId = c.id;
      chips.push(`Category: ${c.name}`);
      working = working.replace(cname, ' ');
      break;
    }
  }

  const leftover = working.replace(/\s+/g, ' ').trim();
  if (leftover) {
    result.queryText = leftover;
  }

  return result;
}
