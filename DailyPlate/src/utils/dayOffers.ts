/** D7 / D10: which meals are still to come, and the one-line offers to move calories to them (P8). */
import type { DayMealTracking, MealSlotId, PlannedMeal } from "@/types";
import { isMealLocked } from "@/utils/mealLocks";
import { joinWords, slotName } from "@/utils/mealTargets";

export const slotList = (slots: MealSlotId[]): string => joinWords(slots.map(slotName));

/** Meals not logged, kept or locked: the ones that can still change today. */
export function openMeals(
  meals: PlannedMeal[],
  tracking: DayMealTracking | undefined,
  lockedMeals: Parameters<typeof isMealLocked>[0],
  dateKey: string,
): PlannedMeal[] {
  return meals.filter((m) => !tracking?.[m.slot] && !m.kept && !isMealLocked(lockedMeals, dateKey, m.slot));
}

/** D10: "Move lunch's 650 kcal to dinner?" Null when there's nothing to move, or nowhere to move it. */
export function skipOfferText(skipped: PlannedMeal, open: PlannedMeal[]): string | null {
  const to = open.filter((m) => m.slot !== skipped.slot).map((m) => m.slot);
  const kcal = Math.round((skipped.portion?.target.calories ?? skipped.recipe.calories) / 10) * 10;
  if (!(kcal > 0) || to.length === 0) return null;
  return `Move ${slotName(skipped.slot)}'s ${kcal.toLocaleString("en-US")} kcal to ${slotList(to)}?`;
}
