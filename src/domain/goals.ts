import { diffDaysLocal } from './alerts';
import type { LocalDate, Paise, SavingsGoal } from './types';

export interface GoalProgress {
  goalId: string;
  percentComplete: number;
  remainingPaise: Paise;
  isComplete: boolean;
  daysLeft: number | null;
  suggestedPerMonthPaise: Paise | null;
}

export function computeGoalProgress(goal: SavingsGoal, today: LocalDate): GoalProgress {
  const remainingPaise = Math.max(0, goal.targetPaise - goal.savedPaise);
  const percentComplete =
    goal.targetPaise > 0
      ? Math.min(100, Math.floor((Math.max(0, goal.savedPaise) * 100) / goal.targetPaise))
      : 0;
  const isComplete = goal.savedPaise >= goal.targetPaise && goal.targetPaise > 0;

  if (!goal.targetDate || isComplete) {
    return {
      goalId: goal.id,
      percentComplete,
      remainingPaise,
      isComplete,
      daysLeft: goal.targetDate ? Math.max(0, diffDaysLocal(today, goal.targetDate)) : null,
      suggestedPerMonthPaise: null,
    };
  }

  const daysLeft = diffDaysLocal(today, goal.targetDate);
  if (daysLeft <= 0) {
    return {
      goalId: goal.id,
      percentComplete,
      remainingPaise,
      isComplete,
      daysLeft: 0,
      suggestedPerMonthPaise: remainingPaise,
    };
  }

  const approxMonths = Math.max(1, Math.ceil(daysLeft / 30));
  return {
    goalId: goal.id,
    percentComplete,
    remainingPaise,
    isComplete,
    daysLeft,
    suggestedPerMonthPaise: Math.ceil(remainingPaise / approxMonths),
  };
}
