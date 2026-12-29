import type { EmiPlan, Paise } from './types';

export interface EmiRealitySummary {
  monthlyEmiPaise: Paise;
  totalInterestPaise: Paise;
  totalGstOnInterestPaise: Paise;
  trueExtraCostPaise: Paise;
  remainingMonths: number;
  remainingOutflowPaise: Paise;
}

/**
 * Exact reducing-balance EMI calculator including hidden GST on interest & processing fees
 * (solves the Indian "No-Cost EMI" surprise!).
 */
export function computeEmiReality(plan: Pick<
  EmiPlan,
  | 'principalPaise'
  | 'annualInterestBps'
  | 'tenureMonths'
  | 'paidMonths'
  | 'processingFeePaise'
  | 'gstOnInterestBps'
  | 'noCostDiscountPaise'
>): EmiRealitySummary {
  const n = Math.max(1, Math.trunc(plan.tenureMonths));
  const p = Math.max(0, Math.trunc(plan.principalPaise));
  const monthlyRate = plan.annualInterestBps / 10000 / 12;

  let monthlyEmi: number;
  let totalInterest: number;
  if (monthlyRate <= 0) {
    monthlyEmi = Math.round(p / n);
    totalInterest = 0;
  } else {
    const pow = Math.pow(1 + monthlyRate, n);
    monthlyEmi = Math.round((p * monthlyRate * pow) / (pow - 1));
    totalInterest = Math.max(0, monthlyEmi * n - p);
  }

  const gstOnInterest = Math.round((totalInterest * Math.max(0, plan.gstOnInterestBps)) / 10000);
  const fee = Math.max(0, Math.trunc(plan.processingFeePaise));
  const discount = Math.max(0, Math.trunc(plan.noCostDiscountPaise));
  const trueExtraCost = Math.max(0, totalInterest - discount + gstOnInterest + fee);

  const remainingMonths = Math.max(0, n - Math.max(0, Math.trunc(plan.paidMonths)));
  const remainingOutflow = remainingMonths * monthlyEmi + Math.round((gstOnInterest * remainingMonths) / n);

  return {
    monthlyEmiPaise: monthlyEmi,
    totalInterestPaise: totalInterest,
    totalGstOnInterestPaise: gstOnInterest,
    trueExtraCostPaise: trueExtraCost,
    remainingMonths,
    remainingOutflowPaise: remainingOutflow,
  };
}

export interface BuyOrWaitImpact {
  safeSpendDaysCost: number | null;
  goalDelayDays: number | null;
  cooldownUnlockIso: string;
}

export function computeBuyOrWaitImpact(input: {
  pricePaise: Paise;
  safeToSpendPerDayPaise: Paise;
  monthlySavingPaise: Paise;
  cooldownHours?: number;
  nowMs?: number;
}): BuyOrWaitImpact {
  const price = Math.max(0, input.pricePaise);
  const safeSpendDaysCost =
    input.safeToSpendPerDayPaise > 0
      ? Math.round((price * 10) / input.safeToSpendPerDayPaise) / 10
      : null;

  const dailySaving = input.monthlySavingPaise > 0 ? input.monthlySavingPaise / 30 : 0;
  const goalDelayDays = dailySaving > 0 ? Math.ceil(price / dailySaving) : null;

  const hours = input.cooldownHours ?? 48;
  const now = input.nowMs ?? Date.now();
  return {
    safeSpendDaysCost,
    goalDelayDays,
    cooldownUnlockIso: new Date(now + hours * 3_600_000).toISOString(),
  };
}
