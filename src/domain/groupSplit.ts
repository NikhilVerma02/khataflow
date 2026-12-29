import type { GroupAllocation, GroupSplitMode, Paise } from './types';

export interface SplitWeightInput {
  memberId: string;
  /**
   * - equal: ignored (all weights = 1)
   * - exact: exact integer paise for this member
   * - percent: percentage value (sum must equal 100)
   * - shares: ratio/share number (e.g. 1.5, 1.0)
   * - away_days: days present in the month (e.g. 20 out of 30)
   */
  value: number;
}

/**
 * Splits `amountPaise` across members using exact deterministic largest-remainder integer math.
 * Invariant: sum(result.amountPaise) === amountPaise ALWAYS (even for primes like 101 paise / 3).
 */
export function computeGroupAllocations(
  amountPaise: Paise,
  mode: GroupSplitMode,
  members: readonly SplitWeightInput[],
): GroupAllocation[] {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Amount must be greater than ₹0.');
  }
  if (members.length === 0) {
    throw new Error('Select at least one group member.');
  }

  if (mode === 'exact') {
    const sum = members.reduce((acc, m) => acc + Math.trunc(m.value), 0);
    if (sum !== amountPaise) {
      throw new Error('Exact shares must add up to the full expense amount.');
    }
    if (members.some((m) => m.value < 0 || !Number.isInteger(m.value))) {
      throw new Error('Exact shares must be non-negative whole paise.');
    }
    return members.map((m) => ({ memberId: m.memberId, amountPaise: Math.trunc(m.value) }));
  }

  const weights =
    mode === 'equal'
      ? members.map((m) => ({ memberId: m.memberId, w: 1 }))
      : members.map((m) => ({ memberId: m.memberId, w: Math.max(0, Number(m.value) || 0) }));

  if (mode === 'percent') {
    const pctSum = weights.reduce((acc, item) => acc + item.w, 0);
    if (Math.abs(pctSum - 100) > 0.01) {
      throw new Error('Percentages must add up to 100%.');
    }
  }

  const totalWeight = weights.reduce((acc, item) => acc + item.w, 0);
  if (totalWeight <= 0) {
    throw new Error('At least one member must have a positive share.');
  }

  // Scale weights deterministically to integer proportions using largest remainder
  const prelim = weights.map((item, idx) => {
    const exact = (amountPaise * item.w) / totalWeight;
    const floorVal = Math.floor(exact);
    return { idx, memberId: item.memberId, floorVal, rem: exact - floorVal };
  });

  let leftover = amountPaise - prelim.reduce((acc, item) => acc + item.floorVal, 0);
  const byRemainder = [...prelim].sort((a, b) => {
    if (b.rem !== a.rem) return b.rem - a.rem;
    return a.idx - b.idx; // deterministic tie-break
  });

  const extra = new Map<number, number>();
  for (let i = 0; i < byRemainder.length && leftover > 0; i += 1) {
    const entry = byRemainder[i]!;
    extra.set(entry.idx, 1);
    leftover -= 1;
  }

  return prelim.map((p) => ({
    memberId: p.memberId,
    amountPaise: p.floorVal + (extra.get(p.idx) ?? 0),
  }));
}
