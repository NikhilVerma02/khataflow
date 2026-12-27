import { normalizeZero } from './money';
import { computeTransactionImpact } from './split';
import type { Paise, Person, Transaction } from './types';

export interface PersonBalanceSummary {
  personId: string;
  name: string;
  balancePaise: Paise;
  transactionCount: number;
}

export const DEFAULT_PERSON_ID = 'person-default-flatmate';

/**
 * Computes running balance per person across all non-deleted transactions.
 * Transactions without `splitWithId` are attributed to `fallbackPersonId` (default flatmate)
 * for full backwards compatibility with earlier data.
 */
export function computeBalancesByPerson(
  transactions: readonly Transaction[],
  people: readonly Person[],
  fallbackPersonId = DEFAULT_PERSON_ID,
): PersonBalanceSummary[] {
  const byId = new Map<string, PersonBalanceSummary>();
  for (const p of people) {
    if (p.deletedAt) continue;
    byId.set(p.id, {
      personId: p.id,
      name: p.name,
      balancePaise: 0,
      transactionCount: 0,
    });
  }

  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    const impact = computeTransactionImpact(tx);
    if (impact.balanceDeltaPaise === 0) continue;

    const targetId = tx.splitWithId || fallbackPersonId;
    let entry = byId.get(targetId);
    if (!entry) {
      entry = {
        personId: targetId,
        name: targetId === DEFAULT_PERSON_ID ? 'Flatmate' : 'Other',
        balancePaise: 0,
        transactionCount: 0,
      };
      byId.set(targetId, entry);
    }
    entry.balancePaise = normalizeZero(entry.balancePaise + impact.balanceDeltaPaise);
    entry.transactionCount += 1;
  }

  return Array.from(byId.values()).sort((a, b) => {
    const absDiff = Math.abs(b.balancePaise) - Math.abs(a.balancePaise);
    if (absDiff !== 0) return absDiff;
    return a.name.localeCompare(b.name);
  });
}
