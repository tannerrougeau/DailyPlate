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

/** A meal still to come, with its kcal now and after re-balancing. */
export type MealChange = { slot: MealSlotId; before: number; after: number };
/** Smaller changes aren't worth asking about. */
const MIN_CHANGE_KCAL = 25;
/** Up to this much per meal is "a bit". */
const A_BIT_KCAL = 150;
/** Within this of what's left counts as using it. */
const SHORT_KCAL = 75;
const kcalText = (n: number) => Math.round(n).toLocaleString("en-US");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * D7: the offer to re-balance the rest of today, in one plain line that says what will change (P8). One meal is named
 * with its kcal before and after; several say which way they go. `left`: kcal left today; `fixed`: kcal of meals still to
 * come that stay as they are (locked or kept). Null when nothing would really change, or when growing would go over.
 */
export function rebalanceOffer(changes: MealChange[], left: number, fixed = 0): { text: string; yes: string; no: string } | null {
  const total = changes.reduce((a, c) => a + c.after - c.before, 0);
  if (Math.abs(total) < MIN_CHANGE_KCAL) return null;
  const bigger = total > 0;
  const planned = changes.reduce((a, c) => a + c.after, 0);
  const free = left - fixed;
  // The protein goal can ask for more food than there are calories for.
  if (bigger && planned > free + SHORT_KCAL) return null;
  const word = bigger ? "bigger" : "smaller";
  // A recipe only gets so large or small (S2), so the meals may stop short of what's left.
  const why = bigger && fixed === 0
    ? planned < left - SHORT_KCAL ? `to use more of your ${kcalText(left)} kcal` : `to use your ${kcalText(left)} kcal`
    : planned > free + SHORT_KCAL ? "to get closer to your target" : "to stay on target";
  if (changes.length === 1) {
    const { slot, before, after } = changes[0]!;
    const name = slotName(slot);
    return {
      text: `${fixed === 0 ? `Only ${name} left. Make it` : `Make ${name}`} ${word} ${why}? ${capital(name)}: ${kcalText(before)} → ${kcalText(after)} kcal`,
      yes: `Make it ${word}`,
      no: "Keep it",
    };
  }
  const moving = changes.filter((c) => (bigger ? c.after > c.before : c.after < c.before));
  const bit = Math.abs(total) / moving.length <= A_BIT_KCAL ? "a bit " : "";
  const one = moving.length === 1;
  return {
    text: `${capital(slotList(moving.map((c) => c.slot)))} ${one ? "gets" : "get"} ${bit}${word} ${why}.`,
    yes: `Make ${one ? "it" : "them"} ${word}`,
    no: `Keep ${one ? "it" : "them"}`,
  };
}
