import { describe, expect, it } from 'vitest';
import { computeTransactionImpact, type Person } from '../../domain';
import { evaluateMultiSplit, ME_MEMBER_ID } from './MultiSplitBuilder';

const people: Person[] = [
  { id: 'p-ashu', name: 'Ashu', note: '', archived: false, createdAt: '', updatedAt: '' },
  { id: 'p-karan', name: 'Karan', note: '', archived: false, createdAt: '', updatedAt: '' },
  { id: 'p-rohan', name: 'Rohan', note: '', archived: false, createdAt: '', updatedAt: '' },
  { id: 'p-priya', name: 'Priya', note: '', archived: false, createdAt: '', updatedAt: '' },
];

describe('MultiSplitBuilder evaluation & exact friendSharePaise math', () => {
  it('splits ₹100 equally among 4 people excluding 1 friend', () => {
    const res = evaluateMultiSplit(
      10000,
      {
        enabled: true,
        mode: 'equal',
        selectedIds: [ME_MEMBER_ID, 'p-ashu', 'p-karan', 'p-rohan'],
        weights: {},
      },
      people,
    );
    expect(res.valid).toBe(true);
    expect(res.mySharePaise).toBe(2500);
    expect(res.friendsTotalPaise).toBe(7500);
    expect(res.allocations.some((a) => a.id === 'p-priya')).toBe(false);
  });

  it('supports paying purely on behalf of friends (Me unchecked)', () => {
    const res = evaluateMultiSplit(
      10000,
      {
        enabled: true,
        mode: 'percent',
        selectedIds: ['p-ashu', 'p-karan'],
        weights: { 'p-ashu': '60', 'p-karan': '40' },
      },
      people,
    );
    expect(res.valid).toBe(true);
    expect(res.mySharePaise).toBe(0);
    expect(res.friendsTotalPaise).toBe(10000);
    expect(res.allocations.find((a) => a.id === 'p-ashu')?.amountPaise).toBe(6000);
    expect(res.allocations.find((a) => a.id === 'p-karan')?.amountPaise).toBe(4000);

    // Verify exact impact on the friend child row (0 myExpense, +60 balance, +60 card)
    const impact = computeTransactionImpact({
      type: 'expense',
      amountPaise: 6000,
      paidBy: 'me',
      splitMode: 'partial',
      sharedPaise: 6000,
      friendSharePaise: 6000,
    });
    expect(impact.myExpensePaise).toBe(0);
    expect(impact.balanceDeltaPaise).toBe(6000);
    expect(impact.cardImpactPaise).toBe(6000);
  });

  it('supports shares quantities and rejects invalid percentages', () => {
    const shares = evaluateMultiSplit(
      12000,
      {
        enabled: true,
        mode: 'shares',
        selectedIds: [ME_MEMBER_ID, 'p-ashu'],
        weights: { [ME_MEMBER_ID]: '2', 'p-ashu': '1' },
      },
      people,
    );
    expect(shares.valid).toBe(true);
    expect(shares.mySharePaise).toBe(8000);
    expect(shares.friendsTotalPaise).toBe(4000);

    const badPct = evaluateMultiSplit(
      10000,
      {
        enabled: true,
        mode: 'percent',
        selectedIds: [ME_MEMBER_ID, 'p-ashu'],
        weights: { [ME_MEMBER_ID]: '50', 'p-ashu': '30' },
      },
      people,
    );
    expect(badPct.valid).toBe(false);
  });
});
