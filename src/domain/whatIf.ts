import { addMonths } from './date';
import type { Paise, YearMonth } from './types';

export interface WhatIfInput {
  targetPaise: Paise;
  currentSavedPaise: Paise;
  monthlySavingPaise: Paise;
  monthlyCategorySpendPaise: Paise;
  cutPercent: number; // 0..100
  extraMonthlyPaise?: Paise;
  currentMonth: YearMonth;
}

export interface WhatIfResult {
  remainingPaise: Paise;
  baselineMonths: number | null;
  simulatedMonths: number | null;
  monthsSaved: number;
  monthlyBoostPaise: Paise;
  baselineEtaMonth: YearMonth | null;
  simulatedEtaMonth: YearMonth | null;
}

/**
 * Deterministic "What-If" savings goal simulator.
 * Pure integer-paise math: computes exact completion month before and after cutting category spend.
 */
export function simulateGoalTimeline(input: WhatIfInput): WhatIfResult {
  const remaining = Math.max(0, input.targetPaise - input.currentSavedPaise);
  const clampedCut = Math.min(100, Math.max(0, input.cutPercent));
  const boostFromCut = Math.floor((Math.max(0, input.monthlyCategorySpendPaise) * clampedCut) / 100);
  const monthlyBoost = boostFromCut + Math.max(0, Math.trunc(input.extraMonthlyPaise ?? 0));

  const baseRate = Math.max(0, Math.trunc(input.monthlySavingPaise));
  const simRate = baseRate + monthlyBoost;

  const baselineMonths = remaining === 0 ? 0 : baseRate > 0 ? Math.ceil(remaining / baseRate) : null;
  const simulatedMonths = remaining === 0 ? 0 : simRate > 0 ? Math.ceil(remaining / simRate) : null;

  const monthsSaved =
    baselineMonths !== null && simulatedMonths !== null
      ? Math.max(0, baselineMonths - simulatedMonths)
      : 0;

  return {
    remainingPaise: remaining,
    baselineMonths,
    simulatedMonths,
    monthsSaved,
    monthlyBoostPaise: monthlyBoost,
    baselineEtaMonth: baselineMonths !== null ? addMonths(input.currentMonth, baselineMonths) : null,
    simulatedEtaMonth: simulatedMonths !== null ? addMonths(input.currentMonth, simulatedMonths) : null,
  };
}
