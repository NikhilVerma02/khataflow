import { assertSafeIntegerPaise, normalizeZero } from './money';
import type { PaidBy, Paise, SplitMode, Transaction } from './types';

export interface SplitInput {
  amountPaise: Paise;
  paidBy: PaidBy;
  splitMode: SplitMode;
  sharedPaise: Paise;
  friendSharePaise?: Paise;
}

export interface SplitResult {
  /** My actual expense contribution in paise (negative for refunds). */
  myExpensePaise: Paise;
  /** Flatmate balance delta in paise. Positive = flatmate owes me; negative = I owe flatmate. */
  balanceDeltaPaise: Paise;
  /** Net impact on my funding source/card statement in paise (negative for refunds, 0 if flatmate paid). */
  cardImpactPaise: Paise;
  /** Flatmate's share of the transaction in paise (for display/breakdowns). */
  flatmateSharePaise: Paise;
}

/**
 * Helper to derive canonical `sharedPaise` from UI split choices.
 */
export function resolveSharedPaise(
  amountPaise: Paise,
  splitMode: SplitMode,
  customSharedPaise?: Paise,
): Paise {
  const amount = assertSafeIntegerPaise(amountPaise, 'amountPaise');
  if (amount < 0) {
    throw new RangeError(`amountPaise must be non-negative, got ${amount}.`);
  }

  switch (splitMode) {
    case 'only_mine':
      return 0;
    case 'half':
      return amount;
    case 'partial': {
      const shared = assertSafeIntegerPaise(customSharedPaise ?? NaN, 'sharedPaise');
      if (shared <= 0 || shared > amount) {
        throw new RangeError(
          `For partial split, sharedPaise must satisfy 0 < sharedPaise <= amountPaise (${amount}), got ${shared}.`,
        );
      }
      return shared;
    }
  }
}

export function assertValidSplitInput(input: SplitInput): void {
  const amount = assertSafeIntegerPaise(input.amountPaise, 'amountPaise');
  const shared = assertSafeIntegerPaise(input.sharedPaise, 'sharedPaise');

  if (amount < 0) {
    throw new RangeError(`amountPaise must be non-negative, got ${amount}.`);
  }
  if (shared < 0 || shared > amount) {
    throw new RangeError(
      `sharedPaise must satisfy 0 <= sharedPaise <= amountPaise (${amount}), got ${shared}.`,
    );
  }

  if (input.splitMode === 'only_mine' && shared !== 0) {
    throw new RangeError(`For splitMode "only_mine", sharedPaise must be 0, got ${shared}.`);
  }
  if (input.splitMode === 'half' && shared !== amount) {
    throw new RangeError(
      `For splitMode "half", sharedPaise must equal amountPaise (${amount}), got ${shared}.`,
    );
  }
  if (input.splitMode === 'partial' && shared <= 0) {
    throw new RangeError(`For splitMode "partial", sharedPaise must be > 0, got ${shared}.`);
  }
}

/**
 * Pure split calculation implementing section 3.3 of AGENTS.md.
 *
 * Let half = floor(S / 2).
 * | Paid by  | Split                | My expense    | Balance (+ flatmate owes me) |
 * | Me       | Only mine            | amount        | 0                            |
 * | Me       | Shared S             | amount - half | +half                        |
 * | Flatmate | Shared S             | S - half      | -(S - half)                  |
 * | Flatmate | Only mine (for me)   | amount        | -amount                      |
 */
