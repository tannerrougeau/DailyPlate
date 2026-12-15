import type { MealSlotId, Recipe } from "@/types";
import { addDays, fromDateKey, toDateKey } from "@/utils/date";

export const MEAL_PREP_PORTION_PRESETS = [2, 4, 6, 8] as const;

export const DEFAULT_MEAL_PREP_NOTES =
  "Cool completely before storing. Refrigerate up to 4 days in airtight containers. Reheat to 165°F / 74°C. Freeze up to 3 months; thaw overnight in the fridge before reheating.";

function recipeHasMealPrepTag(recipe: Recipe): boolean {
  return recipe.tags.some(
    (t) => t === "meal_prep" || t === "batch_friendly" || t === "meal_prep_friendly",
  );
}

export function variationIsMealPrep(recipe: Recipe, variationId?: string): boolean {
  const details = recipe.variationDetails ?? [];
  const id = variationId ?? details[0]?.id;
  const variation = details.find((v) => v.id === id);
  if (variation && typeof variation.mealPrep === "boolean") return variation.mealPrep;
  return recipeHasMealPrepTag(recipe);
}

/** True when this recipe can be batch-prepped as at least one variation. */
export function recipeHasMealPrepOption(recipe: Recipe): boolean {
  if (recipe.variationDetails?.some((v) => v.mealPrep === true)) return true;
  return recipeHasMealPrepTag(recipe);
}

export function isMealPrepFriendly(recipe: Recipe, variationId?: string): boolean {
  if (recipe.variationDetails?.some((v) => typeof v.mealPrep === "boolean")) {
    return variationIsMealPrep(recipe, variationId);
  }
  return recipeHasMealPrepTag(recipe);
}

/** Variation to persist when cooking leftovers. Prefers the selected meal-prep build. */
export function resolveMealPrepVariationId(
  recipe: Recipe,
  variationId?: string,
): string | undefined {
  if (variationIsMealPrep(recipe, variationId)) {
    const details = recipe.variationDetails ?? [];
    const id = variationId ?? details[0]?.id;
    if (id && details.some((v) => v.id === id)) return id;
  }
  return recipe.variationDetails?.find((v) => v.mealPrep === true)?.id;
}

export function resolveMealPrepNotes(recipe: Recipe): string | null {
  if (recipe.mealPrepNotes?.trim()) return recipe.mealPrepNotes.trim();
  const noteLine = recipe.instructions.find((s) => /^note:/i.test(s.trim()));
  if (noteLine) return noteLine.replace(/^note:\s*/i, "").trim();
  if (isMealPrepFriendly(recipe)) return DEFAULT_MEAL_PREP_NOTES;
  return null;
}

/** Ingredient multiplier for one batch cook (portions × plan scale × household). */
export function mealPrepIngredientMultiplier(
  portionsCooked: number,
  mealScale: number,
  householdMultiplier: number,
): number {
  return portionsCooked * mealScale * householdMultiplier;
}

/** S10: days after cooking that leftovers keep in the fridge. */
export const FRIDGE_DAYS = 4;

/**
 * Suggested days for a batch: consecutive open days from the cook day, within FRIDGE_DAYS after
 * cooking by default (S10). The user can still pick later days; those portions get the freeze note.
 */
export function suggestMealPrepDateKeys(
  startDate: Date,
  count: number,
  lockedDays: string[],
  maxDays = 1 + FRIDGE_DAYS,
): string[] {
  const keys: string[] = [];
  let cursor = new Date(startDate);
  let guard = 0;
  while (keys.length < count && guard < maxDays) {
    const key = toDateKey(cursor);
    if (!lockedDays.includes(key)) keys.push(key);
    cursor = addDays(cursor, 1);
    guard++;
  }
  return keys;
}

/** S10: the most portions a batch suggests: the cook day plus FRIDGE_DAYS, for each person eating. */
export function maxSuggestedPortions(people: number): number {
  return (1 + FRIDGE_DAYS) * Math.max(1, Math.round(people));
}

/**
 * S10: a portion count in steps of the household size, so every count fills whole days
 * (2 people: 2, 4, 6…). One person: at least 2.
 */
export function snapPortions(portions: number, people: number): number {
  const step = Math.max(1, Math.round(people));
  const n = Number.isFinite(portions) ? portions : 0;
  return Math.min(99 - (99 % step), Math.max(step === 1 ? 2 : step, Math.round(n / step) * step));
}

/** Preset counts: multiples of the household size up to the suggested limit, plus the limit. */
export function portionPresets(people: number): number[] {
  const step = Math.max(1, Math.round(people));
  const max = maxSuggestedPortions(step);
  return [...new Set([...MEAL_PREP_PORTION_PRESETS.filter((n) => n % step === 0 && n <= max), max])].sort((a, b) => a - b);
}

export type MealPrepPlacement = {
  /** Days the portions need: one portion per person each day. */
  daysNeeded: number;
  /** Days that get the batch: the picked days, up to daysNeeded. */
  placedDays: number;
  /** Portions on those days (people × days, never more than the count). */
  placedPortions: number;
  unplaced: number;
  /** "2 portions not placed yet. Pick days for them or lower the count." */
  unplacedText: string | null;
};

/**
 * S10: portions are counted for everyone eating the meal, so 10 portions for 2 people fill 5 days.
 * Only the days placed are cooked and bought for.
 */
export function mealPrepPlacement(portions: number, people: number, pickedDays: number): MealPrepPlacement {
  const p = Math.max(1, Math.round(people));
  const daysNeeded = Math.ceil(Math.max(0, portions) / p);
  const placedDays = Math.min(pickedDays, daysNeeded);
  const placedPortions = Math.min(portions, placedDays * p);
  const unplaced = Math.max(0, portions - placedPortions);
  return {
    daysNeeded,
    placedDays,
    placedPortions,
    unplaced,
    unplacedText: unplaced > 0 ? `${unplaced} ${unplaced === 1 ? "portion" : "portions"} not placed yet. Pick days for them or lower the count.` : null,
  };
}

/** Extra day rows in the picker beyond portion count. */
export function mealPrepDayPickerKeys(
  startDate: Date,
  portionsCooked: number,
  lockedDays: string[],
): string[] {
  return suggestMealPrepDateKeys(startDate, portionsCooked + 6, lockedDays, 21);
}

export function formatMealPrepDayLabel(dateKey: string): string {
  return fromDateKey(dateKey).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function defaultSlotForRecipe(recipe: Recipe): MealSlotId {
  return recipe.mealSlots[0] ?? "lunch";
}
