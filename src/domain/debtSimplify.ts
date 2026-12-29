import type { GroupEntry, GroupMember, Paise } from './types';

export interface MemberNetBalance {
  memberId: string;
  name: string;
  /** Positive = others owe this member. Negative = this member owes others. */
  netPaise: Paise;
}

export interface SimplifiedTransfer {
  fromMemberId: string;
  fromName: string;
  toMemberId: string;
  toName: string;
  amountPaise: Paise;
}

/**
 * Computes each member's exact net balance across all non-deleted group entries.
 * Invariant: sum(netPaise) === 0 across the group.
 */
export function computeGroupNetBalances(
  members: readonly GroupMember[],
  entries: readonly GroupEntry[],
): MemberNetBalance[] {
  const netById = new Map<string, number>();
  for (const m of members) netById.set(m.id, 0);

  for (const entry of entries) {
    if (entry.deletedAt) continue;
    // Payer fronted the full amount
    netById.set(entry.paidByMemberId, (netById.get(entry.paidByMemberId) ?? 0) + entry.amountPaise);
    for (const alloc of entry.allocations) {
      netById.set(alloc.memberId, (netById.get(alloc.memberId) ?? 0) - alloc.amountPaise);
    }
  }

  return members.map((m) => ({
    memberId: m.id,
    name: m.name,
    netPaise: netById.get(m.id) ?? 0,
  }));
}

/**
 * Greedy min-cash-flow debt simplifier.
 * Collapses tangled multi-person chains (e.g. A->B ₹500, B->C ₹500, C->A ₹500)
 * into the minimum number of direct transfers (₹0 in a cycle).
 */
export function simplifyGroupDebts(balances: readonly MemberNetBalance[]): SimplifiedTransfer[] {
  const creditors = balances
    .filter((b) => b.netPaise > 0)
    .map((b) => ({ ...b }))
    .sort((a, b) => b.netPaise - a.netPaise || a.memberId.localeCompare(b.memberId));

  const debtors = balances
    .filter((b) => b.netPaise < 0)
    .map((b) => ({ ...b, owed: -b.netPaise }))
    .sort((a, b) => b.owed - a.owed || a.memberId.localeCompare(b.memberId));

  const transfers: SimplifiedTransfer[] = [];
  let ci = 0;
  let di = 0;

  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci]!;
    const d = debtors[di]!;
    const amount = Math.min(c.netPaise, d.owed);

    if (amount > 0) {
      transfers.push({
        fromMemberId: d.memberId,
        fromName: d.name,
        toMemberId: c.memberId,
        toName: c.name,
        amountPaise: amount,
      });
      c.netPaise -= amount;
      d.owed -= amount;
    }

    if (c.netPaise === 0) ci += 1;
    if (d.owed === 0) di += 1;
  }

  return transfers;
}
