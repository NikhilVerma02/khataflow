import type { BreakdownEntry } from './totals';
import type { Category, Paise } from './types';

export interface CategoryLimitStatus {
  categoryId: string;
  categoryName: string;
  limitPaise: Paise;
  spentPaise: Paise;
  leftPaise: Paise;
  percentUsed: number;
  level: 'ok' | 'warning' | 'exceeded';
}

export function computeCategoryLimitStatuses(
  categories: readonly Category[],
  byCategory: readonly BreakdownEntry[],
): CategoryLimitStatus[] {
  const spentMap = new Map(byCategory.map((e) => [e.key, e.myExpensePaise]));

  return categories
    .filter((c) => !c.archived && !c.deletedAt && c.monthlyLimitPaise && c.monthlyLimitPaise > 0)
    .map((c) => {
      const limitPaise = c.monthlyLimitPaise!;
      const spentPaise = spentMap.get(c.id) ?? 0;
      const leftPaise = limitPaise - spentPaise;
      const percentUsed = Math.floor((Math.max(0, spentPaise) * 100) / limitPaise);
      const level: CategoryLimitStatus['level'] =
        percentUsed >= 100 ? 'exceeded' : percentUsed >= 80 ? 'warning' : 'ok';

      return {
        categoryId: c.id,
        categoryName: c.name,
        limitPaise,
        spentPaise,
        leftPaise,
        percentUsed,
        level,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);
}