export function computeSplit(input: SplitInput): SplitResult {
  assertValidSplitInput(input);

  const { amountPaise, paidBy, splitMode, sharedPaise, friendSharePaise } = input;
  const cardImpactPaise = paidBy === 'me' ? amountPaise : 0;

  // Exact override used by multi-member / percent / shares / exact / paid-for-friends splits
  // Use `!= null` so JSON `null` from older synced records is treated identically to `undefined`.
  if (friendSharePaise != null) {
    const exactFriend = Math.min(amountPaise, Math.max(0, assertSafeIntegerPaise(friendSharePaise, 'friendSharePaise')));
    if (paidBy === 'me') {
      return {
        myExpensePaise: normalizeZero(amountPaise - exactFriend),
        balanceDeltaPaise: normalizeZero(exactFriend),
        cardImpactPaise,
        flatmateSharePaise: normalizeZero(exactFriend),
      };
    }
    const myShare = amountPaise - exactFriend;
    return {
      myExpensePaise: normalizeZero(myShare),
      balanceDeltaPaise: normalizeZero(-myShare),
      cardImpactPaise: 0,
      flatmateSharePaise: normalizeZero(exactFriend),
    };
  }

  if (splitMode === 'only_mine') {
    if (paidBy === 'me') {
      return {
        myExpensePaise: amountPaise,
        balanceDeltaPaise: 0,
        cardImpactPaise,
        flatmateSharePaise: 0,
      };
    }
    return {
      myExpensePaise: amountPaise,
      balanceDeltaPaise: normalizeZero(-amountPaise),
      cardImpactPaise: 0,
      flatmateSharePaise: 0,
    };
  }

  const half = Math.floor(sharedPaise / 2);

  if (paidBy === 'me') {
    return {
      myExpensePaise: normalizeZero(amountPaise - half),
      balanceDeltaPaise: normalizeZero(half),
      cardImpactPaise,
      flatmateSharePaise: normalizeZero(half),
    };
  }

  const myShare = sharedPaise - half;
  return {
    myExpensePaise: normalizeZero(myShare),
    balanceDeltaPaise: normalizeZero(-myShare),
    cardImpactPaise: 0,
    flatmateSharePaise: normalizeZero(amountPaise - myShare),
  };
}

/**
 * Computes the expense, balance, and card impact of any transaction type.
 * - expense: standard split table
 * - refund: negated split table
 * - settlement: balance only (me paid flatmate = +amount, flatmate paid me = -amount)
 * - transfer: excluded from expenses, balance, and card statements
 */
export function computeTransactionImpact(
  tx: Pick<Transaction, 'type' | 'amountPaise' | 'paidBy' | 'splitMode' | 'sharedPaise' | 'friendSharePaise'>,
): SplitResult {
  const amount = assertSafeIntegerPaise(tx.amountPaise, 'amountPaise');
  if (amount < 0) {
    throw new RangeError(`amountPaise must be non-negative, got ${amount}.`);
  }

  switch (tx.type) {
    case 'expense':
      return computeSplit({
        amountPaise: amount,
        paidBy: tx.paidBy,
        splitMode: tx.splitMode,
        sharedPaise: tx.sharedPaise,
        friendSharePaise: tx.friendSharePaise,
      });

    case 'refund': {
      const base = computeSplit({
        amountPaise: amount,
        paidBy: tx.paidBy,
        splitMode: tx.splitMode,
        sharedPaise: tx.sharedPaise,
        friendSharePaise: tx.friendSharePaise,
      });
      return {
        myExpensePaise: normalizeZero(-base.myExpensePaise),
        balanceDeltaPaise: normalizeZero(-base.balanceDeltaPaise),
        cardImpactPaise: normalizeZero(-base.cardImpactPaise),
        flatmateSharePaise: normalizeZero(-base.flatmateSharePaise),
      };
    }

    case 'settlement': {
      const delta = tx.paidBy === 'me' ? amount : -amount;
      return {
        myExpensePaise: 0,
        balanceDeltaPaise: normalizeZero(delta),
        cardImpactPaise: 0,
        flatmateSharePaise: 0,
      };
    }

    case 'transfer':
      return {
        myExpensePaise: 0,
        balanceDeltaPaise: 0,
        cardImpactPaise: 0,
        flatmateSharePaise: 0,
      };
  }
}

/**
 * Suggests a default sharedPaise for a partial refund linked to an original transaction.
 * Uses BigInt half-up rounding so no floating point math is used.
 */
export function computeProportionalSharedPaise(
  refundAmountPaise: Paise,
  originalAmountPaise: Paise,
  originalSharedPaise: Paise,
): Paise {
  const refund = assertSafeIntegerPaise(refundAmountPaise, 'refundAmountPaise');
  const origAmount = assertSafeIntegerPaise(originalAmountPaise, 'originalAmountPaise');
  const origShared = assertSafeIntegerPaise(originalSharedPaise, 'originalSharedPaise');

  if (refund < 0) {
    throw new RangeError(`refundAmountPaise must be non-negative, got ${refund}.`);
  }
  if (origAmount <= 0) {
    throw new RangeError(`originalAmountPaise must be > 0, got ${origAmount}.`);
  }
  if (origShared < 0 || origShared > origAmount) {
    throw new RangeError(
      `originalSharedPaise must satisfy 0 <= originalSharedPaise <= originalAmountPaise.`,
    );
  }

  const num = BigInt(refund) * BigInt(origShared);
  const den = BigInt(origAmount);
  const rounded = (num + den / 2n) / den;
  const result = Number(rounded);
  return Math.min(refund, Math.max(0, result));
}
