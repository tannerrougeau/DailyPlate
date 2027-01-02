/**
 * S10: batches are cooked once. Cooking a batch puts its leftovers on the following planned days
 * (same meal), which then show "Leftovers, no cooking", add nothing to groceries (the batch is
 * cooked) and never ask to cook again.
 *   (a) A planned batch: when its cook day is logged, portions not already on a later day are placed.
 *   (b) A normal recipe cooked whole: after Eaten, an offer turns it into a batch from today.
 * Batches in the plan take their leftover days when the plan is made, so the grocery list leaves out
 * the meals they replace. Each leftover day remembers the regular meal it replaced; if the cook day is
 * skipped, those meals go back on the plan and the grocery list (G3).
 */
import { isKept } from "@/utils/snackFoods";
import type { DayMealTracking, MealSlotId, PlannedMeal } from "@/types";
import { mealFoodNutrition, dayHouseholdServings, isPackagedRecipe } from "@/utils/mealPortions";
import { FRIDGE_DAYS, isMealPrepFriendly } from "@/utils/mealPrep";

/** Days after cooking that leftovers are placed on (the fridge limit in the meal-prep notes). */
export { FRIDGE_DAYS };
/** A portion the user put more than FRIDGE_DAYS after cooking (manual meal prep). */
export const FREEZE_NOTE = "Freeze this portion; thaw it in the fridge the night before.";
export const LEFTOVER_LABEL = "Leftovers, no cooking";

/** A day of a batch other than its cook day. */
export function isLeftoverMeal(meal: Pick<PlannedMeal, "mealPrep">): boolean {
  return (meal.mealPrep?.portionIndex ?? 1) > 1;
}

