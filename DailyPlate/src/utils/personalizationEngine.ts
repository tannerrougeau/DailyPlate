import { effectiveMealSizes } from "@/utils/mealTargets";
import type { DayMealTracking, MealSlotId, PlannedMeal, Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import type { CheckInEntry } from "@/types/tdeeFeedback";
import { checkInScale, isHighScore, isMidLowScore } from "@/utils/checkInScale";
import { addDays, fromDateKey, toDateKey } from "@/utils/date";

export const CUISINE_OPTIONS = [
  { id: "american", label: "American" },
  { id: "mediterranean", label: "Mediterranean" },
  { id: "asian", label: "Asian" },
  { id: "mexican", label: "Mexican" },
  { id: "italian", label: "Italian" },
  { id: "japanese", label: "Japanese" },
] as const;

/** A recipe the user swapped away from (Replace or "New meal"). */
export type SwapLogEntry = { recipeId: string; dateKey: string; at: string };

export type PersonalizationSignals = {
  skippedRecipeIds: Set<string>;
  enjoyedRecipeIds: Set<string>;
  recentRecipeIds: Set<string>;
  /** Swapped away within the last 30 days. */
  swappedRecipeIds: Set<string>;
  /**
   * Cook events per recipe from 7 days back to 7 days ahead. A batch (meal prep, planned
   * leftovers, Low Complexity) counts once, however many days it's eaten.
   */
  recentCounts: Map<string, number>;
  /**
   * Q4: the date of each cook event per recipe, across every planned day (a batch is one event,
   * dated on its first day). Used to check any 7-day window around the day being planned.
   */
  cookDates?: Map<string, string[]>;
  /** Latest check-in said meals felt repetitive (variety 1–2 of 5). */
  wantsMoreVariety: boolean;
  skippedLongPrepCount: number;
  enjoyedBatchCount: number;
  loggedMealCount: number;
  skipRate: number;
};

export type PersonalizationInsight = {
  id: string;
  message: string;
  generatedAt: string;
  /** Short wording (P8). Longer messages saved by older versions don't have it and aren't shown. */
  plain?: true;
};

function totalPrepMinutes(recipe: Recipe): number {
  return recipe.prepMinutes + recipe.cookMinutes;
}

function mealsForDateKey(
  dateKey: string,
  dailyPlans: Record<string, PlannedMeal[]>,
  plannedMeals: PlannedMeal[],
  todayDateKey: string,
): PlannedMeal[] {
  return dailyPlans[dateKey] ?? (dateKey === todayDateKey ? plannedMeals : []);
}

export function analyzePersonalizationSignals(input: {
  mealTracking: Record<string, DayMealTracking>;
  dailyPlans: Record<string, PlannedMeal[]>;
  plannedMeals: PlannedMeal[];
  todayDateKey: string;
  lookbackDays?: number;
  swapLog?: SwapLogEntry[];
  latestCheckIn?: CheckInEntry | null;
}): PersonalizationSignals {
  const lookback = input.lookbackDays ?? 14;
  const anchor = fromDateKey(input.todayDateKey);
  const skippedRecipeIds = new Set<string>();
  const enjoyedRecipeIds = new Set<string>();
  const recentRecipeIds = new Set<string>();
  let skippedLongPrepCount = 0;
  let enjoyedBatchCount = 0;
  let logged = 0;
  let skipped = 0;

  for (let offset = -(lookback - 1); offset <= 0; offset++) {
    const key = toDateKey(addDays(anchor, offset));
    const meals = mealsForDateKey(
      key,
      input.dailyPlans,
      input.plannedMeals,
      input.todayDateKey,
    );
    const dayLog = input.mealTracking[key];
    for (const meal of meals) {
      recentRecipeIds.add(meal.recipe.id);
      const entry = dayLog?.[meal.slot];
      if (!entry) continue;
      logged++;
      if (entry.status === "skipped") {
        skipped++;
        skippedRecipeIds.add(meal.recipe.id);
        if (totalPrepMinutes(meal.recipe) > 35) skippedLongPrepCount++;
      } else {
        enjoyedRecipeIds.add(meal.recipe.id);
        if (
          meal.recipe.tags.includes("batch_friendly") ||
          meal.recipe.tags.includes("meal_prep")
        ) {
          enjoyedBatchCount++;
        }
      }
    }
  }

  const swapCutoff = toDateKey(addDays(anchor, -29));
  const swappedRecipeIds = new Set(
    (input.swapLog ?? []).filter((s) => s.dateKey >= swapCutoff).map((s) => s.recipeId),
  );

  // Repeats: cook events per recipe from 7 days back to 7 days ahead. Every day of one batch
  // shares the batch id, so a 4-day batch is one event, not four repeats.
  const cookEvents = new Map<string, Set<string>>();
  for (let offset = -6; offset <= 7; offset++) {
    const key = toDateKey(addDays(anchor, offset));
    for (const meal of mealsForDateKey(key, input.dailyPlans, input.plannedMeals, input.todayDateKey)) {
      const event = meal.mealPrep?.batchId ? `batch:${meal.mealPrep.batchId}` : `day:${key}`;
      const events = cookEvents.get(meal.recipe.id) ?? new Set<string>();
      events.add(event);
      cookEvents.set(meal.recipe.id, events);
    }
  }
  const recentCounts = new Map([...cookEvents].map(([id, events]) => [id, events.size] as const));

  // Q4: every planned day, so any 7-day window around the day being planned can be checked.
  const firstDate = new Map<string, Map<string, string>>();
  const planKeys = new Set([...Object.keys(input.dailyPlans), input.todayDateKey]);
  for (const key of [...planKeys].sort()) {
    for (const meal of mealsForDateKey(key, input.dailyPlans, input.plannedMeals, input.todayDateKey)) {
      const event = meal.mealPrep?.batchId ? `batch:${meal.mealPrep.batchId}` : `day:${key}`;
      const events = firstDate.get(meal.recipe.id) ?? new Map<string, string>();
      if (!events.has(event)) events.set(event, key);
      firstDate.set(meal.recipe.id, events);
    }
  }
  const cookDates = new Map<string, string[]>([...firstDate].map(([id, events]) => [id, [...events.values()]]));

  const wantsMoreVariety =
    input.latestCheckIn != null && checkInScale(input.latestCheckIn, "mealVarietySatisfaction") <= 2;

  return {
    skippedRecipeIds,
    enjoyedRecipeIds,
    recentRecipeIds,
    swappedRecipeIds,
    recentCounts,
    cookDates,
    wantsMoreVariety,
    skippedLongPrepCount,
    enjoyedBatchCount,
    loggedMealCount: logged,
    skipRate: logged > 0 ? skipped / logged : 0,
  };
}

export function recipePersonalizationBoost(
  recipe: Recipe,
  slot: MealSlotId,
  profile: UserProfile,
  signals: PersonalizationSignals,
  favoriteIds: string[],
): number {
  let boost = 0;

  if (profile.prioritizeMinimalPrep) {
    const prep = totalPrepMinutes(recipe);
    if (prep <= 20 || recipe.tags.includes("quick")) boost += 28;
    else if (prep <= 30) boost += 12;
    else boost -= 10;
  }

  if (profile.weeklyMealPrepEnabled) {
    if (recipe.tags.includes("batch_friendly")) boost += 22;
    if (recipe.tags.includes("meal_prep")) boost += 18;
  }

  const cuisines = profile.preferredCuisines ?? [];
  if (cuisines.length > 0 && cuisines.includes(recipe.cuisine)) {
    boost += 20;
  }

  if (signals.skippedRecipeIds.has(recipe.id)) boost -= 45;
  if (signals.swappedRecipeIds?.has(recipe.id)) boost -= 30;
  if (signals.enjoyedRecipeIds.has(recipe.id)) boost += 16;
  if (signals.recentRecipeIds.has(recipe.id)) boost -= signals.wantsMoreVariety ? 24 : 12;

  if (favoriteIds.includes(recipe.id) && signals.enjoyedRecipeIds.has(recipe.id)) {
    boost += 10;
  }

  const sizes = effectiveMealSizes(profile);
  const size = slot === "breakfast" || slot === "lunch" || slot === "dinner" ? sizes[slot] : undefined;
  if (size === "large" && recipe.calories > 480) boost += 8;
  if (size === "light" && recipe.calories < 380) boost += 8;

  return boost;
}

/**
 * Meal-log patterns that suggest a plan setting. Nothing is changed here: the question queue asks
 * (see logPlanQuestions), and only a Yes applies it.
 */
export function logPlanPatterns(
  profile: UserProfile,
  signals: PersonalizationSignals,
): { skipsLongPrep: boolean; eatsBatchMeals: boolean } {
  return {
    skipsLongPrep:
      !profile.prioritizeMinimalPrep &&
      signals.loggedMealCount >= 4 &&
      signals.skippedLongPrepCount >= 2 &&
      signals.skipRate >= 0.35,
    eatsBatchMeals:
      !profile.weeklyMealPrepEnabled && signals.loggedMealCount >= 5 && signals.enjoyedBatchCount >= 3,
  };
}

function macroSplitLabel(pref: UserProfile["macroSplitPreference"]): string {
  switch (pref) {
    case "higher_carb":
      return "more carbs than fat";
    case "lower_carb":
      return "more fat than carbs";
    default:
      return "balanced carbs and fat";
  }
}

export function buildPersonalizationInsights(input: {
  profile: UserProfile;
  signals: PersonalizationSignals;
  checkInEntry?: CheckInEntry;
  favoriteIds: string[];
  source?: "check_in" | "tracking" | "profile";
}): PersonalizationInsight[] {
  const { profile, signals, checkInEntry: entry, favoriteIds, source } = input;
  const messages: string[] = [];
  // Plan settings only change through a Yes in the question queue, so no "we enabled…" messages here.
  const nextProfile = profile;

  if (entry && source === "check_in") {
    if (isMidLowScore(checkInScale(entry, "mealVarietySatisfaction"))) {
      messages.push(
        "Want more variety? Tap Swap on any meal.",
      );
    }
    if (isHighScore(checkInScale(entry, "recipeEnjoyment")) && favoriteIds.length > 0) {
      messages.push(
        "Your favorites show up more often.",
      );
    }
  }

  if (signals.loggedMealCount >= 3 && source === "tracking") {
    if (signals.skipRate >= 0.4) {
      messages.push(
        "Want something else? Tap Swap on any meal.",
      );
    } else if (signals.enjoyedBatchCount >= 2 && nextProfile.weeklyMealPrepEnabled) {
      messages.push(
        "Batch cooking is on, so you cook on fewer days.",
      );
    }
  }

  if (source === "profile") {
    messages.push(
      `Your plan uses ${macroSplitLabel(nextProfile.macroSplitPreference)}.`,
    );
    if (nextProfile.preferredCuisines?.length) {
      const labels = nextProfile.preferredCuisines
        .map((c) => CUISINE_OPTIONS.find((o) => o.id === c)?.label ?? c)
        .join(", ");
      messages.push(`You'll see more ${labels} meals.`);
    }
  }

  if (messages.length === 0 && signals.loggedMealCount >= 2) {
    messages.push(
      "Log your meals and your plan fits you better.",
    );
  }

  if (messages.length === 0) {
    return [];
  }

  const generatedAt = new Date().toISOString();
  return messages.slice(0, 2).map((message, index) => ({
    id: `${source ?? "general"}-${index}-${message.slice(0, 24).replace(/\s+/g, "-").toLowerCase()}`,
    message,
    generatedAt,
    plain: true as const,
  }));
}

export function pickPrimaryInsight(insights: PersonalizationInsight[]): PersonalizationInsight | null {
  return insights[0] ?? null;
}
