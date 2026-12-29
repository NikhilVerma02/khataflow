import { describe, expect, it } from 'vitest';
import {
  computeProportionalSharedPaise,
  computeSplit,
  computeTransactionImpact,
  resolveSharedPaise,
} from './split';

describe('split rules (AGENTS.md section 3.3)', () => {
  it('handles all 4 rows of the section 3.3 split table', () => {
    // 1. Me | Only mine | amount | 0
    expect(
      computeSplit({
        amountPaise: 50000,
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
    ).toEqual({
      myExpensePaise: 50000,
      balanceDeltaPaise: 0,
      cardImpactPaise: 50000,
      flatmateSharePaise: 0,
    });

    // 2. Me | Shared S (partial: ₹1,000 with ₹600 shared -> my expense ₹700, collect ₹300)
    expect(
      computeSplit({
        amountPaise: 100000,
        paidBy: 'me',
        splitMode: 'partial',
        sharedPaise: 60000,
      }),
    ).toEqual({
      myExpensePaise: 70000,
      balanceDeltaPaise: 30000,
      cardImpactPaise: 100000,
      flatmateSharePaise: 30000,
    });

    // 3. Flatmate | Shared S (₹400 split 50/50 -> my expense ₹200, balance -₹200)
    expect(
      computeSplit({
        amountPaise: 40000,
        paidBy: 'flatmate',
        splitMode: 'half',
        sharedPaise: 40000,
      }),
    ).toEqual({
      myExpensePaise: 20000,
      balanceDeltaPaise: -20000,
      cardImpactPaise: 0,
      flatmateSharePaise: 20000,
    });

    // 4. Flatmate | Only mine (bought for me) | amount | -amount
    expect(
      computeSplit({
        amountPaise: 25000,
        paidBy: 'flatmate',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
    ).toEqual({
      myExpensePaise: 25000,
      balanceDeltaPaise: -25000,
      cardImpactPaise: 0,
      flatmateSharePaise: 0,
    });
  });

  it('handles odd paise: sharing 101 paise 50/50 -> flatmate 50, me 51', () => {
    const mePaid = computeSplit({
      amountPaise: 101,
      paidBy: 'me',
      splitMode: 'half',
      sharedPaise: 101,
    });
    expect(mePaid.flatmateSharePaise).toBe(50);
    expect(mePaid.balanceDeltaPaise).toBe(50);
    expect(mePaid.myExpensePaise).toBe(51);

    const flatmatePaid = computeSplit({
      amountPaise: 101,
      paidBy: 'flatmate',
      splitMode: 'half',
      sharedPaise: 101,
    });
    expect(flatmatePaid.myExpensePaise).toBe(51);
    expect(flatmatePaid.balanceDeltaPaise).toBe(-51);
    expect(flatmatePaid.flatmateSharePaise).toBe(50);
  });

  it('handles partial split where flatmate paid and kept some private items', () => {
    // Flatmate paid ₹1,000 total, only ₹600 is shared -> my expense ₹300, I owe ₹300
    expect(
      computeSplit({
        amountPaise: 100000,
        paidBy: 'flatmate',
        splitMode: 'partial',
        sharedPaise: 60000,
      }),
    ).toEqual({
      myExpensePaise: 30000,
      balanceDeltaPaise: -30000,
      cardImpactPaise: 0,
      flatmateSharePaise: 70000,
    });
  });

  it('enforces validation constraints on split inputs', () => {
    expect(() =>
      computeSplit({ amountPaise: -100, paidBy: 'me', splitMode: 'only_mine', sharedPaise: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSplit({ amountPaise: 100, paidBy: 'me', splitMode: 'partial', sharedPaise: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSplit({ amountPaise: 100, paidBy: 'me', splitMode: 'partial', sharedPaise: 101 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSplit({ amountPaise: 100, paidBy: 'me', splitMode: 'only_mine', sharedPaise: 50 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSplit({ amountPaise: 100, paidBy: 'me', splitMode: 'half', sharedPaise: 50 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSplit({ amountPaise: 100.5, paidBy: 'me', splitMode: 'only_mine', sharedPaise: 0 }),
    ).toThrow(RangeError);
  });

  it('resolves sharedPaise cleanly from splitMode', () => {
    expect(resolveSharedPaise(100000, 'only_mine')).toBe(0);
    expect(resolveSharedPaise(100000, 'half')).toBe(100000);
    expect(resolveSharedPaise(100000, 'partial', 60000)).toBe(60000);
    expect(() => resolveSharedPaise(100000, 'partial', 0)).toThrow(RangeError);
    expect(() => resolveSharedPaise(100000, 'partial', 100001)).toThrow(RangeError);
  });

  it('inverts signs for refunds and avoids -0', () => {
    const refund = computeTransactionImpact({
      type: 'refund',
      amountPaise: 100000,
      paidBy: 'me',
      splitMode: 'partial',
      sharedPaise: 60000,
    });
    expect(refund).toEqual({
      myExpensePaise: -70000,
      balanceDeltaPaise: -30000,
      cardImpactPaise: -100000,
      flatmateSharePaise: -30000,
    });

    const flatmateRefund = computeTransactionImpact({
      type: 'refund',
      amountPaise: 40000,
      paidBy: 'flatmate',
      splitMode: 'half',
      sharedPaise: 40000,
    });
    expect(flatmateRefund).toEqual({
      myExpensePaise: -20000,
      balanceDeltaPaise: 20000,
      cardImpactPaise: 0,
      flatmateSharePaise: -20000,
    });

    const onlyMineZero = computeTransactionImpact({
      type: 'refund',
      amountPaise: 0,
      paidBy: 'me',
      splitMode: 'only_mine',
      sharedPaise: 0,
    });
    expect(Object.is(onlyMineZero.myExpensePaise, 0)).toBe(true);
    expect(Object.is(onlyMineZero.balanceDeltaPaise, 0)).toBe(true);
    expect(Object.is(onlyMineZero.cardImpactPaise, 0)).toBe(true);
  });

  it('treats settlements as balance-only and transfers as completely excluded', () => {
    // Flatmate pays me ₹100 -> balance decreases by ₹100
    expect(
      computeTransactionImpact({
        type: 'settlement',
        amountPaise: 10000,
        paidBy: 'flatmate',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
    ).toEqual({
      myExpensePaise: 0,
      balanceDeltaPaise: -10000,
      cardImpactPaise: 0,
      flatmateSharePaise: 0,
    });

    // I pay flatmate ₹100 -> balance increases by ₹100
    expect(
      computeTransactionImpact({
        type: 'settlement',
        amountPaise: 10000,
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
    ).toEqual({
      myExpensePaise: 0,
      balanceDeltaPaise: 10000,
      cardImpactPaise: 0,
      flatmateSharePaise: 0,
    });

    // Credit card bill payment transfer
    expect(
      computeTransactionImpact({
        type: 'transfer',
        amountPaise: 2500000,
        paidBy: 'me',
        splitMode: 'only_mine',
        sharedPaise: 0,
      }),
    ).toEqual({
      myExpensePaise: 0,
      balanceDeltaPaise: 0,
      cardImpactPaise: 0,
      flatmateSharePaise: 0,
    });
  });

  it('computes proportional sharedPaise for partial refunds using integer math', () => {
    // Original ₹1,000 with ₹600 shared (60%), refund ₹500 -> ₹300 shared
    expect(computeProportionalSharedPaise(50000, 100000, 60000)).toBe(30000);
    // Original ₹300 with ₹100 shared (1/3), refund ₹100 -> 3333 paise
    expect(computeProportionalSharedPaise(10000, 30000, 10000)).toBe(3333);
    // Full refund matches original sharedPaise
    expect(computeProportionalSharedPaise(100000, 100000, 60000)).toBe(60000);
  });

  it('treats JSON null friendSharePaise from synced server records as unset', () => {
    expect(
      computeTransactionImpact({
        type: 'expense',
        amountPaise: 100000,
        paidBy: 'me',
        splitMode: 'half',
        sharedPaise: 100000,
        friendSharePaise: null as unknown as undefined,
      }),
    ).toEqual({
      myExpensePaise: 50000,
      balanceDeltaPaise: 50000,
      cardImpactPaise: 100000,
      flatmateSharePaise: 50000,
    });
  });
});