function addDays(dateKey: string, n: number): string {
  const d = new Date(`${dateKey}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type PlanView = {
  dailyPlans: Record<string, PlannedMeal[]>;
  mealTracking: Record<string, DayMealTracking | undefined>;
  lockedDays: string[];
  lockedMeals: string[];
  /** A bought meal that day (F6/G4). */
  isBought: (dateKey: string, slot: MealSlotId) => boolean;
};

export type Placement = {
  dailyPlans: Record<string, PlannedMeal[]>;
  /** Days that got a leftover, in order. */
  placed: string[];
  /** Portions that didn't fit in the next FRIDGE_DAYS days. */
  extra: number;
};

/** Is this meal slot free to take a leftover? */
function openFor(view: PlanView, dateKey: string, slot: MealSlotId, batchId: string): boolean {
  const meal = view.dailyPlans[dateKey]?.find((m) => m.slot === slot);
  if (!meal) return false;
  if (meal.mealPrep?.batchId === batchId) return false;
  if (meal.mealPrep) return false;
  if (isKept(meal)) return false;
  if (view.mealTracking[dateKey]?.[slot]) return false;
  if (view.lockedDays.includes(dateKey) || view.lockedMeals.includes(`${dateKey}:${slot}`)) return false;
  if (view.isBought(dateKey, slot)) return false;
  return true;
}

/**
 * The regular meal a leftover day replaces, kept so it can come back. A batch meal passes on the one
 * it replaced; nothing is kept when the slot was empty.
 */
export function replacedMealOf(previous: PlannedMeal | undefined): PlannedMeal | undefined {
  if (!previous) return undefined;
  if (previous.mealPrep) return previous.mealPrep.replacedMeal;
  return previous;
}

/** A batch meal for a leftover day, remembering the meal it took the place of. */
export function withReplacedMeal(meal: PlannedMeal, previous: PlannedMeal | undefined): PlannedMeal {
  const replaced = replacedMealOf(previous);
  if (!meal.mealPrep || !replaced) return meal;
  return { ...meal, mealPrep: { ...meal.mealPrep, replacedMeal: replaced } };
}

/** A leftover day's meal: the cooked dish, without that day's own extras. */
function leftoverOf(cook: PlannedMeal, index: number, cookDateKey: string, previous: PlannedMeal | undefined): PlannedMeal {
  const { sides: _s, additions: _a, daySize: _d, kept: _k, generated: _g, ...rest } = cook;
  const { replacedMeal: _r, ...batch } = cook.mealPrep!;
  return withReplacedMeal({ ...rest, mealPrep: { ...batch, portionIndex: index, cookDateKey } }, previous);
}

/**
 * (a) Put the batch's leftover portions on the next open planned days at the same meal, up to
 * FRIDGE_DAYS after cooking. Days already holding the batch count. Indices are renumbered by date.
 */
export function placeLeftovers(view: PlanView, cookDateKey: string, slot: MealSlotId): Placement {
  const cook = view.dailyPlans[cookDateKey]?.find((m) => m.slot === slot);
  const batch = cook?.mealPrep;
  if (!cook || !batch) return { dailyPlans: view.dailyPlans, placed: [], extra: 0 };
  const plans = { ...view.dailyPlans };
  const holding = (dateKey: string) => plans[dateKey]?.some((m) => m.mealPrep?.batchId === batch.batchId) ?? false;
  const later = Object.keys(plans).filter((d) => d > cookDateKey && holding(d));
  let missing = batch.portionsCooked - 1 - later.length;
  const placed: string[] = [];
  for (let i = 1; i <= FRIDGE_DAYS && missing > 0; i++) {
    const day = addDays(cookDateKey, i);
    if (holding(day) || !openFor({ ...view, dailyPlans: plans }, day, slot, batch.batchId)) continue;
    plans[day] = plans[day]!.map((m) => (m.slot === slot ? leftoverOf(cook, 0, cookDateKey, m) : m));
    placed.push(day);
    missing -= 1;
  }
  // Renumber the batch by date: cook day 1, then 2, 3…
  const days = Object.keys(plans).filter(holding).sort();
  days.forEach((d, i) => {
    plans[d] = plans[d]!.map((m) =>
      m.mealPrep?.batchId === batch.batchId ? { ...m, mealPrep: { ...m.mealPrep, portionIndex: i + 1, cookDateKey } } : m,
    );
  });
  return { dailyPlans: placed.length > 0 ? plans : view.dailyPlans, placed, extra: Math.max(0, missing) };
}

export type Restored = { dailyPlans: Record<string, PlannedMeal[]>; restored: string[] };

/**
 * G3: the cook day was skipped, so the batch wasn't cooked. Its later days that aren't logged get
 * their regular meal back (or, from before meals were remembered, the same recipe as a regular meal
 * to cook that day), so they're planned and bought as usual.
 */
export function restoreSkippedBatch(
  dailyPlans: Record<string, PlannedMeal[]>,
  mealTracking: Record<string, DayMealTracking | undefined>,
  cookDateKey: string,
  slot: MealSlotId,
): Restored {
  const cook = dailyPlans[cookDateKey]?.find((m) => m.slot === slot);
  const batchId = cook?.mealPrep?.batchId;
  if (!cook || !batchId || isLeftoverMeal(cook)) return { dailyPlans, restored: [] };
  const plans = { ...dailyPlans };
  const restored: string[] = [];
  for (const dateKey of Object.keys(plans).sort()) {
    if (dateKey <= cookDateKey) continue;
    const meals = plans[dateKey]!;
    if (!meals.some((m) => m.mealPrep?.batchId === batchId && !mealTracking[dateKey]?.[m.slot])) continue;
    plans[dateKey] = meals.map((m) => {
      if (m.mealPrep?.batchId !== batchId || mealTracking[dateKey]?.[m.slot]) return m;
      if (m.mealPrep.replacedMeal) return { ...m.mealPrep.replacedMeal, slot: m.slot };
      const { mealPrep: _p, weighedBatchGrams: _w, ...regular } = m;
      return regular;
    });
    restored.push(dateKey);
  }
  return { dailyPlans: restored.length > 0 ? plans : dailyPlans, restored };
}

/**
 * S10: a leftover more than FRIDGE_DAYS after its cook day (only manual meal prep puts one there)
 * shows FREEZE_NOTE. The cook day comes from the batch, or from the plan when it wasn't recorded.
 */
export function isFreezerPortion(
  meal: Pick<PlannedMeal, "mealPrep">,
  dateKey: string,
  dailyPlans?: Record<string, PlannedMeal[]>,
): boolean {
  if (!meal.mealPrep || !isLeftoverMeal(meal)) return false;
  const cook = meal.mealPrep.cookDateKey ?? (dailyPlans ? cookDayOf(dailyPlans, meal.mealPrep.batchId) : null);
  return cook != null && dateKey > addDays(cook, FRIDGE_DAYS);
}

/** The day a batch is cooked: its first portion (or, failing that, its earliest day). */
function cookDayOf(plans: Record<string, PlannedMeal[]>, batchId: string): string | null {
  const days = Object.keys(plans)
    .filter((d) => plans[d]!.some((m) => m.mealPrep?.batchId === batchId))
    .sort();
  const first = days.find((d) => plans[d]!.some((m) => m.mealPrep?.batchId === batchId && m.mealPrep.portionIndex === 1));
  return first ?? days[0] ?? null;
}

/**
 * S10: days a leftover can move to: within FRIDGE_DAYS after cooking, at the same meal, where that
 * meal is open (not logged, locked, kept, bought or another batch) and doesn't already hold this batch.
 */
export function leftoverMoveTargets(view: PlanView, dateKey: string, slot: MealSlotId): string[] {
  const meal = view.dailyPlans[dateKey]?.find((m) => m.slot === slot);
  if (!meal?.mealPrep || !isLeftoverMeal(meal) || view.mealTracking[dateKey]?.[slot]) return [];
  const { batchId } = meal.mealPrep;
  const cook = meal.mealPrep.cookDateKey ?? cookDayOf(view.dailyPlans, batchId);
  if (!cook) return [];
  const out: string[] = [];
  for (let i = 1; i <= FRIDGE_DAYS; i++) {
    const day = addDays(cook, i);
    if (day === dateKey) continue;
    if (openFor(view, day, slot, batchId)) out.push(day);
  }
  return out;
}

/**
 * S10: move a leftover to another day in its window. The day it leaves gets back the meal it had
 * replaced (or, if none was kept, the target day's meal); the target day remembers its own meal.
 * Portions are renumbered by date.
 */
export function moveLeftover(view: PlanView, fromDateKey: string, slot: MealSlotId, toDateKey: string): Record<string, PlannedMeal[]> | null {
  if (!leftoverMoveTargets(view, fromDateKey, slot).includes(toDateKey)) return null;
  const plans = { ...view.dailyPlans };
  const leftover = plans[fromDateKey]!.find((m) => m.slot === slot)!;
  const target = plans[toDateKey]!.find((m) => m.slot === slot)!;
  const { replacedMeal, ...batch } = leftover.mealPrep!;
  const back = replacedMeal ?? target;
  plans[fromDateKey] = plans[fromDateKey]!.map((m) => (m.slot === slot ? { ...back, slot } : m));
  plans[toDateKey] = plans[toDateKey]!.map((m) =>
    m.slot === slot ? withReplacedMeal({ ...leftover, mealPrep: batch }, target) : m,
  );
  const days = Object.keys(plans)
    .filter((d) => plans[d]!.some((m) => m.mealPrep?.batchId === batch.batchId))
    .sort();
  days.forEach((d, i) => {
    plans[d] = plans[d]!.map((m) =>
      m.mealPrep?.batchId === batch.batchId ? { ...m, mealPrep: { ...m.mealPrep, portionIndex: i + 1 } } : m,
    );
  });
  return plans;
}

/** "2 portions didn't fit in the next 4 days. They freeze for up to 3 months." */
export function extraPortionsText(extra: number): string | null {
  if (extra <= 0) return null;
  return `${extra} ${extra === 1 ? "portion" : "portions"} didn't fit in the next ${FRIDGE_DAYS} days. ${extra === 1 ? "It freezes" : "They freeze"} for up to 3 months.`;
}

export type LeftoverOffer = { servings: number; leftovers: number; portionsCooked: number; text: string };

/**
 * (b) After a normal recipe is marked eaten: did they cook the whole recipe? Offered when the recipe
 * is batch-friendly, makes at least 2 more of the household's portions than this meal used, and a
 * following day has an open slot for it. Portions follow the user's sized serving (by calories).
 */
export function leftoverOffer(input: {
  view: PlanView;
  dateKey: string;
  meal: PlannedMeal;
  householdMult: number;
  declined: string[];
}): LeftoverOffer | null {
  const { meal } = input;
  if (meal.mealPrep || isPackagedRecipe(meal.recipe)) return null;
  if (input.declined.includes(`${input.dateKey}:${meal.slot}`)) return null;
  if (!isMealPrepFriendly(meal.recipe, meal.selectedVariationId)) return null;
  // Most library recipes are written per serving; a recipe that makes more says so (servings), or
  // has a standard batch size.
  const servings = (meal.recipe.servings ?? 1) > 1 ? meal.recipe.servings! : (meal.recipe.mealPrepBatchServings ?? 1);
  const perServing = meal.recipe.calories;
  const eaten = mealFoodNutrition(meal).calories;
  if (!(servings > 1) || !(perServing > 0) || !(eaten > 0)) return null;
  const perDay = dayHouseholdServings(meal, input.householdMult) * (eaten / perServing);
  const portionsCooked = Math.min(1 + FRIDGE_DAYS, Math.floor(servings / perDay + 1e-6));
  const leftovers = portionsCooked - 1;
  if (leftovers < 2) return null;
  const free = Array.from({ length: FRIDGE_DAYS }, (_, i) => addDays(input.dateKey, i + 1)).some((d) =>
    openFor(input.view, d, meal.slot, "__none__"),
  );
  if (!free) return null;
  return {
    servings,
    leftovers,
    portionsCooked,
    text: `Made the whole recipe (${servings} servings)? Put the ${leftovers} leftovers on the next days.`,
  };
}
