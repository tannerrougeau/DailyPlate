/** D7 / D10: which meals are still to come, and the one-line offers to move calories to them (P8). */
import type { DayMealTracking, MealSlotId, PlannedMeal } from "@/types";
import { isMealLocked } from "@/utils/mealLocks";
import { joinWords, slotName } from "@/utils/mealTargets";
import { isKept } from "@/utils/snackFoods";

export const slotList = (slots: MealSlotId[]): string => joinWords(slots.map(slotName));

/** Meals not logged, kept or locked: the ones that can still change today. */
export function openMeals(
  meals: PlannedMeal[],
  tracking: DayMealTracking | undefined,
  lockedMeals: Parameters<typeof isMealLocked>[0],
  dateKey: string,
): PlannedMeal[] {
  return meals.filter((m) => !tracking?.[m.slot] && !isKept(m) && !isMealLocked(lockedMeals, dateKey, m.slot));
}

/** D10: "Move lunch's 650 kcal to dinner?" Null when there's nothing to move, or nowhere to move it. */
export function skipOfferText(skipped: PlannedMeal, open: PlannedMeal[]): string | null {
  const to = open.filter((m) => m.slot !== skipped.slot).map((m) => m.slot);
  const kcal = Math.round((skipped.portion?.target.calories ?? skipped.recipe.calories) / 10) * 10;
  if (!(kcal > 0) || to.length === 0) return null;
  return `Move ${slotName(skipped.slot)}'s ${kcal.toLocaleString("en-US")} kcal to ${slotList(to)}?`;
}

/** A meal still to come, with its kcal now and after re-balancing. */
export type MealChange = { slot: MealSlotId; before: number; after: number };
/** D7: a gap up to this, either way, is on target. */
export const DAY_GAP_KCAL = 100;
/** Smaller changes aren't worth asking about. */
const MIN_CHANGE_KCAL = 25;
const kcalText = (n: number) => Math.round(n).toLocaleString("en-US");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** D7: kcal the day is missing (or over, below 0): the target minus what's eaten and what's still planned (D11). */
export const dayGap = (target: number, eaten: number, planned: number): number => Math.round(target - eaten - planned);

/**
 * D7: the offer to re-balance the rest of today, in one plain line that names each meal with its kcal before and after
 * (P8): "Dinner and snack left. Make them bigger? Dinner 650 → 760, snack 200 → 240 kcal". `changes`: the open meals;
 * `fixed`: kcal still planned that stays as it is (locked or kept). Null when the day is within 100 kcal of its target,
 * or when the meals can't move that way.
 */
export function rebalanceOffer(changes: MealChange[], day: { target: number; eaten: number; fixed?: number }): { text: string; yes: string; no: string } | null {
  const fixed = day.fixed ?? 0;
  const gap = dayGap(day.target, day.eaten, fixed + changes.reduce((a, c) => a + c.before, 0));
  if (Math.abs(gap) <= DAY_GAP_KCAL) return null;
  const bigger = gap > 0;
  const moving = changes.filter((c) => (bigger ? c.after > c.before : c.after < c.before));
  const total = changes.reduce((a, c) => a + c.after - c.before, 0);
  // Too little to ask about, the wrong way, or so much that the day would miss its target the other way.
  if ((bigger ? total : -total) < MIN_CHANGE_KCAL || Math.abs(total) > Math.abs(gap) + DAY_GAP_KCAL) return null;
  const word = bigger ? "bigger" : "smaller";
  const all = moving.length === changes.length;
  const it = moving.length === 1 ? "it" : "them";
  // With a locked or kept meal still to come, these aren't the only ones left.
  const left = fixed > 0 ? "" : `${changes.length === 1 ? `Only ${slotName(changes[0]!.slot)}` : capital(slotList(changes.map((c) => c.slot)))} left. `;
  const which = left && all ? it : slotList(moving.map((c) => c.slot));
  // Every meal a Yes changes is named, also one that moves the other way.
  const changed = changes.filter((c) => c.after !== c.before);
  const kcal = changed.map((c) => `${slotName(c.slot)}${changes.length === 1 ? ":" : ""} ${kcalText(c.before)} → ${kcalText(c.after)}`).join(", ");
  return { text: `${left}Make ${which} ${word}? ${capital(kcal)} kcal`, yes: `Make ${it} ${word}`, no: `Keep ${it}` };
}
