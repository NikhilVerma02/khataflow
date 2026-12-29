import type { Category, Transaction } from './types';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

const BUILTIN_HINTS: Array<{ keywords: string[]; categoryHints: string[] }> = [
  { keywords: ['zepto', 'blinkit', 'bigbasket', 'instamart', 'dmart', 'grocery', 'milk', 'sabzi'], categoryHints: ['grocer'] },
  { keywords: ['swiggy', 'zomato', 'cafe', 'starbucks', 'coffee', 'dominos', 'kfc', 'dinner', 'lunch', 'chai'], categoryHints: ['food', 'dining', 'eat'] },
  { keywords: ['uber', 'ola', 'rapido', 'metro', 'petrol', 'fuel', 'diesel', 'auto', 'flight', 'irctc'], categoryHints: ['travel', 'transport', 'commute', 'fuel'] },
  { keywords: ['rent', 'electricity', 'bescom', 'wifi', 'airtel', 'jio', 'broadband', 'gas', 'maid', 'water'], categoryHints: ['bill', 'utilit', 'rent', 'house'] },
  { keywords: ['netflix', 'spotify', 'prime', 'hotstar', 'youtube', 'icloud', 'subscription', 'gym'], categoryHints: ['sub', 'entertain', 'media'] },
  { keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'decathlon', 'nykaa'], categoryHints: ['shop'] },
  { keywords: ['pharmacy', 'apollo', '1mg', 'hospital', 'doctor', 'clinic', 'medicine'], categoryHints: ['health', 'med'] },
];

/**
 * Local offline self-learning auto-categorizer (zero API cost).
 * Scores candidate categories using the user's own historical merchant tokens first,
 * falling back to built-in Indian merchant hints.
 */
export function predictCategoryId(
  merchant: string,
  history: readonly Transaction[],
  categories: readonly Category[],
): string | undefined {
  const tokens = tokenize(merchant);
  if (tokens.length === 0) return undefined;

  const activeCats = categories.filter((c) => !c.deletedAt && !c.archived);
  if (activeCats.length === 0) return undefined;
  const activeIds = new Set(activeCats.map((c) => c.id));

  // 1. Score from user's own history (exact merchant match weighted heavily)
  const norm = merchant.trim().toLowerCase();
  const scores = new Map<string, number>();

  for (const tx of history) {
    if (tx.deletedAt || !tx.categoryId || !activeIds.has(tx.categoryId)) continue;
    const txNorm = tx.merchant.trim().toLowerCase();
    if (txNorm === norm) {
      scores.set(tx.categoryId, (scores.get(tx.categoryId) ?? 0) + 10);
      continue;
    }
    const txTokens = new Set(tokenize(tx.merchant));
    for (const tok of tokens) {
      if (txTokens.has(tok)) {
        scores.set(tx.categoryId, (scores.get(tx.categoryId) ?? 0) + 2);
      }
    }
  }

  let bestId: string | undefined;
  let bestScore = 0;
  for (const [cid, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestId = cid;
    }
  }
  if (bestId) return bestId;

  // 2. Fallback to built-in Indian merchant keywords
  for (const rule of BUILTIN_HINTS) {
    if (tokens.some((tok) => rule.keywords.some((kw) => tok.includes(kw)))) {
      const cat = activeCats.find((c) =>
        rule.categoryHints.some((h) => c.name.toLowerCase().includes(h)),
      );
      if (cat) return cat.id;
    }
  }

  return undefined;
}
