import type { Paise } from './types';

export type ReceiptItemOwner = 'me' | 'friend' | 'split';

export interface ReceiptLineItem {
  id: string;
  name: string;
  amountPaise: Paise;
  owner: ReceiptItemOwner;
}

export interface ItemizedSplitResult {
  subtotalPaise: Paise;
  taxAndFeesPaise: Paise;
  discountPaise: Paise;
  grandTotalPaise: Paise;
  myPaise: Paise;
  friendPaise: Paise;
  /** Value compatible with KhataFlow's `sharedPaise` partial split when paidBy = 'me'. */
  sharedEquivalentPaise: Paise;
}

/**
 * Splits an itemized Zepto / Swiggy / restaurant bill in exact integer paise.
 * Tax/delivery/fees and discounts are distributed proportionally between my items and friend items.
 * Invariant: myPaise + friendPaise === grandTotalPaise ALWAYS.
 */
export function computeItemizedReceiptSplit(
  items: readonly ReceiptLineItem[],
  taxAndFeesPaise: Paise,
  discountPaise: Paise,
): ItemizedSplitResult {
  const safeTax = Math.max(0, Math.trunc(taxAndFeesPaise));
  const safeDiscount = Math.max(0, Math.trunc(discountPaise));

  let myBase = 0;
  let friendBase = 0;

  for (const item of items) {
    const amt = Math.max(0, Math.trunc(item.amountPaise));
    if (item.owner === 'me') {
      myBase += amt;
    } else if (item.owner === 'friend') {
      friendBase += amt;
    } else {
      const friendHalf = Math.floor(amt / 2);
      friendBase += friendHalf;
      myBase += amt - friendHalf;
    }
  }

  const subtotal = myBase + friendBase;
  const grandTotal = Math.max(0, subtotal + safeTax - safeDiscount);

  if (subtotal === 0 || grandTotal === 0) {
    return {
      subtotalPaise: subtotal,
      taxAndFeesPaise: safeTax,
      discountPaise: safeDiscount,
      grandTotalPaise: grandTotal,
      myPaise: grandTotal,
      friendPaise: 0,
      sharedEquivalentPaise: 0,
    };
  }

  // Exact integer proportional share (friend floors; remainder goes to me so sum === grandTotal)
  const friendTotal = Math.min(grandTotal, Math.floor((grandTotal * friendBase) / subtotal));
  const myTotal = grandTotal - friendTotal;

  // In KhataFlow's split model: when I pay, flatmate owes floor(sharedPaise / 2)
  const sharedEquivalentPaise = Math.min(grandTotal, friendTotal * 2);

  return {
    subtotalPaise: subtotal,
    taxAndFeesPaise: safeTax,
    discountPaise: safeDiscount,
    grandTotalPaise: grandTotal,
    myPaise: myTotal,
    friendPaise: friendTotal,
    sharedEquivalentPaise,
  };
}
