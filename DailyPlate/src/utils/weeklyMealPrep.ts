import type { MealSlotId, PlannedMeal, Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import {
  pickRecipeForSlot,
  slotsForMealsPerDay,
  type GenerateOptions,
} from "@/utils/generateDayPlan";
import { isSnackPlanSlot, recipeFitsSlot } from "@/utils/planningPrefs";
import { recipeExcludedByDislikeChips } from "@/utils/chipMatching";
import { recipeHasMealPrepOption } from "@/utils/mealPrep";
import { createPlannedMeal, resolveRecipeMacros } from "@/utils/recipeDisplay";
import { FRIDGE_DAYS, withReplacedMeal } from "@/utils/leftovers";
import { pickPreferredVariationId } from "@/utils/variationPrefs";

function addDays(dateKey: string, n: number): string {
  const d = new Date(`${dateKey}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * S10: the batch is cooked on the first open day, and its leftovers take the same meal on the days
 * right after, up to FRIDGE_DAYS after cooking (a 3-serving Monday lunch covers Mon, Tue and Wed).
 * Locked days and days outside the plan are passed over.
 */
/** Most days one batch covers: the cook day plus FRIDGE_DAYS of leftovers. */
export const MAX_BATCH_DAYS = 1 + FRIDGE_DAYS;

/** S10: shown on the plan when the weekly-prep repeat count is more days than a batch keeps. */
export function weeklyPrepCapNote(profile: Pick<UserProfile, "weeklyMealPrepEnabled" | "weeklyMealPrepRepeatCount"> | null | undefined): string | null {
  if (!profile?.weeklyMealPrepEnabled) return null;
  if ((profile.weeklyMealPrepRepeatCount ?? 3) <= MAX_BATCH_DAYS) return null;
  return `Leftovers keep about ${FRIDGE_DAYS} days, so this batch covers ${MAX_BATCH_DAYS} days.`;
}

export function weeklyPrepDays(eligible: string[], repeatCount: number): string[] {
  const cook = [...eligible].sort()[0];
  if (!cook || repeatCount <= 0) return [];
  const days = [cook];
  for (let i = 1; i <= FRIDGE_DAYS && days.length < repeatCount; i++) {
    const day = addDays(cook, i);
    if (eligible.includes(day)) days.push(day);
  }
  return days;
}

function mealPrepBoost(recipe: Recipe): number {
  return recipeHasMealPrepOption(recipe) ? 25 : 0;
}

export function pickWeeklyPrepRecipe(
  slot: MealSlotId,
  options: GenerateOptions,
  excludeIds: Set<string>,
  recipes: Recipe[] = recipeLibrary,
): Recipe | undefined {
  let pool = recipes.filter(
    (r) =>
      recipeFitsSlot(r, slot) &&
      !excludeIds.has(r.id) &&
      !options.dislikedIds.includes(r.id) &&
      !r.tags.includes("beverage") &&
      !recipeExcludedByDislikeChips(r, options.dislikedChips, options.dislikedCustom),
  );
  if (pool.length === 0) return pickRecipeForSlot(recipes, slot, options, excludeIds);

  const weights = pool.map((r) => {
    let w = 10 + mealPrepBoost(r);
    if (options.favoriteIds.includes(r.id)) w += 30;
    return w;
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  let roll = Math.random() * sum;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function applyWeeklyMealPrepToPlans(
  dateKeys: string[],
  dailyPlans: Record<string, PlannedMeal[]>,
  profile: UserProfile,
  options: GenerateOptions,
  lockedDays: string[],
  calorieTarget: number,
  recipes: Recipe[] = recipeLibrary,
): Record<string, PlannedMeal[]> {
  if (!profile.weeklyMealPrepEnabled || !profile.weeklyMealPrepSlot) {
    return dailyPlans;
  }
  // A meal the user buys is never batch-cooked.
  const prepSlot = profile.weeklyMealPrepSlot;
  if ((prepSlot === "breakfast" || prepSlot === "lunch" || prepSlot === "dinner") && profile.mealSources?.[prepSlot] === "buy") {
    return dailyPlans;
  }

  // F7: snacks come from the user's picked foods.
  if (options.snackFoods && isSnackPlanSlot(prepSlot)) return dailyPlans;

  const slot = profile.weeklyMealPrepSlot;
  const repeatCount = profile.weeklyMealPrepRepeatCount ?? 3;
  const eligible = dateKeys.filter((k) => !lockedDays.includes(k));
  if (eligible.length === 0) return dailyPlans;

  const prepKeys = weeklyPrepDays(eligible, repeatCount);
  const usedIds = new Set<string>();
  for (const key of eligible) {
    for (const m of dailyPlans[key] ?? []) usedIds.add(m.recipe.id);
  }

  const recipe = pickWeeklyPrepRecipe(slot, options, usedIds, recipes);
  if (!recipe) return dailyPlans;

  const batchId =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `batch-${Date.now()}`;
  const slotOrder = slotsForMealsPerDay(profile);
  const next = { ...dailyPlans };

  prepKeys.forEach((dateKey, index) => {
    const existing = next[dateKey] ?? [];
    const withoutSlot = existing.filter((m) => m.slot !== slot);
    const otherCals = withoutSlot.reduce((s, m) => s + m.recipe.calories * m.scale, 0);
    const slotBudget = Math.max(300, calorieTarget - otherCals);
    let scale = 1;
    const variationId =
      recipe.variationDetails?.find((v) => v.mealPrep === true)?.id ??
      pickPreferredVariationId(
        recipe,
        slot,
        options.dislikedChips,
        options.dislikedCustom,
        options.snackStyle,
      );
    const recipeCals = resolveRecipeMacros(recipe, variationId).calories;
    if (recipeCals > 0) {
      scale = slotBudget / recipeCals;
      scale = Math.min(1.5, Math.max(0.75, scale));
      scale = Math.round(scale * 10) / 10;
    }
    const created = createPlannedMeal(slot, recipe, {
      scale,
      selectedVariationId: variationId,
      mealPrep: {
        batchId,
        portionsCooked: prepKeys.length,
        portionIndex: index + 1,
        source: "weekly_prep",
        cookDateKey: prepKeys[0],
      },
    });
    // S10: a leftover day remembers the meal it replaced, in case the cook day is skipped.
    const meal = index > 0 ? withReplacedMeal(created, existing.find((m) => m.slot === slot)) : created;
    next[dateKey] = [...withoutSlot, meal].sort(
      (a, b) => slotOrder.indexOf(a.slot) - slotOrder.indexOf(b.slot),
    );
  });

  return next;
}

/** Split date keys into Mon–Sun week buckets (partial weeks allowed). */
export function groupDateKeysByWeek(dateKeys: string[]): string[][] {
  const sorted = [...dateKeys].sort();
  if (sorted.length === 0) return [];
  const groups: string[][] = [];
  let current: string[] = [];
  for (const key of sorted) {
    const d = new Date(key + "T12:00:00");
    const dow = (d.getDay() + 6) % 7;
    if (current.length > 0 && dow === 0) {
      groups.push(current);
      current = [];
    }
    current.push(key);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}
