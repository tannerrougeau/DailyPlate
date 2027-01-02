import { create } from "zustand";
import { queuedTopics, startingDisplayFor, type OnboardingResult } from "@/onboarding/onboardingResult";
import { persist } from "zustand/middleware";
import type { BeverageId, DailyTargets, DayMealTracking, DaySize, MealSlotId, MealTrackingEntry, PantryAmount, PlannedMeal, Recipe, RecipeIngredient, RecipeMealSlotId } from "@/types";
import type { UserProfile } from "@/types/profile";
import { allRecipes, findRecipe } from "@/recipes/recipePool";
import {
  type GenerateOptions,
  generateDayPlan,
  generateSlotsPlan,
  pickRecipeForSlot,
  pickedSnackFor,
  slotsForMealsPerDay,
  sumPlannedMacros,
} from "@/utils/generateDayPlan";
import { closeMessageIn, type ClosedMessages } from "@/utils/closedMessages";
import { isMealLocked, mealLockKey } from "@/utils/mealLocks";
import { isSnackPlanSlot, withPlanningDefaults } from "@/utils/planningPrefs";
import { CHECK_IN_SCALE_MAX, normalizeCheckInHistory } from "@/utils/checkInScale";
import type {
  CalorieRecommendation,
  CheckInEntry,
  CheckInEntryInput,
  CheckInResult,
} from "@/types/tdeeFeedback";
import { buildExperienceRecommendations } from "@/utils/checkInExperience";
import {
  buildCalorieRecommendation,
  daysBetweenDates,
  targetsWithCalories,
} from "@/utils/adaptiveTdee";
import { computeDailyTargets, targetsAfterProfileChange } from "@/utils/tdee";
import { appDay, appTodayKey, dateKeysForRange, fromDateKey, toDateKey, weekDateKeys } from "@/utils/date";
import { trimOldFoods } from "@/utils/foodRetention";
import { linesOfMeal } from "@/utils/mealLines";
import { migrateMealTracking } from "@/utils/mealTracking";
import {
  applyWeeklyMealPrepToPlans,
  groupDateKeysByWeek,
} from "@/utils/weeklyMealPrep";
import {
  applyLowComplexityFromDay,
  applyLowComplexityToPlans,
} from "@/utils/lowComplexityPlan";
import { isKept, pickedSnackFoods, type SnackFood } from "@/utils/snackFoods";
import { applyGoalPortions, isPackagedRecipe, loggedFixedNutrition, mealFoodNutrition, samePortions } from "@/utils/mealPortions";
import { isEatenInstead, recipeFromEaten } from "@/utils/mealActions";
import {
  MAIN_MEALS,
  MEAL_CEILING_SHARE,
  SNACK_FILL_KCAL,
  effectiveMealSizes,
  mealAboveCeiling,
  mealSetupKey,
  slotShares,
  splitMealTargets,
  splitPrefs,
} from "@/utils/mealTargets";
import { mealsPerDayFromSelections } from "@/utils/planningPrefs";
import type { MealCeilingChoice } from "@/types/profile";
import {
  applyTopic,
  topicQuestions,
  type PersonalizeDraft,
  type PersonalizeTopic,
  type TopicId,
} from "@/utils/personalizeTopics";
import { createPlannedMeal, resolveVariationId } from "@/utils/recipeDisplay";
import {
  applySlotBeverageDefaults,
  canonicalBeverageSlot,
  defaultBeverageForSlot,
} from "@/utils/beverages";
import { effectiveMinimumProteinGrams } from "@/utils/proteinMinimum";
import { mergeFoodAvoidLists } from "@/utils/chipMatching";
import { migratePlannedMeals, migrateRecipeIdList } from "@/utils/recipeMigration";
import { pickPreferredVariationId } from "@/utils/variationPrefs";
import {
  analyzePersonalizationSignals,
  buildPersonalizationInsights,
  pickPrimaryInsight,
  type PersonalizationInsight,
} from "@/utils/personalizationEngine";
import {
  buildRecipePreferenceInsight,
} from "@/utils/recipePreferenceSync";
import type { AuthSession } from "@/auth/types";
import type { HouseholdDayOverride } from "@/utils/household";
import { isSavedMeal, sameName, savedMealFrom, savedMealRecipe, type SavedMeal, type SavedMealInput } from "@/utils/savedMeals";
import type { SavedSnack } from "@/utils/snackItems";
import type { SwapLogEntry } from "@/utils/personalizationEngine";
import {
  DISPLAY_ELEMENTS,
  resolveDisplayPrefs,
  simplestView,
  startingDisplayPrefs,
  type Checkpoint,
  type CheckpointState,
  type DisplayElement,
  type DisplayPrefs,
  type NextStepProfileFields,
  type PlanSettings,
} from "@/utils/displayPrefs";
import {
  applyChange,
  avoidConflictQuestions,
  enqueue,
  likePatternQuestions,
  logPlanQuestions,
  recordAnswer,
  tasteQuestions,
  usageQuestions,
  type Question,
  type QuestionChange,
  type QuestionAnswer,
  type QuestionLog,
  type UsageEvent,
  isPaused,
  nextSkipStreak,
  pauseUntil,
  questionsAllowed,
  nextStepQuestion,
  easierMealQuestionId,
  type PauseChoice,
} from "@/utils/questionQueue";
import { isBoughtMeal, withSlotSourceOverride, type SlotSourceOverrides } from "@/utils/boughtMeals";
import { nextStepDue, pickNextStep, type DayLog } from "@/utils/nextBestStep";
import { splitFollowUp, targetFollowUp } from "@/utils/targetFollowUp";
import { pantryKey } from "@/utils/grocery";
import { isLeftoverMeal, leftoverMoveTargets, moveLeftover, placeLeftovers, restoreSkippedBatch, withReplacedMeal, type PlanView } from "@/utils/leftovers";
import { applyFitAnswers, type FitAnswers } from "@/utils/fitYourLife";
import type { FoodItem } from "@/utils/foodTypes";
import type { MealSourceSlot } from "@/types/profile";

export type NavTab = "today" | "plan" | "recipes" | "grocery" | "guide";
/** "calorieFloor": the one-time note that the daily calorie floor applies (T8). */
export type UsageNoteKey = "today" | "plan" | "recipes" | "grocery" | "calorieFloor";

function mealsForDate(
  s: Pick<AppState, "dailyPlans" | "plannedMeals" | "todayDateKey">,
  dateKey: string,
): PlannedMeal[] {
  const raw = s.dailyPlans[dateKey] ?? (dateKey === s.todayDateKey ? s.plannedMeals : []);
  return raw.filter((m) => !m.recipe.tags.includes("beverage") && !m.recipe.id.startsWith("bev-"));
}

/** Entries in the Favorites lists that can be removed one by one. */
export type PreferenceKind = "favoriteChip" | "favoriteCustom" | "avoidChip" | "avoidCustom" | "avoidProtein" | "cuisine";

/**
 * Meals still to come that use this recipe: today and later, not logged, not kept, and not on a
 * locked meal or day. Q3: a new dislike replaces these.
 */
export function upcomingRecipeMeals(
  s: Pick<AppState, "dailyPlans" | "plannedMeals" | "todayDateKey" | "mealTracking" | "lockedMeals" | "lockedDays">,
  recipeId: string,
): { dateKey: string; slot: MealSlotId }[] {
  const keys = new Set(Object.keys(s.dailyPlans).filter((k) => k >= s.todayDateKey));
  keys.add(s.todayDateKey);
  const out: { dateKey: string; slot: MealSlotId }[] = [];
  for (const dateKey of [...keys].sort()) {
    if (s.lockedDays.includes(dateKey)) continue;
    const meals = mealsForDate(s, dateKey);
    for (const m of meals) {
      if (m.recipe.id !== recipeId || isKept(m)) continue;
      if (s.mealTracking[dateKey]?.[m.slot]) continue;
      if (isMealLocked(s.lockedMeals, dateKey, m.slot)) continue;
      out.push({ dateKey, slot: m.slot });
    }
  }
  return out;
}

/**
 * Replace a recipe on every upcomingRecipeMeals slot with another recipe for that meal
 * (regenerateSlot: dislikes, avoids, Q4 variety, the day's other recipes). Returns what changed;
 * a slot with nothing else that fits keeps its recipe.
 */
function replaceRecipeInPlan(get: () => AppState, recipeId: string): ReplacedMeal[] {
  const out: ReplacedMeal[] = [];
  for (const { dateKey, slot } of upcomingRecipeMeals(get(), recipeId)) {
    const before = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
    if (!before) continue;
    get().regenerateSlot(slot, dateKey);
    const after = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
    if (after && after.recipe.id !== before.recipe.id) {
      out.push({ dateKey, slot, before, afterRecipeId: after.recipe.id });
    }
  }
  return out;
}

/**
 * D13: the meals eaten changed from `prevSlots` to the profile's slots. From today on, on days
 * that already have a plan (not locked): a meal turned off is removed unless it was logged or
 * locked; a meal turned on gets a recipe, today included (D11: nothing is assumed eaten).
 * Returns the new plans, or null when nothing changes.
 */
function plansAfterMealSlotChange(
  s: AppState,
  prevSlots: MealSlotId[],
): Pick<AppState, "dailyPlans" | "plannedMeals" | "mealTracking"> | null {
  if (!s.userProfile) return null;
  const nextSlots = slotsForMealsPerDay(s.userProfile);
  const added = nextSlots.filter((x) => !prevSlots.includes(x));
  const removed = prevSlots.filter((x) => !nextSlots.includes(x));
  if (added.length === 0 && removed.length === 0) return null;

  const library = recipesFor(s);
  let working: AppState = s;
  let changed = false;
  const keys = new Set(Object.keys(s.dailyPlans).filter((k) => k >= s.todayDateKey));
  keys.add(s.todayDateKey);
  for (const dateKey of [...keys].sort()) {
    if (working.lockedDays.includes(dateKey)) continue;
    const meals = mealsForDate(working, dateKey);
    if (meals.length === 0) continue; // An unplanned day stays empty (D12 plans today).
    const tracking = working.mealTracking[dateKey];
    const keepsRemoved = (m: PlannedMeal) =>
      tracking?.[m.slot] != null || isMealLocked(working.lockedMeals, dateKey, m.slot);
    let next = meals.filter((m) => !removed.includes(m.slot) || keepsRemoved(m));

    const toAdd = added.filter((slot) => !next.some((m) => m.slot === slot));
    if (toAdd.length > 0) {
      const opts = buildGenerateOptions(working, undefined, dateKey);
      if (opts) {
        const fresh = generateSlotsPlan(library, opts, toAdd, new Set(next.map((m) => m.recipe.id)));
        // D11: nothing is assumed eaten, so a meal turned on applies today too.
        const order = opts.slots;
        if (fresh.length > 0) {
          next = applySlotBeverageDefaults(
            [...next, ...fresh].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot)),
            working.lastBeverageBySlot,
            next,
          );
        }
      }
    }

    const same = next.length === meals.length && next.every((m, i) => m === meals[i]);
    if (same) continue;
    changed = true;
    const removedSlots = meals.filter((m) => !next.includes(m)).map((m) => m.slot);
    let mealTracking = working.mealTracking;
    for (const slot of removedSlots) mealTracking = clearSlotTracking(mealTracking, dateKey, slot);
    working = { ...working, ...setDayMeals(working, dateKey, next), mealTracking };
  }
  return changed
    ? { dailyPlans: working.dailyPlans, plannedMeals: working.plannedMeals, mealTracking: working.mealTracking }
    : null;
}

/**
 * F7: the snacks still to come, today and later, after the Snacks setting changed: made from the picked foods, or normal
 * ones again. Eaten, skipped, kept and locked snacks stay (D8), as do days without a plan.
 */
function plansAfterSnackChange(s: AppState): Pick<AppState, "dailyPlans" | "plannedMeals"> {
  const library = recipesFor(s);
  const picked = pickedSnackFoods(s.userProfile) != null;
  let working: AppState = s;
  const keys = new Set(Object.keys(s.dailyPlans).filter((k) => k >= s.todayDateKey));
  keys.add(s.todayDateKey);
  for (const dateKey of [...keys].sort()) {
    if (s.lockedDays.includes(dateKey)) continue;
    const opts = buildGenerateOptions(working, undefined, dateKey);
    if (!opts) continue;
    let meals = mealsForDate(working, dateKey);
    for (const m of meals) {
      if (!isSnackPlanSlot(m.slot) || isKept(m) || (!picked && !m.pickedSnack)) continue;
      if (s.mealTracking[dateKey]?.[m.slot] || isMealLocked(s.lockedMeals, dateKey, m.slot)) continue;
      const others = new Set(meals.filter((x) => x.slot !== m.slot).map((x) => x.recipe.id));
      const [next] = generateSlotsPlan(library, opts, [m.slot], others);
      if (!next) continue;
      const fresh: PlannedMeal = { ...next, beverageId: m.beverageId, ...(m.daySize ? { daySize: m.daySize } : {}) };
      meals = meals.map((x) => (x.slot === m.slot ? fresh : x));
    }
    if (meals.length > 0) working = { ...working, ...setDayMeals(working, dateKey, meals) };
  }
  return { dailyPlans: working.dailyPlans, plannedMeals: working.plannedMeals };
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function withoutToken(list: string | undefined, token: string): string {
  const t = token.trim().toLowerCase();
  return (list ?? "")
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && x.toLowerCase() !== t)
    .join(", ");
}

/** Profile with one Favorites-list entry removed. */
export function profileWithoutPreference(p: UserProfile, kind: PreferenceKind, value: string): UserProfile {
  switch (kind) {
    case "favoriteChip":
      return { ...p, favoriteFoodChips: p.favoriteFoodChips.filter((c) => c !== value) };
    case "favoriteCustom":
      return { ...p, favoriteFoodCustom: withoutToken(p.favoriteFoodCustom, value) };
    case "avoidChip":
      return { ...p, dislikedFoodChips: p.dislikedFoodChips.filter((c) => c !== value) };
    case "avoidCustom":
      return { ...p, dislikedFoodCustom: withoutToken(p.dislikedFoodCustom, value) };
    case "avoidProtein":
      return { ...p, avoidedProteinSources: (p.avoidedProteinSources ?? []).filter((c) => c !== value) };
    case "cuisine":
      return { ...p, preferredCuisines: (p.preferredCuisines ?? []).filter((c) => c !== value) };
  }
}

function recipesFor(s: Pick<AppState, "userRecipes">): Recipe[] {
  return allRecipes(s.userRecipes);
}

function mergeGroceryDates(selected: string[], generatedKeys: string[]): string[] {
  const next = new Set(selected);
  for (const key of generatedKeys) next.add(key);
  return [...next].sort();
}

function applyDayMealsClear(
  state: Pick<
    AppState,
    "dailyPlans" | "plannedMeals" | "todayDateKey" | "lockedDays" | "lockedMeals" | "macroRedistributionNotices"
  >,
  dateKey: string,
): Pick<AppState, "dailyPlans" | "plannedMeals" | "macroRedistributionNotices"> | null {
  if (state.lockedDays.includes(dateKey)) return null;
  const existing = mealsForDate(state, dateKey);
  const preserved = existing.filter((m) =>
    isMealLocked(state.lockedMeals, dateKey, m.slot),
  );
  const nextDailyPlans = { ...state.dailyPlans };
  if (preserved.length === 0) {
    delete nextDailyPlans[dateKey];
  } else {
    nextDailyPlans[dateKey] = preserved;
  }
  return {
    dailyPlans: nextDailyPlans,
    plannedMeals: dateKey === state.todayDateKey ? preserved : state.plannedMeals,
    macroRedistributionNotices: state.macroRedistributionNotices.filter(
      (k) => k !== dateKey,
    ),
  };
}

function clearDayTracking(
  tracking: Record<string, DayMealTracking>,
  dateKey: string,
): Record<string, DayMealTracking> {
  if (!tracking[dateKey]) return tracking;
  const next = { ...tracking };
  delete next[dateKey];
  return next;
}

function setDayMeals(
  state: Pick<AppState, "dailyPlans" | "plannedMeals" | "todayDateKey">,
  dateKey: string,
  meals: PlannedMeal[],
): Pick<AppState, "dailyPlans" | "plannedMeals"> {
  const nextDailyPlans = { ...state.dailyPlans };
  if (meals.length === 0) {
    delete nextDailyPlans[dateKey];
  } else {
    nextDailyPlans[dateKey] = meals;
  }
  return {
    dailyPlans: nextDailyPlans,
    plannedMeals: dateKey === state.todayDateKey ? meals : state.plannedMeals,
  };
}

function clearSlotTracking(
  tracking: Record<string, DayMealTracking>,
  dateKey: string,
  slot: MealSlotId,
): Record<string, DayMealTracking> {
  const day = tracking[dateKey];
  if (!day?.[slot]) return tracking;
  const nextDay = { ...day };
  delete nextDay[slot];
  const next = { ...tracking };
  if (Object.keys(nextDay).length === 0) {
    delete next[dateKey];
  } else {
    next[dateKey] = nextDay;
  }
  return next;
}

function buildSlotReplacementMeals(
  state: Pick<
    AppState,
    | "lockedMeals"
    | "userProfile"
    | "targets"
    | "dailyPlans"
    | "plannedMeals"
    | "todayDateKey"
    | "favoriteIds"
    | "dislikedIds"
    | "mealTracking"
    | "userRecipes"
    | "lastBeverageBySlot"
  >,
  dateKey: string,
  slot: MealSlotId,
  recipe: Recipe,
): { meals: PlannedMeal[]; redistributed: boolean } | null {
  const opts = buildGenerateOptions(state);
  if (!opts) return null;
  const base = mealsForDate(state, dateKey);
  const others = base.filter((m) => m.slot !== slot);
  const prior = base.find((m) => m.slot === slot);
  const draft = [
    ...others,
    createPlannedMeal(slot, recipe, {
      scale: 1,
      mealPrep: undefined,
      beverageId: prior?.beverageId ?? defaultBeverageForSlot(state.lastBeverageBySlot, slot),
      selectedVariationId: pickPreferredVariationId(
        recipe,
        slot,
        opts.dislikedChips,
        opts.dislikedCustom,
        opts.snackStyle,
      ),
    }),
  ];
  const order = slotsForMealsPerDay(state.userProfile!);
  const sorted = draft.sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  return { meals: sorted, redistributed: false };
}

/** Patch one meal's fields in dailyPlans (and plannedMeals when the day is today). */
function patchMealInDay(
  set: (fn: (s: AppState) => Partial<AppState>) => void,
  get: () => AppState,
  dateKey: string,
  slot: MealSlotId,
  patch: Partial<PlannedMeal>,
) {
  if (!mealsForDate(get(), dateKey).some((m) => m.slot === slot)) return;
  const update = (meals: PlannedMeal[]) =>
    meals.map((m) => (m.slot === slot ? { ...m, ...patch } : m));
  set((s) => ({
    dailyPlans: s.dailyPlans[dateKey]
      ? { ...s.dailyPlans, [dateKey]: update(s.dailyPlans[dateKey]!) }
      : s.dailyPlans,
    plannedMeals: dateKey === s.todayDateKey ? update(s.plannedMeals) : s.plannedMeals,
  }));
}

/** S10: what leftover placement needs to know about the plan. */
function leftoverView(s: AppState, dailyPlans: Record<string, PlannedMeal[]>): PlanView {
  return {
    dailyPlans,
    mealTracking: s.mealTracking,
    lockedDays: s.lockedDays,
    lockedMeals: s.lockedMeals,
    isBought: (dateKey, slot) => isBoughtMeal(s.userProfile, s.slotSourceOverrides, dateKey, slot),
  };
}

/** Remove a recipe's own name from a comma-separated list (older likes/dislikes added it). */
function removeRecipeToken(list: string | undefined, recipeName: string): string {
  const name = recipeName.trim().toLowerCase();
  return (list ?? "")
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t.toLowerCase() !== name)
    .join(", ");
}

/** Record a swap away from `fromId` (ignored when it's the same recipe). */
function logSwap(log: SwapLogEntry[], fromId: string | undefined, toId: string, dateKey: string): SwapLogEntry[] {
  if (!fromId || fromId === toId) return log;
  const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
  return [
    ...log.filter((e) => new Date(e.at).getTime() >= cutoff),
    { recipeId: fromId, dateKey, at: new Date().toISOString() },
  ];
}

/** Apply a checkpoint's `after` state and save the checkpoint. Changes happen only through here. */
function commitCheckpoint(
  set: (partial: Partial<AppState>) => void,
  get: () => AppState,
  what: string,
  why: string,
  before: CheckpointState,
  after: CheckpointState,
  meta: Pick<Checkpoint, "source" | "conclusion"> = {},
): Checkpoint {
  const s = get();
  const cp: Checkpoint = { id: crypto.randomUUID(), at: new Date().toISOString(), what, why, before, after };
  if (meta.source) cp.source = meta.source;
  if (meta.conclusion) cp.conclusion = true;
  const patch: Partial<AppState> = { checkpoints: [cp, ...s.checkpoints].slice(0, 100) };
  if (after.displayPrefs) patch.displayPrefs = after.displayPrefs;
  const profileFields = {
    ...(after.dislikedFoodCustom != null ? { dislikedFoodCustom: after.dislikedFoodCustom } : {}),
    ...(after.ingredientVariety != null ? { ingredientVariety: after.ingredientVariety } : {}),
    ...(after.weeklyMealPrepRepeatCount != null ? { weeklyMealPrepRepeatCount: after.weeklyMealPrepRepeatCount } : {}),
    ...(after.maxLeftoverStreakDays != null ? { maxLeftoverStreakDays: after.maxLeftoverStreakDays } : {}),
    ...(after.planSettings ?? {}),
    ...(after.preferredCuisines ? { preferredCuisines: after.preferredCuisines } : {}),
    ...(after.favoriteFoodCustom != null ? { favoriteFoodCustom: after.favoriteFoodCustom } : {}),
    ...(after.dislikedFoodChips ? { dislikedFoodChips: after.dislikedFoodChips } : {}),
  };
  const nextStepFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(after.profile ?? {})) nextStepFields[k] = v ?? undefined;
  if (s.userProfile && Object.keys(profileFields).length + Object.keys(nextStepFields).length > 0) {
    patch.userProfile = { ...s.userProfile, ...profileFields, ...nextStepFields };
    // Target inputs (T8 calories, a protein minimum) recompute the targets, also on Restore.
    patch.targets = targetsAfterProfileChange(s.userProfile, patch.userProfile, s.targets);
  }
  set(patch);
  return cp;
}

/** Q3: changes that are conclusions about tastes (from a pattern and a Yes), reviewed at the next check-in. */
const CONCLUSION_KINDS = new Set<QuestionChange["kind"]>(["avoid", "preferCuisine", "favoriteFood", "unavoid"]);

export type DayPlanBuildResult = {
  meals: PlannedMeal[];
  redistributed: boolean;
};

export type GenerateDayResult =
  | { ok: true; dateKey: string }
  | { ok: false; reason: "locked_day" | "no_profile" | "nothing_generated" };

export type GenerateOverrides = {
  lowComplexity?: boolean;
};

/** One meal a replacement changed: what was there before and what took its place. */
export type ReplacedMeal = { dateKey: string; slot: MealSlotId; before: PlannedMeal; afterRecipeId: string };

/** Q3: everything a dislike changed, so Undo can put it back. */
export type DislikeUndo = {
  recipeId: string;
  /** One name, or several joined ("A, B and C") after the one-time sweep. */
  recipeName: string;
  /** How many recipes recipeName covers (default 1). */
  recipeCount?: number;
  /** Days with a replaced meal. */
  days: number;
  meals: ReplacedMeal[];
  before: Pick<AppState, "favoriteIds" | "dislikedIds" | "swapLog" | "personalizationInsight" | "macroRedistributionNotices">;
};

function buildDayPlanRespectingLocks(
  state: Pick<
    AppState,
    | "favoriteIds"
    | "dislikedIds"
    | "userProfile"
    | "targets"
    | "lockedMeals"
    | "dailyPlans"
    | "plannedMeals"
    | "todayDateKey"
    | "mealTracking"
    | "userRecipes"
    | "lastBeverageBySlot"
  >,
  dateKey: string,
  overrides?: GenerateOverrides,
  /** Slots to keep as they are besides locked ones (e.g. kept or eaten meals). */
  keepSlots?: Set<MealSlotId>,
): DayPlanBuildResult | null {
  const library = recipesFor(state);
  const opts = buildGenerateOptions(state, overrides, dateKey);
  if (!opts) return null;

  const existing = mealsForDate(state, dateKey);
  const preserved = existing.filter(
    (m) => isMealLocked(state.lockedMeals, dateKey, m.slot) || keepSlots?.has(m.slot) === true,
  );
  const lockedSlots = new Set(preserved.map((m) => m.slot));
  const slotsToFill = opts.slots.filter((s) => !lockedSlots.has(s));

  if (slotsToFill.length === 0) {
    return preserved.length > 0 ? { meals: preserved, redistributed: false } : null;
  }

  let merged: PlannedMeal[];
  if (preserved.length === 0) {
    // Full day replacement — discard any existing unlocked meals.
    merged = generateDayPlan(library, opts);
  } else {
    const usedIds = new Set(preserved.map((m) => m.recipe.id));
    const fresh = generateSlotsPlan(
      library,
      opts,
      slotsToFill,
      usedIds,
    );
    const order = opts.slots;
    merged = [...preserved, ...fresh].sort(
      (a, b) => order.indexOf(a.slot) - order.indexOf(b.slot),
    );
  }

  return {
    meals: applySlotBeverageDefaults(merged, state.lastBeverageBySlot, preserved),
    redistributed: false,
  };
}

function buildGenerateOptions(
  s: Pick<
    AppState,
    | "targets"
    | "favoriteIds"
    | "dislikedIds"
    | "userProfile"
    | "mealTracking"
    | "dailyPlans"
    | "plannedMeals"
    | "todayDateKey"
  > &
    Partial<Pick<AppState, "swapLog" | "tdeeFeedbackHistory">>,
  overrides?: GenerateOverrides,
  /** The day being planned (Q4 repeat windows). */
  dateKey?: string,
): GenerateOptions | null {
  if (!s.userProfile) return null;
  const minimumProteinGrams = effectiveMinimumProteinGrams(s.userProfile);
  const signals = analyzePersonalizationSignals({
    mealTracking: s.mealTracking,
    dailyPlans: s.dailyPlans,
    plannedMeals: s.plannedMeals,
    todayDateKey: s.todayDateKey,
    swapLog: s.swapLog,
    latestCheckIn: s.tdeeFeedbackHistory?.at(-1) ?? null,
  });
  const lowComplexity =
    overrides?.lowComplexity ?? s.userProfile.lowComplexityEnabled === true;
  const avoids = mergeFoodAvoidLists(
    s.userProfile.dislikedFoodChips,
    s.userProfile.dislikedFoodCustom,
    s.userProfile.householdFoodAvoidChips,
    s.userProfile.householdFoodAvoidCustom,
  );
  return {
    dislikedIds: s.dislikedIds,
    dislikedChips: avoids.chips,
    dislikedCustom: avoids.custom,
    favoriteIds: s.favoriteIds,
    favoriteChips: s.userProfile.favoriteFoodChips,
    favoriteCustom: s.userProfile.favoriteFoodCustom ?? "",
    slots: slotsForMealsPerDay(s.userProfile),
    mealTiming: s.userProfile.mealTiming,
    mealSizes: effectiveMealSizes(s.userProfile),
    prioritizeMinProtein: s.userProfile.prioritizeMinProtein !== false,
    minimumProteinGrams,
    lowComplexity,
    snackStyle: s.userProfile.snackStyle ?? "both",
    snackFoods: pickedSnackFoods(s.userProfile),
    maxPrepMinutes: s.userProfile.maxPrepMinutes,
    preferredProteinSources: s.userProfile.preferredProteinSources ?? [],
    avoidedProteinSources: s.userProfile.avoidedProteinSources ?? [],
    kitchenEquipment: s.userProfile.kitchenEquipment,
    cookingLimits: s.userProfile.cookingLimits,
    budget: s.userProfile.budget,
    dateKey,
    ingredientVariety: s.userProfile.ingredientVariety ?? "minimal",
    personalization: {
      profile: s.userProfile,
      signals,
    },
    slotTargets: (() => {
      const slots = slotsForMealsPerDay(s.userProfile);
      const prefs = splitPrefs(s.userProfile, slots);
      return splitMealTargets({
        daily: s.targets,
        slots: slots.map((slot) => ({ slot, kind: "cooked" as const })),
        sizes: prefs.sizes,
        declineFreed: prefs.declineFreed,
        spread: prefs.spread,
        custom: prefs.custom,
        pattern: prefs.pattern,
      });
    })(),
  };
}

function computePersonalizationInsight(
  state: Pick<
    AppState,
    | "userProfile"
    | "mealTracking"
    | "dailyPlans"
    | "plannedMeals"
    | "todayDateKey"
    | "favoriteIds"
    | "tdeeFeedbackHistory"
  >,
  source: "check_in" | "tracking" | "profile",
  checkInEntry?: CheckInEntry,
): PersonalizationInsight | null {
  if (!state.userProfile) return null;
  const signals = analyzePersonalizationSignals({
    mealTracking: state.mealTracking,
    dailyPlans: state.dailyPlans,
    plannedMeals: state.plannedMeals,
    todayDateKey: state.todayDateKey,
  });
  const insights = buildPersonalizationInsights({
    profile: state.userProfile,
    signals,
    checkInEntry: checkInEntry ?? state.tdeeFeedbackHistory.at(-1),
    favoriteIds: state.favoriteIds,
    source,
  });
  return pickPrimaryInsight(insights);
}

export interface AppState {
  nav: NavTab;
  authSession: AuthSession | null;
  onboardingComplete: boolean;
  userProfile: UserProfile | null;
  targets: DailyTargets;
  todayDateKey: string;
  plannedMeals: PlannedMeal[];
  dailyPlans: Record<string, PlannedMeal[]>;
  lockedDays: string[];
  lockedMeals: string[];
  selectedPlanDateKey: string | null;
  grocerySelectedDateKeys: string[];
  /** Items checked off while shopping this trip — stay visible in the list. */
  groceryCheckedKeys: string[];
  /** Items already at home — pantry inventory; persists across plan regenerations. */
  groceryOwnedKeys: string[];
  /** Checked visual state for pantry rows; resets when a new plan is generated. */
  pantryCheckedKeys: string[];
  /** User-created recipes included in generation and the Recipes list. */
  userRecipes: Recipe[];
  /** One-day people count for Today only; does not change onboarding. */
  todayHouseholdOverride: HouseholdDayOverride | null;
  /** dateKey → slot → log entry */
  mealTracking: Record<string, DayMealTracking>;
  /** Snacks logged on Today that were not planned, per day. */
  snackLogs: Record<string, MealTrackingEntry[]>;
  /** Custom snacks saved for reuse, and meals saved as restaurant items (L9, savedMeals.ts). */
  savedSnacks: SavedSnack[];
  /** Recipes swapped away (Replace / New meal), for generation and taste questions. */
  swapLog: SwapLogEntry[];
  /** Optional display switches; null = profile from before display settings (everything on). */
  displayPrefs: Partial<DisplayPrefs> | null;
  /** Rolling 14-day usage, used only to queue questions. */
  usageEvents: UsageEvent[];
  questionQueue: Question[];
  questionLog: QuestionLog;
  lastQuestionAskedAt: string | null;
  /** Skips / "Not now" in a row; 3 or more spaces questions to every 7 days. */
  questionSkipStreak: number;
  /** When the last "next best step" suggestion was queued (at most one a week). */
  lastNextStepAt: string | null;
  /** One-day changes by date and meal: "Cook this instead", and older "buy" marks. */
  slotSourceOverrides: SlotSourceOverrides;
  /** Every applied display or plan change, restorable from Settings. */
  checkpoints: Checkpoint[];
  /** Foods found by name or typed from a label, saved for reuse and offline. */
  myFoods: FoodItem[];
  /** This device: the one-time "photos are sent to our AI provider" note was acknowledged. */
  scanNoticeSeen: boolean;
  /** This device: "Help improve scanning" (keep scan photos and corrections on the device). Off by default. */
  scanCorrections: boolean;
  /** Barcodes read offline, looked up once there's a connection. */
  pendingBarcodes: string[];
  /** Dev panel: a question to show on Today right away (not persisted). */
  devForcedQuestionId: string | null;
  /** Unused since D11 removed assumed meals; kept so older saves and synced data still load. */
  unassumedMeals: Record<string, MealSlotId[]>;
  /** S10: "Made the whole recipe?" answered No, as "date:slot". */
  leftoverOfferDeclined: string[];
  /** G7: how much of an ingredient is at home, keyed by lowercase name. */
  pantryAmounts: Record<string, PantryAmount>;
  dismissedUsageNotes: Record<UsageNoteKey, boolean>;
  favoriteIds: string[];
  dislikedIds: string[];
  /** Q3: what the last dislike took off the plan, for Undo (not persisted). */
  dislikeUndo: DislikeUndo | null;
  /** D12: the day the app last planned by itself; a day cleared after that stays empty. */
  autoPlannedDateKey: string | null;
  /** This device: "Today's meals are ready." was dismissed. */
  autoPlanNoteSeen: boolean;
  /** This device: messages on Today closed with ✕ (Q7), by message key → when. */
  closedMessages: ClosedMessages;
  /** This device: dislikes made before Q3 removed recipes from plans have been swept once. */
  dislikeSweepDone: boolean;
  profileAnchoredAt: string | null;
  tdeeFeedbackHistory: CheckInEntry[];
  lastFeedbackSubmittedAt: string | null;
  lastFeedbackPromptDismissedAt: string | null;
  adaptiveTdeeEstimate: number | null;
  macroRedistributionNotices: string[];
  personalizationInsight: PersonalizationInsight | null;
  /** Last drink chosen per meal slot; used as the default on new plans. */
  lastBeverageBySlot: Partial<Record<RecipeMealSlotId, BeverageId>>;
  /** Transient flag so onboarding can open Settings after “Save your account”. */
  openSettingsOnStart: boolean;
  requestOpenSettings: () => void;
  consumeOpenSettingsRequest: () => void;
  setNav: (tab: NavTab) => void;
  setTargets: (t: Partial<DailyTargets>) => void;
  setUserProfile: (p: UserProfile) => void;
  /** F7: what snacks are planned from. Open snacks today and later follow at once. */
  setSnackFoods: (from: "any" | "picked", foods: SnackFood[]) => void;
  normalizeProfileDefaults: () => void;
  /** Set by src/sync/account.ts from the Supabase session. Signing out never clears local data. */
  setAuthSession: (session: AuthSession | null) => void;
  finishOnboarding: () => void;
  /** Save what onboarding collected: profile, targets, starting display, questions for later. */
  completeOnboarding: (result: OnboardingResult) => void;
  setTodayDateKey: (key: string) => void;
  ensureTodaySynced: () => void;
  setTodayHouseholdOverride: (override: HouseholdDayOverride | null) => void;
  setSelectedPlanDateKey: (key: string | null) => void;
  dismissUsageNote: (key: UsageNoteKey) => void;
  dismissMacroRedistributionNotice: (dateKey: string) => void;
  refreshPersonalization: (source?: "check_in" | "tracking" | "profile") => void;
  /** Q7: ✕ on a Today message; it stays away for about a week. */
  closeMessage: (key: string) => void;
  generateDay: (dateKey?: string, overrides?: GenerateOverrides) => GenerateDayResult;
  generateWeek: (anchorDate?: Date, overrides?: GenerateOverrides) => void;
  generateDays: (startDate: Date, dayCount: number, overrides?: GenerateOverrides) => void;
  generateForDateKeys: (dateKeys: string[], overrides?: GenerateOverrides) => void;
  clearDayMeals: (dateKey: string) => void;
  clearWeekMeals: (anchorDate: Date) => void;
  clearRangeMeals: (dateKeys: string[]) => void;
  generateMonth: (anchorDate?: Date, overrides?: GenerateOverrides) => void;
  addUserRecipe: (recipe: Recipe) => void;
  toggleFavorite: (recipeId: string) => void;
  /** Q3: a new dislike also replaces the recipe on today (if not eaten) and future planned days. */
  toggleDislike: (recipeId: string) => void;
  /** Undo the last dislike: the recipe is no longer disliked and its meals come back. */
  undoDislike: () => void;
  clearDislikeUndo: () => void;
  /**
   * Q3, once per device: take recipes disliked before Q3 off today (if not eaten) and future
   * planned days. Undo puts the meals back; the recipes stay disliked. Returns meals replaced.
   */
  sweepDislikedFromPlan: () => number;
  /** Replace a recipe on today (if not eaten, kept or locked) and upcoming days. Returns days changed. */
  replaceRecipeUpcoming: (recipeId: string) => number;
  /** D12: plan today when it has no plan (once per day). Returns whether it planned. */
  planTodayIfEmpty: () => boolean;
  dismissAutoPlanNote: () => void;
  /** Queue onboarding questions that were skipped or not reached (none in Basic mode). */
  queueTopicQuestions: (topics: PersonalizeTopic[]) => void;
  /** Save one personalization answer (from a queued question on Today). */
  applyTopicAnswer: (topic: TopicId, draft: PersonalizeDraft) => void;
  /** Remove one entry from the Favorites lists; the next plan uses the change. */
  removePreference: (kind: PreferenceKind, value: string) => void;
  regenerateSlot: (slot: PlannedMeal["slot"], dateKey?: string) => void;
  replaceMealSlot: (dateKey: string, slot: MealSlotId, recipeId: string) => void;
  removeMealSlot: (dateKey: string, slot: MealSlotId) => void;
  setMealVariation: (
    dateKey: string,
    slot: PlannedMeal["slot"],
    variationId: string,
  ) => void;
  setMealCarbVariation: (
    dateKey: string,
    slot: PlannedMeal["slot"],
    carbVariationId: import("@/types").CarbVariationId,
  ) => void;
  setMealBeverage: (dateKey: string, slot: PlannedMeal["slot"], beverageId: BeverageId) => void;
  /** Keep a meal that cannot fit its target: use the closest fit and stop showing the notice. */
  keepMeal: (dateKey: string, slot: MealSlotId) => void;
  /**
   * "Size today": this day's serving at 1/2 or 3/4 (null = normal). The removed calories move to the
   * day's other open meals. Returns the previous size (for Undo), or undefined if there's no meal.
   */
  setMealDaySize: (dateKey: string, slot: MealSlotId, size: DaySize | null) => DaySize | null | undefined;
  /** D7 / D10: Yes (or No / Undo) to re-balancing the day around a logged snack or a skipped meal. */
  setRebalance: (dateKey: string, target: RebalanceTarget, on: boolean) => void;
  /** D4: decline (or allow again) moving freed calories to other meals. */
  setDeclineFreedShare: (decline: boolean) => void;
  /**
   * D9: Keep or Spread out for a meal above 60% of the day (null = Reset). Spread out adds a snack
   * when the existing snacks can't take the excess (filled into today's and upcoming plans).
   * Returns what's needed to undo it, or null when nothing applied.
   */
  setMealCeiling: (choice: MealCeilingChoice["choice"] | null) => MealCeilingUndo | null;
  undoMealCeiling: (undo: MealCeilingUndo) => void;
  addSnackLog: (dateKey: string, entry: MealTrackingEntry) => void;
  /** Count a usage event (details opened, Adjust used, meal cards shown). */
  recordUsage: (kind: UsageEvent["kind"], n?: number) => void;
  /** Queue questions from usage and taste patterns (and any extra, e.g. from a check-in). */
  refreshQuestions: (extra?: Question[]) => void;
  /** Mark questions as asked now (for the 3-day spacing). */
  markQuestionsAsked: () => void;
  /** Yes applies the change and returns its checkpoint; Not now / No change nothing. */
  answerQuestion: (id: string, answer: QuestionAnswer) => Checkpoint | null;
  /** Apply a question's change now (a Yes, or a choice on a trade-off sheet), as a checkpoint. */
  applyQuestionChange: (change: QuestionChange, why: string, source?: Question["source"]) => Checkpoint | null;
  setBasicMode: (on: boolean) => void;
  /** Save "fit your life" answers (from onboarding or Settings → How I eat); returns the new profile. */
  setFitAnswers: (answers: FitAnswers) => UserProfile | null;
  pauseQuestions: (choice: PauseChoice) => void;
  resumeQuestions: () => void;
  /** True when questions and suggestions may be shown (not Basic mode, not paused). */
  questionsAllowedNow: () => boolean;
  /** "Cook this instead" for one date; null clears it. "buy" only puts an older mark back (Undo). */
  setSlotSourceOverride: (dateKey: string, slot: MealSourceSlot, source: "buy" | "cook" | null) => void;
  setDisplayPref: (element: DisplayElement, on: boolean) => void;
  /** A plan setting changed in Settings (F3 auto sides…), saved as a checkpoint so it can be undone. */
  setPlanSetting: <K extends keyof PlanSettings>(key: K, value: PlanSettings[K], what: string) => Checkpoint | null;
  /** Profile fields changed in Settings (D2 meal split, T7 protein choice, T8 calories), as one checkpoint. */
  setProfileFields: (fields: NextStepProfileFields, what: string) => Checkpoint | null;
  applySimplestView: () => Checkpoint;
  /** Restore how things were before a checkpoint (saved as a new checkpoint). */
  restoreCheckpoint: (id: string) => Checkpoint | null;
  /** Starting display switches from onboarding. */
  setStartingDisplay: (kind: "basic" | "detailed") => void;
  saveMyFood: (food: FoodItem) => void;
  acknowledgeScanNotice: () => void;
  setScanCorrections: (on: boolean) => void;
  addPendingBarcode: (code: string) => void;
  setPendingBarcodes: (codes: string[]) => void;
  /** Dev panel: show the next queued question on Today now, ignoring spacing. */
  devShowNextQuestion: () => string | null;
  /** Dev panel: clear the 3-day spacing and every Not now / No snooze. */
  devResetQuestionTimers: () => void;
  clearDevForcedQuestion: () => void;
  removeSnackLog: (dateKey: string, loggedAt: string) => void;
  /**
   * B6: log the other foods described with a meal, on lines of their own in it (no slot: an extra meal). Describing the
   * meal again replaces them. Returns the undo.
   */
  logMealLines: (dateKey: string, slot: MealSlotId | undefined, lines: MealTrackingEntry[]) => () => void;
  /**
   * L11: change what was logged for an eaten meal, today only (D8). `change` can also change the plan first (another
   * variation or drink). It keeps the time it was logged. Returns the undo, or null when refused.
   */
  editEatenMeal: (dateKey: string, slot: MealSlotId, change: () => MealTrackingEntry, lines?: MealTrackingEntry[]) => (() => void) | null;
  /** L11: the same for an extra meal, which has no place in the plan. */
  editExtraMeal: (dateKey: string, loggedAt: string, entry: MealTrackingEntry, lines?: MealTrackingEntry[]) => (() => void) | null;
  saveSnack: (snack: Omit<SavedSnack, "id">) => SavedSnack;
  /** Also deletes a tracking-only meal. */
  deleteSavedSnack: (id: string) => void;
  /** L9: save a meal as a restaurant item. Saving one under the same name again replaces it. */
  saveTrackingMeal: (meal: SavedMealInput) => SavedMeal;
  editTrackingMeal: (id: string, change: Pick<SavedMealInput, "name" | "lines">) => void;
  /** "Change to recipe": it moves to the user's recipes, which plans can use. */
  planTrackingMeal: (id: string) => Recipe | null;
  /**
   * Replace today's meals, keeping locked, kept, and eaten meals (and their logs).
   * Returns the previous meals and logs so the change can be undone.
   */
  regenerateToday: () =>
    | { ok: true; previous: { dateKey: string; meals: PlannedMeal[]; tracking: DayMealTracking | null } }
    | { ok: false };
  /** Put a day's meals and meal logs back (Undo for Regenerate today). */
  restoreDay: (dateKey: string, meals: PlannedMeal[], tracking: DayMealTracking | null) => void;
  /**
   * Swap → "Describe what you're having" for a planned meal, today only (D8): the slot shows what was eaten, the
   * entry is logged, and the rest of the day re-sizes around it (D1). Returns the day before, for
   * Undo (restoreDay), or null when refused.
   */
  ateSomethingElse: (
    dateKey: string,
    slot: MealSlotId,
    entry: MealTrackingEntry,
  ) => { meals: PlannedMeal[]; tracking: DayMealTracking | null } | null;
  /** Actual cooked batch weight (g) for a meal and every day of the same batch; null clears it. */
  setWeighedBatch: (dateKey: string, slot: MealSlotId, grams: number | null) => void;
  /** Add whole-food sides to a meal (from the "Add side" suggestion). */
  addMealSides: (dateKey: string, slot: MealSlotId, sides: RecipeIngredient[]) => void;
  /**
   * S10 (a): a batch's cook day was logged; put its leftover portions on the next open days.
   * Returns what changed and the plans before, for Undo.
   */
  placeBatchLeftovers: (dateKey: string, slot: MealSlotId) => { placed: string[]; extra: number; before: Record<string, PlannedMeal[]> } | null;
  /** S10: days this leftover can move to (same meal, within 4 days of cooking, open). */
  leftoverMoveTargets: (dateKey: string, slot: MealSlotId) => string[];
  /** S10: move a leftover to another day in its window; returns the plans before, for Undo. */
  moveLeftover: (fromDateKey: string, slot: MealSlotId, toDateKey: string) => Record<string, PlannedMeal[]> | null;
  /** S10 / G3: the cook day was skipped; the batch's later days get their regular meals back. */
  restoreSkippedBatch: (dateKey: string, slot: MealSlotId) => { restored: string[]; before: Record<string, PlannedMeal[]> } | null;
  /** S10 (b): "Made the whole recipe?" Yes turns the meal into a batch cooked today and places it. */
  acceptLeftoverOffer: (dateKey: string, slot: MealSlotId, portionsCooked: number) => { placed: string[]; extra: number; before: Record<string, PlannedMeal[]> } | null;
  declineLeftoverOffer: (dateKey: string, slot: MealSlotId) => void;
  /** Put plans back (Undo after placing leftovers). */
  restoreDailyPlans: (plans: Record<string, PlannedMeal[]>) => void;
  /** D11: tap "Assumed" to unmark a meal for that day. */
  /** G7: set (or clear with null) how much of an ingredient is at home. */
  setPantryAmount: (name: string, amount: PantryAmount | null) => void;
  /** Remove one side from a meal. */
  removeMealSide: (dateKey: string, slot: MealSlotId, index: number) => void;
  /** S9: "Add to this meal". */
  addMealAddition: (dateKey: string, slot: MealSlotId, item: RecipeIngredient) => void;
  removeMealAddition: (dateKey: string, slot: MealSlotId, index: number) => void;
  setMealFatVariation: (
    dateKey: string,
    slot: PlannedMeal["slot"],
    fatVariationId: import("@/types").FatVariationId,
  ) => void;
  swapMealSlots: (dateKey: string, slotA: MealSlotId, slotB: MealSlotId) => void;
  moveMealToSlot: (
    fromDateKey: string,
    fromSlot: MealSlotId,
    toDateKey: string,
    toSlot: MealSlotId,
  ) => void;
  toggleDayLock: (dateKey: string) => void;
  toggleMealLock: (dateKey: string, slot: PlannedMeal["slot"]) => void;
  toggleGroceryDateSelected: (dateKey: string) => void;
  setGrocerySelectedDateKeys: (keys: string[]) => void;
  toggleGroceryItemChecked: (itemKey: string) => void;
  toggleGroceryItemOwned: (itemKey: string) => void;
  togglePantryItemChecked: (itemKey: string) => void;
  setMealTracking: (
    dateKey: string,
    slot: MealSlotId,
    entry: MealTrackingEntry | null,
  ) => void;
  clearGroceryAll: () => void;
  dismissFeedbackPrompt: () => void;
  submitCheckIn: (
    entry: CheckInEntryInput,
    profileUpdates: Partial<UserProfile>,
  ) => CheckInResult;
  /** @deprecated Use submitCheckIn */
  submitTdeeFeedback: (entry: CheckInEntryInput) => CalorieRecommendation;
  /**
   * Check-in Apply. With `protein`, T7's "Use the recommended" choice also replaces a typed protein
   * minimum. A typed calorie target (T8) follows the applied value, since the user chose it.
   */
  applyCalorieRecommendation: (calories: number, protein?: { recommendedG: number }) => void;
  assignMealPrepBatch: (params: {
    recipe: Recipe;
    slot: MealSlotId;
    portionsCooked: number;
    dateKeys: string[];
    scale?: number;
    selectedVariationId?: string;
  }) => void;
}

const defaultTargets: DailyTargets = {
  calories: 2200,
  protein: 165,
  carbs: 220,
  fat: 73,
  fiber: 31,
};

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      nav: "today",
      authSession: null,
      onboardingComplete: false,
      userProfile: null,
      targets: defaultTargets,
      todayDateKey: appTodayKey(),
      plannedMeals: [],
      dailyPlans: {},
      lockedDays: [],
      lockedMeals: [],
      selectedPlanDateKey: null,
      grocerySelectedDateKeys: [],
      groceryCheckedKeys: [],
      groceryOwnedKeys: [],
      pantryCheckedKeys: [],
      userRecipes: [],
      todayHouseholdOverride: null,
      lastBeverageBySlot: {},
      mealTracking: {},
      snackLogs: {},
      savedSnacks: [],
      swapLog: [],
      displayPrefs: null,
      usageEvents: [],
      questionQueue: [],
      questionLog: {},
      lastQuestionAskedAt: null,
      questionSkipStreak: 0,
      lastNextStepAt: null,
      slotSourceOverrides: {},
      checkpoints: [],
      myFoods: [],
      scanNoticeSeen: false,
      scanCorrections: false,
      pendingBarcodes: [],
      devForcedQuestionId: null,
      unassumedMeals: {},
      leftoverOfferDeclined: [],
      pantryAmounts: {},
      dismissedUsageNotes: {
        today: false,
        plan: false,
        recipes: false,
        grocery: false,
        calorieFloor: false,
      },
      favoriteIds: [],
      dislikedIds: [],
      dislikeUndo: null,
      autoPlannedDateKey: null,
      autoPlanNoteSeen: false,
      closedMessages: {},
      dislikeSweepDone: false,
      profileAnchoredAt: null,
      tdeeFeedbackHistory: [],
      lastFeedbackSubmittedAt: null,
      lastFeedbackPromptDismissedAt: null,
      adaptiveTdeeEstimate: null,
      macroRedistributionNotices: [],
      personalizationInsight: null,
      openSettingsOnStart: false,
      requestOpenSettings: () => set({ openSettingsOnStart: true }),
      consumeOpenSettingsRequest: () => set({ openSettingsOnStart: false }),

      setNav: (tab) => set({ nav: tab }),

      setTargets: (partial) =>
        set((s) => ({
          targets: { ...s.targets, ...partial },
        })),

      setUserProfile: (p) => {
        const prev = get().userProfile;
        set({ userProfile: withPlanningDefaults(p) });
        // D13: a meal turned on or off comes onto or off today (if not eaten) and later days;
        // the portion subscription then re-sizes the other meals.
        if (prev) {
          const plans = plansAfterMealSlotChange(get(), slotsForMealsPerDay(prev));
          if (plans) set(plans);
        }
        const insight = computePersonalizationInsight(get(), "profile");
        if (insight) set({ personalizationInsight: insight });
      },

      setSnackFoods: (from, foods) => {
        const s = get();
        if (!s.userProfile) return;
        const before = pickedSnackFoods(s.userProfile);
        const userProfile: UserProfile = { ...s.userProfile, snackFrom: from, snackFoods: foods };
        const after = pickedSnackFoods(userProfile);
        // An empty list plans any snack, so choosing it changes nothing yet.
        set({ userProfile, ...(before || after ? plansAfterSnackChange({ ...s, userProfile }) : {}) });
      },

      /** Backfills fields older saves predate, so every profile behaves like a new one. */
      normalizeProfileDefaults: () => {
        const state = get();
        const profile = state.userProfile;
        const history = normalizeCheckInHistory(state.tdeeFeedbackHistory);
        const nextProfile = profile ? withPlanningDefaults(profile) : profile;
        const dailyPlans = Object.fromEntries(
          Object.entries(state.dailyPlans).map(([key, meals]) => [
            key,
            migratePlannedMeals(meals, state.userRecipes),
          ]),
        );
        const plannedMeals = migratePlannedMeals(
          dailyPlans[state.todayDateKey] ?? state.plannedMeals,
          state.userRecipes,
        );
        set({
          lastBeverageBySlot: state.lastBeverageBySlot ?? {},
          userProfile: nextProfile,
          tdeeFeedbackHistory: history,
          dailyPlans,
          plannedMeals,
          favoriteIds: migrateRecipeIdList(state.favoriteIds),
          dislikedIds: migrateRecipeIdList(state.dislikedIds),
          mealTracking: migrateMealTracking(
            state.mealTracking,
            dailyPlans,
            plannedMeals,
            state.todayDateKey,
          ),
          targets: nextProfile
            ? targetsWithCalories(nextProfile, state.targets.calories)
            : state.targets,
        });
      },

      setAuthSession: (session) => set({ authSession: session }),

      completeOnboarding: (result) => {
        if (!result.profile || !result.choice) return;
        const s = get();
        s.setUserProfile(result.profile);
        s.setTargets(computeDailyTargets(result.profile));
        s.setStartingDisplay(startingDisplayFor(result));
        s.finishOnboarding();
        const later = queuedTopics(result);
        if (later.length > 0) get().queueTopicQuestions(later);
        if (result.openSettingsAfter) get().requestOpenSettings();
      },

      finishOnboarding: () => {
        set((s) => ({
          onboardingComplete: true,
          nav: "today",
          profileAnchoredAt: s.profileAnchoredAt ?? new Date().toISOString(),
        }));
      },

      setTodayDateKey: (key) =>
        set((s) => ({
          todayDateKey: key,
          todayHouseholdOverride:
            s.todayHouseholdOverride?.dateKey === key ? s.todayHouseholdOverride : null,
        })),
      ensureTodaySynced: () => {
        const actual = appTodayKey();
        // Signed in, the sync trims old foods after it has merged (syncEngine.ts).
        const trimmed = get().authSession?.userId ? null : trimOldFoods(get(), actual);
        if (trimmed) set(trimmed);
        const s = get();
        const nextPlans = { ...s.dailyPlans };
        // Older saves kept the day's plan only in plannedMeals: file it under the day it was for.
        if (s.plannedMeals.length > 0 && (nextPlans[s.todayDateKey]?.length ?? 0) === 0) {
          nextPlans[s.todayDateKey] = s.plannedMeals;
        }
        // D12: a new day with no plan is no longer a copy of the last one; planTodayIfEmpty plans it.
        const todayMeals = nextPlans[actual] ?? (s.plannedMeals.length === 0 ? s.plannedMeals : []);
        const plansUnchanged =
          nextPlans[actual] === s.dailyPlans[actual] &&
          nextPlans[s.todayDateKey] === s.dailyPlans[s.todayDateKey];
        if (
          s.todayDateKey === actual &&
          s.plannedMeals === todayMeals &&
          plansUnchanged
        ) {
          return;
        }
        set({
          todayDateKey: actual,
          dailyPlans: nextPlans,
          plannedMeals: todayMeals,
          todayHouseholdOverride:
            s.todayHouseholdOverride?.dateKey === actual ? s.todayHouseholdOverride : null,
        });
      },
      planTodayIfEmpty: () => {
        const s = get();
        const today = s.todayDateKey;
        if (!s.userProfile || s.onboardingComplete !== true) return false;
        if (s.autoPlannedDateKey === today || s.lockedDays.includes(today)) return false;
        if (mealsForDate(s, today).length > 0) return false;
        // Likes, dislikes and Q4 variety come from the generate options; locked meals are kept.
        const built = buildDayPlanRespectingLocks(s, today);
        if (!built || built.meals.length === 0) return false;
        const meals = applySlotBeverageDefaults(built.meals, s.lastBeverageBySlot);
        // Unlike generateDay, nothing logged today and no grocery checkmarks are cleared.
        set((cur) => ({
          ...setDayMeals(cur, today, meals),
          autoPlannedDateKey: today,
          grocerySelectedDateKeys: mergeGroceryDates(cur.grocerySelectedDateKeys, [today]),
        }));
        return true;
      },
      dismissAutoPlanNote: () => set({ autoPlanNoteSeen: true }),
      setTodayHouseholdOverride: (override) => set({ todayHouseholdOverride: override }),
      setSelectedPlanDateKey: (key) => set({ selectedPlanDateKey: key }),
      dismissUsageNote: (key) =>
        set((s) => ({
          dismissedUsageNotes: { ...s.dismissedUsageNotes, [key]: true },
        })),

      dismissMacroRedistributionNotice: (dateKey) =>
        set((s) => ({
          macroRedistributionNotices: s.macroRedistributionNotices.filter((k) => k !== dateKey),
        })),

      refreshPersonalization: (source = "tracking") => {
        const state = get();
        const insight = computePersonalizationInsight(state, source);
        if (insight) set({ personalizationInsight: insight });
      },

      closeMessage: (key) => set((s) => ({ closedMessages: closeMessageIn(s.closedMessages, key) })),

      generateDay: (dateKey, overrides) => {
        const state = get();
        const targetDateKey = dateKey ?? state.todayDateKey;
        if (state.lockedDays.includes(targetDateKey)) {
          return { ok: false, reason: "locked_day" };
        }
        if (!state.userProfile) {
          return { ok: false, reason: "no_profile" };
        }
        const opts = buildGenerateOptions(state, overrides);
        if (!opts) {
          return { ok: false, reason: "no_profile" };
        }
        const built = buildDayPlanRespectingLocks(state, targetDateKey, overrides);
        if (!built) {
          return { ok: false, reason: "nothing_generated" };
        }
        const anchor = fromDateKey(targetDateKey);
        const weekKeys = weekDateKeys(anchor);
        let nextDailyPlans = {
          ...state.dailyPlans,
          [targetDateKey]: built.meals,
        };
        if (opts.lowComplexity) {
          nextDailyPlans = applyLowComplexityFromDay(
            targetDateKey,
            nextDailyPlans,
            weekKeys,
            state.userProfile,
            opts,
            state.lockedDays,
            state.lockedMeals,
            state.targets.calories,
          );
        }
        nextDailyPlans = {
          ...nextDailyPlans,
          [targetDateKey]: applySlotBeverageDefaults(
            nextDailyPlans[targetDateKey] ?? built.meals,
            state.lastBeverageBySlot,
          ),
        };
        const finalMeals = nextDailyPlans[targetDateKey] ?? built.meals;
        set((s) => ({
          plannedMeals: targetDateKey === s.todayDateKey ? finalMeals : s.plannedMeals,
          dailyPlans: nextDailyPlans,
          macroRedistributionNotices: built.redistributed
            ? [...new Set([...s.macroRedistributionNotices, targetDateKey])]
            : s.macroRedistributionNotices,
          mealTracking: clearDayTracking(s.mealTracking, targetDateKey),
          grocerySelectedDateKeys: mergeGroceryDates(s.grocerySelectedDateKeys, [targetDateKey]),
          groceryCheckedKeys: [],
          pantryCheckedKeys: [],
        }));
        return { ok: true, dateKey: targetDateKey };
      },

      generateWeek: (anchorDate = appDay(), overrides) => {
        const state = get();
        const opts = buildGenerateOptions(state, overrides);
        if (!opts || !state.userProfile) return;
        const library = recipesFor(state);
        const keys = weekDateKeys(anchorDate);
        let nextDailyPlans = { ...state.dailyPlans };
        const noticeKeys: string[] = [];
        for (const key of keys) {
          if (state.lockedDays.includes(key)) continue;
          const built = buildDayPlanRespectingLocks({ ...state, dailyPlans: nextDailyPlans }, key, overrides);
          if (built) {
            nextDailyPlans[key] = built.meals;
            if (built.redistributed) noticeKeys.push(key);
          }
        }
        nextDailyPlans = applyWeeklyMealPrepToPlans(
          keys,
          nextDailyPlans,
          state.userProfile,
          opts,
          state.lockedDays,
          state.targets.calories,
          library,
        );
        nextDailyPlans = applyLowComplexityToPlans(
          keys,
          nextDailyPlans,
          state.userProfile,
          opts,
          state.lockedDays,
          state.lockedMeals,
          state.targets.calories,
          library,
        );
        for (const key of keys) {
          if (nextDailyPlans[key]) {
            nextDailyPlans[key] = applySlotBeverageDefaults(
              nextDailyPlans[key]!,
              state.lastBeverageBySlot,
            );
          }
        }
        set((s) => ({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextDailyPlans[s.todayDateKey] ?? s.plannedMeals,
          macroRedistributionNotices:
            noticeKeys.length > 0
              ? [...new Set([...s.macroRedistributionNotices, ...noticeKeys])]
              : s.macroRedistributionNotices,
          grocerySelectedDateKeys: mergeGroceryDates(s.grocerySelectedDateKeys, keys),
          groceryCheckedKeys: [],
          pantryCheckedKeys: [],
        }));
      },

      generateDays: (startDate, dayCount, overrides) => {
        get().generateForDateKeys(dateKeysForRange(startDate, dayCount), overrides);
      },

      generateForDateKeys: (dateKeys, overrides) => {
        const state = get();
        const opts = buildGenerateOptions(state, overrides);
        if (!opts || !state.userProfile) return;
        const library = recipesFor(state);
        const keys = [...new Set(dateKeys)].sort();
        if (keys.length === 0) return;
        let nextDailyPlans = { ...state.dailyPlans };
        const noticeKeys: string[] = [];
        for (const key of keys) {
          if (state.lockedDays.includes(key)) continue;
          const built = buildDayPlanRespectingLocks({ ...state, dailyPlans: nextDailyPlans }, key, overrides);
          if (built) {
            nextDailyPlans[key] = built.meals;
            if (built.redistributed) noticeKeys.push(key);
          }
        }
        for (const weekKeys of groupDateKeysByWeek(keys)) {
          nextDailyPlans = applyWeeklyMealPrepToPlans(
            weekKeys,
            nextDailyPlans,
            state.userProfile,
            opts,
            state.lockedDays,
            state.targets.calories,
            library,
          );
          nextDailyPlans = applyLowComplexityToPlans(
            weekKeys,
            nextDailyPlans,
            state.userProfile,
            opts,
            state.lockedDays,
            state.lockedMeals,
            state.targets.calories,
            library,
          );
        }
        for (const key of keys) {
          if (nextDailyPlans[key]) {
            nextDailyPlans[key] = applySlotBeverageDefaults(
              nextDailyPlans[key]!,
              state.lastBeverageBySlot,
            );
          }
        }
        set((s) => ({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextDailyPlans[s.todayDateKey] ?? s.plannedMeals,
          macroRedistributionNotices:
            noticeKeys.length > 0
              ? [...new Set([...s.macroRedistributionNotices, ...noticeKeys])]
              : s.macroRedistributionNotices,
          grocerySelectedDateKeys: mergeGroceryDates(s.grocerySelectedDateKeys, keys),
        }));
      },

      clearDayMeals: (dateKey) => {
        const state = get();
        const patch = applyDayMealsClear(state, dateKey);
        if (!patch) return;
        set(patch);
      },

      clearWeekMeals: (anchorDate) => {
        const state = get();
        const keys = weekDateKeys(anchorDate);
        let nextDailyPlans = { ...state.dailyPlans };
        let nextPlannedMeals = state.plannedMeals;
        let nextNotices = state.macroRedistributionNotices;
        let changed = false;

        for (const key of keys) {
          const patch = applyDayMealsClear(
            {
              ...state,
              dailyPlans: nextDailyPlans,
              plannedMeals: nextPlannedMeals,
              macroRedistributionNotices: nextNotices,
            },
            key,
          );
          if (!patch) continue;
          nextDailyPlans = patch.dailyPlans;
          nextPlannedMeals = patch.plannedMeals;
          nextNotices = patch.macroRedistributionNotices;
          changed = true;
        }

        if (!changed) return;
        set({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextPlannedMeals,
          macroRedistributionNotices: nextNotices,
        });
      },

      clearRangeMeals: (dateKeys) => {
        const state = get();
        let nextDailyPlans = { ...state.dailyPlans };
        let nextPlannedMeals = state.plannedMeals;
        let nextNotices = state.macroRedistributionNotices;
        let changed = false;

        for (const key of dateKeys) {
          const patch = applyDayMealsClear(
            {
              ...state,
              dailyPlans: nextDailyPlans,
              plannedMeals: nextPlannedMeals,
              macroRedistributionNotices: nextNotices,
            },
            key,
          );
          if (!patch) continue;
          nextDailyPlans = patch.dailyPlans;
          nextPlannedMeals = patch.plannedMeals;
          nextNotices = patch.macroRedistributionNotices;
          changed = true;
        }

        if (!changed) return;
        set({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextPlannedMeals,
          macroRedistributionNotices: nextNotices,
        });
      },

      generateMonth: (anchorDate = appDay(), overrides) => {
        const state = get();
        const opts = buildGenerateOptions(state, overrides);
        if (!opts || !state.userProfile) return;
        const library = recipesFor(state);
        const year = anchorDate.getFullYear();
        const month = anchorDate.getMonth();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const monthKeys: string[] = [];
        let nextDailyPlans = { ...state.dailyPlans };
        const noticeKeys: string[] = [];
        for (let day = 1; day <= daysInMonth; day++) {
          const key = toDateKey(new Date(year, month, day));
          monthKeys.push(key);
          if (state.lockedDays.includes(key)) continue;
          const built = buildDayPlanRespectingLocks({ ...state, dailyPlans: nextDailyPlans }, key, overrides);
          if (built) {
            nextDailyPlans[key] = built.meals;
            if (built.redistributed) noticeKeys.push(key);
          }
        }
        for (const weekKeys of groupDateKeysByWeek(monthKeys)) {
          nextDailyPlans = applyWeeklyMealPrepToPlans(
            weekKeys,
            nextDailyPlans,
            state.userProfile,
            opts,
            state.lockedDays,
            state.targets.calories,
            library,
          );
          nextDailyPlans = applyLowComplexityToPlans(
            weekKeys,
            nextDailyPlans,
            state.userProfile,
            opts,
            state.lockedDays,
            state.lockedMeals,
            state.targets.calories,
            library,
          );
        }
        for (const key of monthKeys) {
          if (nextDailyPlans[key]) {
            nextDailyPlans[key] = applySlotBeverageDefaults(
              nextDailyPlans[key]!,
              state.lastBeverageBySlot,
            );
          }
        }
        set((s) => ({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextDailyPlans[s.todayDateKey] ?? s.plannedMeals,
          macroRedistributionNotices:
            noticeKeys.length > 0
              ? [...new Set([...s.macroRedistributionNotices, ...noticeKeys])]
              : s.macroRedistributionNotices,
          grocerySelectedDateKeys: mergeGroceryDates(s.grocerySelectedDateKeys, monthKeys),
          groceryCheckedKeys: [],
          pantryCheckedKeys: [],
        }));
      },

      addUserRecipe: (recipe) => {
        set((s) => ({
          userRecipes: [...s.userRecipes.filter((r) => r.id !== recipe.id), recipe],
        }));
      },

      toggleFavorite: (recipeId) => {
        const state = get();
        const recipe = findRecipe(recipeId, state.userRecipes);
        if (!recipe) return;

        const has = state.favoriteIds.includes(recipeId);
        const isAdding = !has;
        const nextFavoriteIds = has
          ? state.favoriteIds.filter((id) => id !== recipeId)
          : [...state.favoriteIds, recipeId];
        const nextDislikedIds = isAdding
          ? state.dislikedIds.filter((id) => id !== recipeId)
          : state.dislikedIds;

        if (!state.userProfile) {
          set({ favoriteIds: nextFavoriteIds, dislikedIds: nextDislikedIds });
          return;
        }

        // Recipe-level only: favorite it (boosts that recipe). Foods and cuisines are asked about
        // when a pattern shows up (likePatternQuestions), never added from a single like.
        const nextProfile: UserProfile = isAdding
          ? { ...state.userProfile, dislikedFoodCustom: removeRecipeToken(state.userProfile.dislikedFoodCustom, recipe.name) }
          : { ...state.userProfile, favoriteFoodCustom: removeRecipeToken(state.userProfile.favoriteFoodCustom, recipe.name) };
        const personalizationInsight = buildRecipePreferenceInsight(
          recipe,
          isAdding ? "favorite" : "unfavorite",
        );

        set({
          favoriteIds: nextFavoriteIds,
          dislikedIds: nextDislikedIds,
          userProfile: nextProfile,
          personalizationInsight,
        });
        // A liked recipe with an avoided food: ask, never remove it automatically.
        if (isAdding) get().refreshQuestions(avoidConflictQuestions(recipe, state.userProfile, new Date()));
      },

      toggleDislike: (recipeId) => {
        const state = get();
        const recipe = findRecipe(recipeId, state.userRecipes);
        if (!recipe) return;

        const has = state.dislikedIds.includes(recipeId);
        const isAdding = !has;
        const nextDislikedIds = has
          ? state.dislikedIds.filter((id) => id !== recipeId)
          : [...state.dislikedIds, recipeId];
        const nextFavoriteIds = isAdding
          ? state.favoriteIds.filter((id) => id !== recipeId)
          : state.favoriteIds;

        if (!state.userProfile) {
          set({ favoriteIds: nextFavoriteIds, dislikedIds: nextDislikedIds });
          return;
        }

        // Recipe-level only: the recipe is avoided and weighted down. Ingredient avoidance comes
        // only from the taste-pattern question. Un-disliking clears an older recipe-name entry.
        const nextProfile: UserProfile = isAdding
          ? state.userProfile
          : { ...state.userProfile, dislikedFoodCustom: removeRecipeToken(state.userProfile.dislikedFoodCustom, recipe.name) };
        const personalizationInsight = buildRecipePreferenceInsight(
          recipe,
          isAdding ? "dislike" : "undislike",
        );

        const before: DislikeUndo["before"] = {
          favoriteIds: state.favoriteIds,
          dislikedIds: state.dislikedIds,
          swapLog: state.swapLog,
          personalizationInsight: state.personalizationInsight,
          macroRedistributionNotices: state.macroRedistributionNotices,
        };
        set({
          favoriteIds: nextFavoriteIds,
          dislikedIds: nextDislikedIds,
          userProfile: nextProfile,
          personalizationInsight,
          dislikeUndo: null,
        });
        if (!isAdding) return;

        // Q3: off today (if not eaten) and every future planned day. The dislike is saved
        // first, so each replacement already avoids it.
        const meals = replaceRecipeInPlan(get, recipeId);
        if (meals.length === 0) return;
        set({
          dislikeUndo: {
            recipeId,
            recipeName: recipe.name,
            days: new Set(meals.map((m) => m.dateKey)).size,
            meals,
            before,
          },
        });
      },

      undoDislike: () => {
        const undo = get().dislikeUndo;
        if (!undo) return;
        // Put each meal back unless it was changed again since the dislike.
        for (const r of undo.meals) {
          const day = mealsForDate(get(), r.dateKey);
          const now = day.find((m) => m.slot === r.slot);
          if (now?.recipe.id !== r.afterRecipeId) continue;
          set((s) => setDayMeals(s, r.dateKey, day.map((m) => (m.slot === r.slot ? r.before : m))));
        }
        set({ ...undo.before, dislikeUndo: null });
      },

      clearDislikeUndo: () => set({ dislikeUndo: null }),

      sweepDislikedFromPlan: () => {
        const s = get();
        if (s.dislikeSweepDone || !s.userProfile || s.onboardingComplete !== true) return 0;
        set({ dislikeSweepDone: true });
        // Nothing about the dislikes changes, so Undo restores the meals and keeps them disliked.
        const before: DislikeUndo["before"] = {
          favoriteIds: s.favoriteIds,
          dislikedIds: s.dislikedIds,
          swapLog: s.swapLog,
          personalizationInsight: s.personalizationInsight,
          macroRedistributionNotices: s.macroRedistributionNotices,
        };
        const meals: ReplacedMeal[] = [];
        const names: string[] = [];
        for (const id of s.dislikedIds) {
          const replaced = replaceRecipeInPlan(get, id);
          if (replaced.length === 0) continue;
          meals.push(...replaced);
          names.push(replaced[0].before.recipe.name);
        }
        if (meals.length === 0) return 0;
        set({
          dislikeUndo: {
            recipeId: s.dislikedIds.length === 1 ? s.dislikedIds[0] : "",
            recipeName: joinNames(names),
            recipeCount: names.length,
            days: new Set(meals.map((m) => m.dateKey)).size,
            meals,
            before,
          },
        });
        return meals.length;
      },

      replaceRecipeUpcoming: (recipeId) =>
        new Set(replaceRecipeInPlan(get, recipeId).map((m) => m.dateKey)).size,

      queueTopicQuestions: (topics) => {
        const s = get();
        if (topics.length === 0 || s.userProfile?.basicMode) return;
        const now = new Date();
        let queue = s.questionQueue;
        for (const q of topicQuestions(topics, now)) queue = enqueue(queue, s.questionLog, q, now);
        // Count setup as the last time questions were asked, so the first card waits the usual spacing.
        set({ questionQueue: queue, lastQuestionAskedAt: now.toISOString() });
      },

      applyTopicAnswer: (topic, draft) => {
        const state = get();
        const profile = state.userProfile;
        if (!profile) return;
        const next = applyTopic(profile, topic, draft);
        set({
          userProfile: next,
          // T1: recalculated only when a target input changed; an applied target is kept otherwise.
          ...(topic === "targets" ? { targets: targetsAfterProfileChange(profile, next, state.targets) } : {}),
        });
      },

      removePreference: (kind, value) => {
        const profile = get().userProfile;
        if (!profile) return;
        set({ userProfile: profileWithoutPreference(profile, kind, value) });
      },

      setMealVariation: (dateKey, slot, variationId) => {
        const state = get();
        const meal = mealsForDate(state, dateKey).find((m) => m.slot === slot);
        if (!meal) return;
        const validId = resolveVariationId(meal.recipe, variationId);
        const updateMeals = (meals: PlannedMeal[]) =>
          meals.map((m) =>
            m.slot === slot ? { ...m, selectedVariationId: validId } : m,
          );
        const nextDaily = { ...state.dailyPlans };
        if (nextDaily[dateKey]) {
          nextDaily[dateKey] = updateMeals(nextDaily[dateKey]!);
        }
        set((s) => ({
          dailyPlans: nextDaily,
          plannedMeals:
            dateKey === s.todayDateKey ? updateMeals(s.plannedMeals) : s.plannedMeals,
        }));
      },

      setMealCarbVariation: (dateKey, slot, carbVariationId) => {
        const state = get();
        const meal = mealsForDate(state, dateKey).find((m) => m.slot === slot);
        if (!meal) return;
        const updateMeals = (meals: PlannedMeal[]) =>
          meals.map((m) =>
            m.slot === slot ? { ...m, selectedCarbVariationId: carbVariationId } : m,
          );
        const nextDaily = { ...state.dailyPlans };
        if (nextDaily[dateKey]) {
          nextDaily[dateKey] = updateMeals(nextDaily[dateKey]!);
        }
        set((s) => ({
          dailyPlans: nextDaily,
          plannedMeals:
            dateKey === s.todayDateKey ? updateMeals(s.plannedMeals) : s.plannedMeals,
        }));
      },

      setMealFatVariation: (dateKey, slot, fatVariationId) => {
        const state = get();
        const meal = mealsForDate(state, dateKey).find((m) => m.slot === slot);
        if (!meal) return;
        const updateMeals = (meals: PlannedMeal[]) =>
          meals.map((m) =>
            m.slot === slot ? { ...m, selectedFatVariationId: fatVariationId } : m,
          );
        const nextDaily = { ...state.dailyPlans };
        if (nextDaily[dateKey]) {
          nextDaily[dateKey] = updateMeals(nextDaily[dateKey]!);
        }
        set((s) => ({
          dailyPlans: nextDaily,
          plannedMeals:
            dateKey === s.todayDateKey ? updateMeals(s.plannedMeals) : s.plannedMeals,
        }));
      },

      setMealBeverage: (dateKey, slot, beverageId) => {
        const state = get();
        const meal = mealsForDate(state, dateKey).find((m) => m.slot === slot);
        if (!meal) return;
        const updateMeals = (meals: PlannedMeal[]) =>
          meals.map((m) => (m.slot === slot ? { ...m, beverageId } : m));
        const nextDaily = { ...state.dailyPlans };
        if (nextDaily[dateKey]) {
          nextDaily[dateKey] = updateMeals(nextDaily[dateKey]!);
        }
        set((s) => ({
          dailyPlans: nextDaily,
          plannedMeals:
            dateKey === s.todayDateKey ? updateMeals(s.plannedMeals) : s.plannedMeals,
          lastBeverageBySlot: {
            ...s.lastBeverageBySlot,
            [canonicalBeverageSlot(slot)]: beverageId,
          },
        }));
      },

      recordUsage: (kind, n) => {
        const now = new Date();
        const cutoff = now.getTime() - 14 * 24 * 60 * 60 * 1000;
        set((s) => ({
          usageEvents: [
            ...s.usageEvents.filter((e) => new Date(e.at).getTime() >= cutoff),
            { kind, at: now.toISOString(), ...(n != null ? { n } : {}) },
          ],
        }));
      },

      refreshQuestions: (extra = []) => {
        const s = get();
        if (!s.userProfile) return;
        const now = new Date();
        // An expired pause is cleared; nothing is queued in Basic mode or while paused.
        if (s.userProfile.questionsPausedUntil && !isPaused(s.userProfile.questionsPausedUntil, now)) {
          set({ userProfile: { ...s.userProfile, questionsPausedUntil: null } });
          return get().refreshQuestions(extra);
        }
        if (!questionsAllowed(s.userProfile, now)) return;
        const prefs = resolveDisplayPrefs(s.displayPrefs);
        const library = recipesFor(s);
        const byId = new Map(library.map((r) => [r.id, r] as const));
        const passes: { recipe: Recipe; at: string }[] = [];
        for (const [dateKey, day] of Object.entries(s.mealTracking)) {
          const meals = mealsForDate(s, dateKey);
          for (const [slot, entry] of Object.entries(day ?? {})) {
            if (entry?.status !== "skipped") continue;
            const meal = meals.find((m) => m.slot === slot);
            if (meal) passes.push({ recipe: meal.recipe, at: entry.loggedAt });
          }
        }
        for (const swap of s.swapLog) {
          const recipe = byId.get(swap.recipeId);
          if (recipe) passes.push({ recipe, at: swap.at });
        }
        const logSignals = analyzePersonalizationSignals({
          mealTracking: s.mealTracking,
          dailyPlans: s.dailyPlans,
          plannedMeals: s.plannedMeals,
          todayDateKey: s.todayDateKey,
        });
        const liked = s.favoriteIds.map((id) => byId.get(id)).filter((r): r is Recipe => r != null);
        const candidates = [
          ...extra,
          ...logPlanQuestions(s.userProfile, logSignals, now),
          ...likePatternQuestions(liked, s.userProfile, now),
          ...usageQuestions(s.usageEvents, prefs, s.profileAnchoredAt, now),
          ...tasteQuestions(passes, s.userProfile.dislikedFoodCustom ?? "", now),
        ];
        // Next best step: after 7 logged days, at most one a week.
        let lastNextStepAt = s.lastNextStepAt;
        if (nextStepDue(s.lastNextStepAt, now) && !s.questionQueue.some((q) => q.source === "next-step")) {
          const days: DayLog[] = Object.keys(s.mealTracking).map((dateKey) => ({
            dateKey,
            meals: mealsForDate(s, dateKey),
            tracking: s.mealTracking[dateKey],
            snacks: s.snackLogs[dateKey] ?? [],
          }));
          const step = pickNextStep({
            days,
            todayKey: s.todayDateKey,
            targets: s.targets,
            profile: s.userProfile,
            boughtLunch: (dateKey) => isBoughtMeal(s.userProfile, s.slotSourceOverrides, dateKey, "lunch"),
            declinedEasier: (slot) => s.questionLog[easierMealQuestionId(slot)]?.answer === "no",
          });
          if (step) {
            const q = nextStepQuestion(step, s.userProfile, now);
            if (enqueue(s.questionQueue, s.questionLog, q, now) !== s.questionQueue) {
              candidates.push(q);
              lastNextStepAt = now.toISOString();
            }
          }
        }
        // T6 (targets missed most days) and D2 (a meal eaten bigger or smaller than planned).
        const logDays: DayLog[] = Object.keys(s.mealTracking).map((dateKey) => ({
          dateKey,
          meals: mealsForDate(s, dateKey),
          tracking: s.mealTracking[dateKey],
          snacks: s.snackLogs[dateKey] ?? [],
        }));
        const followUp = targetFollowUp({ days: logDays, todayKey: s.todayDateKey, targets: s.targets, profile: s.userProfile, now });
        const queuedCheckIn = [...s.questionQueue, ...candidates].some(
          (q) => q.source === "next-step" && q.change.kind === "openCheckIn",
        );
        // Q6 may already be suggesting a check-in for the same thing.
        if (followUp && !(followUp.change.kind === "openCheckIn" && queuedCheckIn)) candidates.push(followUp);
        const split = splitFollowUp({
          days: logDays,
          todayKey: s.todayDateKey,
          profile: s.userProfile,
          slots: slotsForMealsPerDay(s.userProfile),
          now,
          dailyKcal: s.targets.calories,
        });
        if (split) candidates.push(split);
        let queue = s.questionQueue;
        for (const q of candidates) queue = enqueue(queue, s.questionLog, q, now);
        if (queue !== s.questionQueue || lastNextStepAt !== s.lastNextStepAt) {
          set({ questionQueue: queue, lastNextStepAt });
        }
      },

      markQuestionsAsked: () => set({ lastQuestionAskedAt: new Date().toISOString() }),

      answerQuestion: (id, answer) => {
        const s = get();
        const question = s.questionQueue.find((q) => q.id === id);
        const now = new Date();
        const next = recordAnswer(s.questionQueue, s.questionLog, id, answer, now);
        set({
          questionQueue: next.queue,
          questionLog: next.log,
          lastQuestionAskedAt: now.toISOString(),
          questionSkipStreak: nextSkipStreak(s.questionSkipStreak, answer),
        });
        if (answer !== "yes" || !question || !s.userProfile) return null;
        // "Open a check-in" changes nothing; the screen opens the check-in.
        if (question.change.kind === "openCheckIn" || question.change.kind === "askTopic") return null;
        return get().applyQuestionChange(question.change, question.why, question.source);
      },

      applyQuestionChange: (change, why, source) => {
        const s = get();
        if (!s.userProfile) return null;
        if (change.kind === "openCheckIn" || change.kind === "askTopic") return null;
        const result = applyChange(
          {
            displayPrefs: resolveDisplayPrefs(s.displayPrefs),
            dislikedFoodCustom: s.userProfile.dislikedFoodCustom ?? "",
            ingredientVariety: s.userProfile.ingredientVariety,
            weeklyMealPrepRepeatCount: s.userProfile.weeklyMealPrepRepeatCount,
            maxLeftoverStreakDays: s.userProfile.maxLeftoverStreakDays,
            preferredCuisines: s.userProfile.preferredCuisines ?? [],
            favoriteFoodCustom: s.userProfile.favoriteFoodCustom ?? "",
            dislikedFoodChips: s.userProfile.dislikedFoodChips ?? [],
            profile: s.userProfile,
            planSettings: {
              prioritizeMinProtein: s.userProfile.prioritizeMinProtein,
              weeklyMealPrepEnabled: s.userProfile.weeklyMealPrepEnabled,
              weeklyMealPrepSlot: s.userProfile.weeklyMealPrepSlot,
              weeklyMealPrepRepeatCount: s.userProfile.weeklyMealPrepRepeatCount,
              prioritizeMinimalPrep: s.userProfile.prioritizeMinimalPrep,
            },
          },
          change,
        );
        return commitCheckpoint(set, get, result.what, why, result.before, result.after, {
          source,
          conclusion: CONCLUSION_KINDS.has(change.kind) || undefined,
        });
      },

      setFitAnswers: (answers) => {
        const p = get().userProfile;
        if (!p) return null;
        const next = withPlanningDefaults(applyFitAnswers(p, answers));
        set({ userProfile: next });
        return next;
      },

      setBasicMode: (on) => {
        const p = get().userProfile;
        if (!p) return;
        set({ userProfile: { ...p, basicMode: on } });
      },

      pauseQuestions: (choice) => {
        const p = get().userProfile;
        if (!p) return;
        set({ userProfile: { ...p, questionsPausedUntil: pauseUntil(choice, new Date()) } });
      },

      resumeQuestions: () => {
        const p = get().userProfile;
        if (!p) return;
        set({ userProfile: { ...p, questionsPausedUntil: null } });
      },

      questionsAllowedNow: () => {
        const p = get().userProfile;
        return Boolean(p) && questionsAllowed(p!, new Date());
      },

      setSlotSourceOverride: (dateKey, slot, source) => {
        set((s) => ({ slotSourceOverrides: withSlotSourceOverride(s.slotSourceOverrides, dateKey, slot, source, s.todayDateKey) }));
      },

      setPlanSetting: (key, value, what) => {
        const p = get().userProfile;
        if (!p) return null;
        const was = (p as unknown as Record<string, unknown>)[key];
        if ((was ?? false) === (value ?? false)) return null;
        return commitCheckpoint(
          set,
          get,
          what,
          "Changed in Settings",
          { planSettings: { [key]: was ?? false } as PlanSettings },
          { planSettings: { [key]: value } as PlanSettings },
        );
      },

      setProfileFields: (fields, what) => {
        const p = get().userProfile;
        if (!p) return null;
        const before: Record<string, unknown> = {};
        for (const key of Object.keys(fields)) before[key] = (p as unknown as Record<string, unknown>)[key] ?? null;
        return commitCheckpoint(set, get, what, "Changed in Settings", { profile: before as NextStepProfileFields }, {
          profile: { ...fields },
        });
      },

      setDisplayPref: (element, on) => {
        const before = resolveDisplayPrefs(get().displayPrefs);
        if (before[element] === on) return;
        const label = DISPLAY_ELEMENTS.find((e) => e.id === element)?.label ?? element;
        commitCheckpoint(
          set,
          get,
          `${on ? "Turned on" : "Turned off"}: ${label}`,
          "Changed in Settings",
          { displayPrefs: before },
          { displayPrefs: { ...before, [element]: on } },
        );
      },

      applySimplestView: () => {
        const before = resolveDisplayPrefs(get().displayPrefs);
        return commitCheckpoint(set, get, "Simplest view", "Chosen in Settings", { displayPrefs: before }, {
          displayPrefs: simplestView(),
        });
      },

      restoreCheckpoint: (id) => {
        const s = get();
        const cp = s.checkpoints.find((c) => c.id === id);
        if (!cp || !s.userProfile) return null;
        const current: CheckpointState = {};
        if (cp.before.displayPrefs) current.displayPrefs = resolveDisplayPrefs(s.displayPrefs);
        if (cp.before.dislikedFoodCustom != null) current.dislikedFoodCustom = s.userProfile.dislikedFoodCustom ?? "";
        if (cp.before.ingredientVariety != null) current.ingredientVariety = s.userProfile.ingredientVariety;
        if (cp.before.weeklyMealPrepRepeatCount != null) {
          current.weeklyMealPrepRepeatCount = s.userProfile.weeklyMealPrepRepeatCount ?? 3;
        }
        if (cp.before.maxLeftoverStreakDays != null) {
          current.maxLeftoverStreakDays = s.userProfile.maxLeftoverStreakDays ?? 2;
        }
        if (cp.before.preferredCuisines) current.preferredCuisines = s.userProfile.preferredCuisines ?? [];
        if (cp.before.favoriteFoodCustom != null) current.favoriteFoodCustom = s.userProfile.favoriteFoodCustom ?? "";
        if (cp.before.dislikedFoodChips) current.dislikedFoodChips = s.userProfile.dislikedFoodChips ?? [];
        if (cp.before.profile) {
          const now: Record<string, unknown> = {};
          for (const key of Object.keys(cp.before.profile)) {
            now[key] = (s.userProfile as unknown as Record<string, unknown>)[key] ?? null;
          }
          current.profile = now as typeof cp.before.profile;
        }
        if (cp.before.planSettings) {
          const now: Record<string, unknown> = {};
          for (const key of Object.keys(cp.before.planSettings)) {
            now[key] = (s.userProfile as unknown as Record<string, unknown>)[key];
          }
          current.planSettings = now as typeof cp.before.planSettings;
        }
        return commitCheckpoint(set, get, `Restored: ${cp.what}`, "Restored from Display history", current, cp.before);
      },

      setStartingDisplay: (kind) => set({ displayPrefs: startingDisplayPrefs(kind) }),

      devShowNextQuestion: () => {
        get().refreshQuestions();
        const id = get().questionQueue[0]?.id ?? null;
        set({ devForcedQuestionId: id });
        return id;
      },

      devResetQuestionTimers: () => set({ lastQuestionAskedAt: null, questionLog: {} }),

      clearDevForcedQuestion: () => set({ devForcedQuestionId: null }),

      saveMyFood: (food) => {
        set((s) => ({ myFoods: [food, ...s.myFoods.filter((f) => f.id !== food.id)].slice(0, 200) }));
      },

      acknowledgeScanNotice: () => set({ scanNoticeSeen: true }),

      setScanCorrections: (on) => set({ scanCorrections: on }),

      addPendingBarcode: (code) =>
        set((s) => ({ pendingBarcodes: s.pendingBarcodes.includes(code) ? s.pendingBarcodes : [...s.pendingBarcodes, code].slice(-20) })),

      setPendingBarcodes: (codes) => set({ pendingBarcodes: codes }),

      addSnackLog: (dateKey, entry) => {
        set((s) => ({
          snackLogs: { ...s.snackLogs, [dateKey]: [...(s.snackLogs[dateKey] ?? []), entry] },
        }));
      },

      removeSnackLog: (dateKey, loggedAt) => {
        set((s) => {
          const next = (s.snackLogs[dateKey] ?? []).filter((e) => e.loggedAt !== loggedAt);
          const snackLogs = { ...s.snackLogs };
          if (next.length > 0) snackLogs[dateKey] = next;
          else delete snackLogs[dateKey];
          return { snackLogs };
        });
      },

      logMealLines: (dateKey, slot, lines) => {
        const before = slot ? linesOfMeal(get().snackLogs[dateKey], slot) : [];
        for (const e of before) get().removeSnackLog(dateKey, e.loggedAt);
        for (const e of lines) get().addSnackLog(dateKey, e);
        return () => {
          for (const e of lines) get().removeSnackLog(dateKey, e.loggedAt);
          const have = new Set((get().snackLogs[dateKey] ?? []).map((e) => e.loggedAt));
          for (const e of before) if (!have.has(e.loggedAt)) get().addSnackLog(dateKey, e);
        };
      },

      editEatenMeal: (dateKey, slot, change, lines) => {
        const state = get();
        const tracking = state.mealTracking[dateKey];
        const old = tracking?.[slot];
        if (dateKey !== state.todayDateKey || !old) return null;
        const meals = mealsForDate(state, dateKey);
        const entry = { ...change(), loggedAt: old.loggedAt };
        const meal = meals.find((m) => m.slot === slot);
        if (meal && isEatenInstead(meal.recipe) && entry.source !== "recipe") get().ateSomethingElse(dateKey, slot, entry);
        else get().setMealTracking(dateKey, slot, entry);
        const undoLines = lines && get().logMealLines(dateKey, slot, lines);
        return () => {
          const day = get().mealTracking[dateKey] ?? {};
          // Only this meal goes back: another one may have been logged since.
          const now = mealsForDate(get(), dateKey);
          get().restoreDay(dateKey, now.map((m) => (m.slot === slot && meal ? meal : m)), { ...day, [slot]: old });
          undoLines?.();
        };
      },

      editExtraMeal: (dateKey, loggedAt, entry, lines = []) => {
        const old = get().snackLogs[dateKey]?.find((e) => e.loggedAt === loggedAt);
        if (dateKey !== get().todayDateKey || !old) return null;
        const put = (next: MealTrackingEntry) =>
          set((s) => ({ snackLogs: { ...s.snackLogs, [dateKey]: (s.snackLogs[dateKey] ?? []).map((e) => (e.loggedAt === loggedAt ? next : e)) } }));
        put({ ...entry, loggedAt });
        const undoLines = get().logMealLines(dateKey, undefined, lines);
        return () => {
          put(old);
          undoLines();
        };
      },

      saveSnack: (snack) => {
        const saved: SavedSnack = { ...snack, id: crypto.randomUUID() };
        set((s) => ({ savedSnacks: [...s.savedSnacks.filter((x) => isSavedMeal(x) || x.name !== saved.name), saved] }));
        return saved;
      },

      saveTrackingMeal: (input) => {
        const old = get().savedSnacks.find((x) => isSavedMeal(x) && sameName(x.name, input.name));
        const saved = savedMealFrom(input, old?.id ?? crypto.randomUUID(), new Date().toISOString());
        set((s) => ({ savedSnacks: [...s.savedSnacks.filter((x) => x.id !== saved.id), saved] }));
        return saved;
      },

      editTrackingMeal: (id, change) => {
        set((s) => ({
          savedSnacks: s.savedSnacks.map((x) =>
            x.id === id && isSavedMeal(x) ? savedMealFrom({ ...change, slot: x.meal.slot }, id, x.meal.savedAt) : x,
          ),
        }));
      },

      planTrackingMeal: (id) => {
        const state = get();
        const saved = state.savedSnacks.find((x) => x.id === id);
        if (!saved || !isSavedMeal(saved)) return null;
        const recipe = savedMealRecipe(saved, 10_000 + state.userRecipes.length + 1);
        set({ userRecipes: [...state.userRecipes, recipe], savedSnacks: state.savedSnacks.filter((x) => x.id !== id) });
        return recipe;
      },

      deleteSavedSnack: (id) => {
        set((s) => ({ savedSnacks: s.savedSnacks.filter((x) => x.id !== id) }));
      },

      regenerateToday: () => {
        const state = get();
        const dateKey = state.todayDateKey;
        if (state.lockedDays.includes(dateKey) || !state.userProfile) return { ok: false };
        const before = mealsForDate(state, dateKey);
        const tracking = state.mealTracking[dateKey] ?? {};
        const keepSlots = new Set(
          before
            .filter((m) => {
              const entry = tracking[m.slot];
              return isKept(m) || (entry != null && entry.status !== "skipped");
            })
            .map((m) => m.slot),
        );
        // Today only: no low-complexity changes to other days.
        const built = buildDayPlanRespectingLocks(state, dateKey, { lowComplexity: false }, keepSlots);
        if (!built) return { ok: false };
        const lockedOrKept = new Set(
          built.meals
            .filter((m) => keepSlots.has(m.slot) || isMealLocked(state.lockedMeals, dateKey, m.slot))
            .map((m) => m.slot),
        );
        const keptTracking: DayMealTracking = Object.fromEntries(
          Object.entries(tracking).filter(([slot]) => lockedOrKept.has(slot as MealSlotId)),
        );
        set((s) => {
          const mealTracking = { ...s.mealTracking };
          if (Object.keys(keptTracking).length > 0) mealTracking[dateKey] = keptTracking;
          else delete mealTracking[dateKey];
          return {
            ...setDayMeals(s, dateKey, built.meals),
            mealTracking,
            grocerySelectedDateKeys: mergeGroceryDates(s.grocerySelectedDateKeys, [dateKey]),
          };
        });
        return {
          ok: true,
          previous: { dateKey, meals: before, tracking: state.mealTracking[dateKey] ?? null },
        };
      },

      restoreDay: (dateKey, meals, tracking) => {
        set((s) => {
          const mealTracking = { ...s.mealTracking };
          if (tracking && Object.keys(tracking).length > 0) mealTracking[dateKey] = tracking;
          else delete mealTracking[dateKey];
          return { ...setDayMeals(s, dateKey, meals), mealTracking };
        });
      },

      ateSomethingElse: (dateKey, slot, entry) => {
        const state = get();
        if (dateKey !== state.todayDateKey) return null;
        const base = mealsForDate(state, dateKey);
        const planned = base.find((m) => m.slot === slot);
        if (!planned) return null;
        const previous = {
          meals: base,
          tracking: state.mealTracking[dateKey] ? { ...state.mealTracking[dateKey] } : null,
        };
        // Logged at what was eaten, not as the planned recipe (D1).
        const { recipeId: _r, variationId: _v, ...rest } = entry;
        const logged: MealTrackingEntry = { ...rest, slot, date: dateKey, source: entry.source === "recipe" ? "manual" : entry.source };
        const eaten: PlannedMeal = { slot, recipe: recipeFromEaten(logged, slot), scale: 1, beverageId: planned.beverageId };
        // N1: what was planned stays next to it. Describing again keeps the first plan, not the last thing eaten.
        const original = isEatenInstead(planned.recipe) ? planned.original : planned;
        if (original) eaten.original = original;
        set((s) => setDayMeals(s, dateKey, base.map((m) => (m.slot === slot ? eaten : m))));
        get().setMealTracking(dateKey, slot, logged);
        return previous;
      },

      keepMeal: (dateKey, slot) => {
        patchMealInDay(set, get, dateKey, slot, { kept: true });
      },

      setMealDaySize: (dateKey, slot, size) => {
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        if (!meal) return undefined;
        const previous = meal.daySize ?? null;
        patchMealInDay(set, get, dateKey, slot, { daySize: size ?? undefined });
        return previous;
      },

      setRebalance: (dateKey, target, on) => {
        set((s) => {
          if (target.kind === "snack") {
            const list = s.snackLogs[dateKey];
            if (!list) return {};
            return {
              snackLogs: {
                ...s.snackLogs,
                [dateKey]: list.map((e) => (e.loggedAt === target.loggedAt ? withRebalance(e, on) : e)),
              },
            };
          }
          const entry = s.mealTracking[dateKey]?.[target.slot];
          if (!entry) return {};
          return {
            mealTracking: {
              ...s.mealTracking,
              [dateKey]: { ...s.mealTracking[dateKey], [target.slot]: withRebalance(entry, on) },
            },
          };
        });
      },

      setDeclineFreedShare: (decline) => {
        const profile = get().userProfile;
        if (!profile) return;
        set({ userProfile: { ...profile, declineFreedShare: decline ? true : undefined } });
      },

      setMealCeiling: (choice) => {
        const state = get();
        const profile = state.userProfile;
        if (!profile) return null;
        const previous: MealCeilingUndo["previous"] = {
          mealCeiling: profile.mealCeiling ?? null,
          snacksPerDay: profile.snacksPerDay,
          mealsPerDay: profile.mealsPerDay,
        };
        if (choice === null) {
          set({ userProfile: { ...profile, mealCeiling: null } });
          return { previous, addedSnack: null, addedDays: [] };
        }
        const kcal = state.targets.calories;
        const slots = slotsForMealsPerDay(profile);
        const prefs = splitPrefs(profile, slots);
        const over = mealAboveCeiling(slots, prefs, kcal);
        if (!over) return null;
        let next: UserProfile = profile;
        let nextSlots = slots;
        let addedSnack: MealSlotId | null = null;
        if (choice === "spread") {
          // Room left in the snacks (up to 400 kcal each); not enough: add one snack.
          const shares = slotShares(slots, {
            sizes: prefs.sizes,
            dailyKcal: kcal,
            declineFreed: prefs.declineFreed,
            pattern: prefs.pattern,
          });
          const room = slots
            .filter((x) => !(MAIN_MEALS as MealSlotId[]).includes(x))
            .reduce((a, x) => a + Math.max(0, SNACK_FILL_KCAL - (shares[x] ?? 0) * kcal), 0);
          const excess = (over.share - MEAL_CEILING_SHARE) * kcal;
          const snacks = profile.snacksPerDay ?? 0;
          if (room + 1 < excess && snacks < 3) {
            const eaten = profile.eatenMeals ?? ["breakfast", "lunch", "dinner"];
            next = {
              ...profile,
              snacksPerDay: snacks + 1,
              mealsPerDay: mealsPerDayFromSelections(eaten, snacks + 1),
            };
            nextSlots = slotsForMealsPerDay(next);
            addedSnack = nextSlots.find((x) => !slots.includes(x)) ?? null;
          }
        }
        const share = mealAboveCeiling(nextSlots, prefs, kcal)?.share ?? over.share;
        next = {
          ...next,
          mealCeiling: { setup: mealSetupKey(nextSlots, prefs.sizes, prefs.pattern), slot: over.slot, share, choice },
        };
        set({ userProfile: next });
        const addedDays: string[] = [];
        if (addedSnack) {
          // Put the new snack into today's and upcoming plans right away.
          const s = get();
          for (const key of Object.keys(s.dailyPlans).sort()) {
            if (key < s.todayDateKey || s.lockedDays.includes(key)) continue;
            const meals = s.dailyPlans[key] ?? [];
            if (meals.length === 0 || meals.some((m) => m.slot === addedSnack)) continue;
            get().regenerateSlot(addedSnack, key);
            if (mealsForDate(get(), key).some((m) => m.slot === addedSnack)) addedDays.push(key);
          }
        }
        return { previous, addedSnack, addedDays };
      },

      undoMealCeiling: (undo) => {
        const profile = get().userProfile;
        if (!profile) return;
        set({
          userProfile: {
            ...profile,
            mealCeiling: undo.previous.mealCeiling,
            snacksPerDay: undo.previous.snacksPerDay,
            mealsPerDay: undo.previous.mealsPerDay,
          },
        });
        if (undo.addedSnack) {
          for (const key of undo.addedDays) get().removeMealSlot(key, undo.addedSnack);
        }
      },

      setWeighedBatch: (dateKey, slot, grams) => {
        const value = grams != null && Number.isFinite(grams) && grams > 0 ? Math.round(grams) : undefined;
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        const batchId = meal?.mealPrep?.batchId;
        if (!batchId) {
          patchMealInDay(set, get, dateKey, slot, { weighedBatchGrams: value });
        } else {
          // Meal prep and leftovers: every day cooked from this batch shares the weight.
          const update = (meals: PlannedMeal[]) =>
            meals.map((m) => (m.mealPrep?.batchId === batchId ? { ...m, weighedBatchGrams: value } : m));
          set((s) => ({
            dailyPlans: Object.fromEntries(
              Object.entries(s.dailyPlans).map(([key, meals]) => [
                key,
                meals.some((m) => m.mealPrep?.batchId === batchId) ? update(meals) : meals,
              ]),
            ),
            plannedMeals: update(s.plannedMeals),
          }));
        }
      },

      placeBatchLeftovers: (dateKey, slot) => {
        const s = get();
        const cook = mealsForDate(s, dateKey).find((m) => m.slot === slot);
        if (!cook?.mealPrep || isLeftoverMeal(cook)) return null;
        const before = s.dailyPlans;
        const plans = { ...s.dailyPlans, [dateKey]: mealsForDate(s, dateKey) };
        const result = placeLeftovers(leftoverView(s, plans), dateKey, slot);
        if (result.placed.length > 0) {
          set({ dailyPlans: result.dailyPlans, plannedMeals: result.dailyPlans[s.todayDateKey] ?? s.plannedMeals });
        }
        return { placed: result.placed, extra: result.extra, before };
      },

      leftoverMoveTargets: (dateKey, slot) => {
        const s = get();
        return leftoverMoveTargets(leftoverView(s, { ...s.dailyPlans, [s.todayDateKey]: mealsForDate(s, s.todayDateKey) }), dateKey, slot);
      },

      moveLeftover: (fromDateKey, slot, toDateKey) => {
        const s = get();
        const before = s.dailyPlans;
        const plans = moveLeftover(
          leftoverView(s, { ...s.dailyPlans, [s.todayDateKey]: mealsForDate(s, s.todayDateKey) }),
          fromDateKey,
          slot,
          toDateKey,
        );
        if (!plans) return null;
        set({ dailyPlans: plans, plannedMeals: plans[s.todayDateKey] ?? s.plannedMeals });
        return before;
      },

      restoreSkippedBatch: (dateKey, slot) => {
        const s = get();
        const before = s.dailyPlans;
        const plans = { ...s.dailyPlans, [dateKey]: mealsForDate(s, dateKey) };
        const result = restoreSkippedBatch(plans, s.mealTracking, dateKey, slot);
        if (result.restored.length === 0) return null;
        set({ dailyPlans: result.dailyPlans, plannedMeals: result.dailyPlans[s.todayDateKey] ?? s.plannedMeals });
        return { restored: result.restored, before };
      },

      acceptLeftoverOffer: (dateKey, slot, portionsCooked) => {
        const s = get();
        const meal = mealsForDate(s, dateKey).find((m) => m.slot === slot);
        if (!meal || meal.mealPrep) return null;
        const before = s.dailyPlans;
        const batch = {
          batchId: crypto.randomUUID(),
          portionsCooked,
          portionIndex: 1,
          source: "manual" as const,
          cookDateKey: dateKey,
        };
        const plans = {
          ...s.dailyPlans,
          [dateKey]: mealsForDate(s, dateKey).map((m) => (m.slot === slot ? { ...m, mealPrep: batch } : m)),
        };
        const result = placeLeftovers(leftoverView(s, plans), dateKey, slot);
        const next = result.placed.length > 0 ? result.dailyPlans : plans;
        set({ dailyPlans: next, plannedMeals: next[s.todayDateKey] ?? s.plannedMeals });
        return { placed: result.placed, extra: result.extra, before };
      },

      declineLeftoverOffer: (dateKey, slot) =>
        set((s) => ({
          // Only today's answers matter; older ones are dropped.
          leftoverOfferDeclined: [
            ...s.leftoverOfferDeclined.filter((k) => k.startsWith(`${s.todayDateKey}:`)),
            `${dateKey}:${slot}`,
          ],
        })),

      restoreDailyPlans: (plans) =>
        set((s) => ({ dailyPlans: plans, plannedMeals: plans[s.todayDateKey] ?? s.plannedMeals })),

      setPantryAmount: (name, amount) =>
        set((s) => {
          const key = pantryKey(name);
          const next = { ...s.pantryAmounts };
          if (amount && amount.quantity > 0) next[key] = amount;
          else delete next[key];
          return { pantryAmounts: next };
        }),

      addMealSides: (dateKey, slot, sides) => {
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        if (!meal || sides.length === 0) return;
        patchMealInDay(set, get, dateKey, slot, { sides: [...(meal.sides ?? []), ...sides] });
      },

      removeMealSide: (dateKey, slot, index) => {
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        if (!meal?.sides) return;
        const next = meal.sides.filter((_, i) => i !== index);
        patchMealInDay(set, get, dateKey, slot, { sides: next.length > 0 ? next : undefined });
      },

      addMealAddition: (dateKey, slot, item) => {
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        if (!meal) return;
        patchMealInDay(set, get, dateKey, slot, { additions: [...(meal.additions ?? []), item] });
      },

      removeMealAddition: (dateKey, slot, index) => {
        const meal = mealsForDate(get(), dateKey).find((m) => m.slot === slot);
        if (!meal?.additions) return;
        const next = meal.additions.filter((_, i) => i !== index);
        patchMealInDay(set, get, dateKey, slot, { additions: next.length > 0 ? next : undefined });
      },

      swapMealSlots: (dateKey, slotA, slotB) => {
        if (slotA === slotB) return;
        const state = get();
        if (state.lockedDays.includes(dateKey)) return;
        if (
          isMealLocked(state.lockedMeals, dateKey, slotA) ||
          isMealLocked(state.lockedMeals, dateKey, slotB)
        ) {
          return;
        }
        const meals = mealsForDate(state, dateKey);
        const mealA = meals.find((m) => m.slot === slotA);
        const mealB = meals.find((m) => m.slot === slotB);
        if (!mealA || !mealB) return;
        const updated = meals.map((m) => {
          if (m.slot === slotA) return { ...mealB, slot: slotA };
          if (m.slot === slotB) return { ...mealA, slot: slotB };
          return m;
        });
        set(setDayMeals(state, dateKey, updated));
      },

      moveMealToSlot: (fromDateKey, fromSlot, toDateKey, toSlot) => {
        if (fromDateKey === toDateKey && fromSlot === toSlot) return;
        const state = get();
        if (state.lockedDays.includes(fromDateKey) || state.lockedDays.includes(toDateKey)) {
          return;
        }
        if (isMealLocked(state.lockedMeals, fromDateKey, fromSlot)) return;
        if (isMealLocked(state.lockedMeals, toDateKey, toSlot)) return;

        const fromMeals = [...mealsForDate(state, fromDateKey)];
        const moving = fromMeals.find((m) => m.slot === fromSlot);
        if (!moving) return;

        if (fromDateKey === toDateKey) {
          const target = fromMeals.find((m) => m.slot === toSlot);
          let updated = fromMeals.filter((m) => m.slot !== fromSlot && m.slot !== toSlot);
          if (target) updated.push({ ...target, slot: fromSlot });
          updated.push({ ...moving, slot: toSlot });
          set(setDayMeals(state, fromDateKey, updated));
          return;
        }

        const toMeals = [...mealsForDate(state, toDateKey)];
        const displaced = toMeals.find((m) => m.slot === toSlot);
        const newFrom = fromMeals.filter((m) => m.slot !== fromSlot);
        const newTo = toMeals.filter((m) => m.slot !== toSlot);

        if (displaced) newFrom.push({ ...displaced, slot: fromSlot });
        newTo.push({ ...moving, slot: toSlot });

        const afterFrom = setDayMeals(state, fromDateKey, newFrom);
        const afterBoth = setDayMeals({ ...state, ...afterFrom }, toDateKey, newTo);
        set(afterBoth);
      },

      regenerateSlot: (slot, dateKey) => {
        const state = get();
        const targetDateKey = dateKey ?? state.todayDateKey;
        if (state.lockedDays.includes(targetDateKey)) return;
        if (isMealLocked(state.lockedMeals, targetDateKey, slot)) return;
        const opts = buildGenerateOptions(state, undefined, targetDateKey);
        if (!opts) return;
        const base = mealsForDate(state, targetDateKey);
        const others = base.filter((m) => m.slot !== slot);
        const old = base.find((m) => m.slot === slot);
        // F7: the next of the user's picked foods.
        const snack = pickedSnackFor(slot, opts, old?.pickedSnack && old.pickedSnack.turn + 1);
        if (snack) {
          set((s) => ({
            ...setDayMeals(s, targetDateKey, old ? base.map((m) => (m === old ? { ...snack, beverageId: old.beverageId } : m)) : [...base, snack]),
            mealTracking: clearSlotTracking(s.mealTracking, targetDateKey, slot),
          }));
          return;
        }
        const exclude = new Set(others.map((m) => m.recipe.id));
        const pick = pickRecipeForSlot(recipesFor(state), slot, opts, exclude);
        if (!pick) return;

        const built = buildSlotReplacementMeals(state, targetDateKey, slot, pick);
        if (!built) return;
        const regenerated = built.meals.map((m) => (m.slot === slot ? { ...m, generated: true } : m));

        set((s) => ({
          ...setDayMeals(s, targetDateKey, regenerated),
          swapLog: logSwap(s.swapLog, base.find((m) => m.slot === slot)?.recipe.id, pick.id, targetDateKey),
          mealTracking: clearSlotTracking(s.mealTracking, targetDateKey, slot),
          macroRedistributionNotices: built.redistributed
            ? [...new Set([...s.macroRedistributionNotices, targetDateKey])]
            : s.macroRedistributionNotices,
        }));
      },

      replaceMealSlot: (dateKey, slot, recipeId) => {
        const state = get();
        if (state.lockedDays.includes(dateKey)) return;
        if (isMealLocked(state.lockedMeals, dateKey, slot)) return;
        const recipe = findRecipe(recipeId, state.userRecipes);
        if (!recipe) return;
        const base = mealsForDate(state, dateKey);
        if (!base.some((m) => m.slot === slot)) return;

        const built = buildSlotReplacementMeals(state, dateKey, slot, recipe);
        if (!built) return;

        const swappedFrom = base.find((m) => m.slot === slot)?.recipe.id;
        set((s) => ({
          ...setDayMeals(s, dateKey, built.meals),
          swapLog: logSwap(s.swapLog, swappedFrom, recipe.id, dateKey),
          mealTracking: clearSlotTracking(s.mealTracking, dateKey, slot),
          macroRedistributionNotices: built.redistributed
            ? [...new Set([...s.macroRedistributionNotices, dateKey])]
            : s.macroRedistributionNotices,
        }));
      },

      removeMealSlot: (dateKey, slot) => {
        const state = get();
        if (state.lockedDays.includes(dateKey)) return;
        if (isMealLocked(state.lockedMeals, dateKey, slot)) return;
        const base = mealsForDate(state, dateKey);
        const meals = base.filter((m) => m.slot !== slot);
        if (meals.length === base.length) return;

        set((s) => ({
          ...setDayMeals(s, dateKey, meals),
          mealTracking: clearSlotTracking(s.mealTracking, dateKey, slot),
          macroRedistributionNotices: s.macroRedistributionNotices.filter((k) => k !== dateKey),
        }));
      },

      toggleDayLock: (dateKey) =>
        set((s) => ({
          lockedDays: s.lockedDays.includes(dateKey)
            ? s.lockedDays.filter((d) => d !== dateKey)
            : [...s.lockedDays, dateKey],
        })),

      toggleMealLock: (dateKey, slot) =>
        set((s) => {
          const key = mealLockKey(dateKey, slot);
          return {
            lockedMeals: s.lockedMeals.includes(key)
              ? s.lockedMeals.filter((k) => k !== key)
              : [...s.lockedMeals, key],
          };
        }),

      toggleGroceryDateSelected: (dateKey) =>
        set((s) => ({
          grocerySelectedDateKeys: s.grocerySelectedDateKeys.includes(dateKey)
            ? s.grocerySelectedDateKeys.filter((d) => d !== dateKey)
            : [...s.grocerySelectedDateKeys, dateKey],
        })),

      setGrocerySelectedDateKeys: (keys) => set({ grocerySelectedDateKeys: keys }),

      toggleGroceryItemChecked: (itemKey) =>
        set((s) => ({
          groceryCheckedKeys: s.groceryCheckedKeys.includes(itemKey)
            ? s.groceryCheckedKeys.filter((k) => k !== itemKey)
            : [...s.groceryCheckedKeys, itemKey],
        })),

      toggleGroceryItemOwned: (itemKey) =>
        set((s) => {
          const owned = s.groceryOwnedKeys.includes(itemKey);
          return {
            groceryOwnedKeys: owned
              ? s.groceryOwnedKeys.filter((k) => k !== itemKey)
              : [...s.groceryOwnedKeys, itemKey],
          };
        }),

      togglePantryItemChecked: (itemKey) =>
        set((s) => ({
          pantryCheckedKeys: s.pantryCheckedKeys.includes(itemKey)
            ? s.pantryCheckedKeys.filter((k) => k !== itemKey)
            : [...s.pantryCheckedKeys, itemKey],
        })),

      setMealTracking: (dateKey, slot, entry) => {
        // B6: a meal that's no longer logged takes its separate lines with it.
        if (entry === null) for (const e of linesOfMeal(get().snackLogs[dateKey], slot)) get().removeSnackLog(dateKey, e.loggedAt);
        set((s) => {
          const day = { ...(s.mealTracking[dateKey] ?? {}) };
          if (entry === null) {
            delete day[slot];
          } else {
            day[slot] = entry;
          }
          const nextTracking = { ...s.mealTracking };
          if (Object.keys(day).length === 0) {
            delete nextTracking[dateKey];
          } else {
            nextTracking[dateKey] = day;
          }

          const loggedCount = Object.values(nextTracking).reduce(
            (sum, d) => sum + Object.keys(d).length,
            0,
          );
          const patch: Partial<AppState> = { mealTracking: nextTracking };

          // Log patterns only queue questions (refreshQuestions); settings change on a Yes.
          if (loggedCount >= 3 && s.userProfile) {
            const insight = computePersonalizationInsight(
              { ...s, mealTracking: nextTracking },
              "tracking",
            );
            if (insight) patch.personalizationInsight = insight;
          }

          return patch;
        });
      },

      clearGroceryAll: () =>
        set({
          groceryCheckedKeys: [],
          grocerySelectedDateKeys: [],
        }),

      dismissFeedbackPrompt: () =>
        set({ lastFeedbackPromptDismissedAt: new Date().toISOString() }),

      submitCheckIn: (partial, profileUpdates) => {
        const state = get();
        if (!state.userProfile) {
          const emptyCalorie: CalorieRecommendation = {
            suggestedCalories: state.targets.calories,
            deltaCalories: 0,
            reasoning: ["Complete your profile to personalize targets."],
            usedAdaptiveModel: false,
            estimatedTdee: null,
          };
          return {
            calorie: emptyCalorie,
            experience: { suggestions: [], profileUpdates: {} },
            entry: {
              ...partial,
              scaleMax: CHECK_IN_SCALE_MAX,
              id: crypto.randomUUID(),
              submittedAt: new Date().toISOString(),
              periodDays: 14,
            },
          };
        }

        const submittedAt = new Date().toISOString();
        const lastAt = state.lastFeedbackSubmittedAt;
        const periodDays = lastAt
          ? daysBetweenDates(new Date(lastAt), new Date(submittedAt))
          : state.profileAnchoredAt
            ? daysBetweenDates(new Date(state.profileAnchoredAt), new Date(submittedAt))
            : 14;

        const entry: CheckInEntry = {
          ...partial,
          scaleMax: CHECK_IN_SCALE_MAX,
          id: crypto.randomUUID(),
          submittedAt,
          periodDays: Math.min(28, Math.max(1, periodDays)),
        };

        const mergedProfile: UserProfile = {
          ...state.userProfile,
          ...profileUpdates,
          lastCheckInAt: submittedAt,
          lastExperienceNotes:
            partial.experienceNotes.trim() ||
            profileUpdates.lastExperienceNotes ||
            state.userProfile.lastExperienceNotes ||
            null,
        };

        const history = normalizeCheckInHistory([...state.tdeeFeedbackHistory, entry]);
        const calorie = buildCalorieRecommendation(
          mergedProfile,
          history,
          state.targets.calories,
          state.profileAnchoredAt,
        );
        const signals = analyzePersonalizationSignals({
          mealTracking: state.mealTracking,
          dailyPlans: state.dailyPlans,
          plannedMeals: state.plannedMeals,
          todayDateKey: state.todayDateKey,
        });
        const experience = buildExperienceRecommendations(entry, mergedProfile, signals);

        const finalProfile: UserProfile = withPlanningDefaults({
          ...mergedProfile,
          ...experience.profileUpdates,
        });

        const personalizationInsight = computePersonalizationInsight(
          {
            ...state,
            userProfile: finalProfile,
            tdeeFeedbackHistory: history,
          },
          "check_in",
          entry,
        );

        set({
          userProfile: finalProfile,
          // A check-in alone never overwrites targets; new calories stay a recommendation with Apply.
          targets: targetsAfterProfileChange(state.userProfile, finalProfile, state.targets),
          tdeeFeedbackHistory: history,
          lastFeedbackSubmittedAt: submittedAt,
          lastFeedbackPromptDismissedAt: submittedAt,
          adaptiveTdeeEstimate: calorie.estimatedTdee,
          personalizationInsight: personalizationInsight ?? state.personalizationInsight,
        });


        return { calorie, experience, entry };
      },

      submitTdeeFeedback: (partial) => {
        const result = get().submitCheckIn(partial, {});
        return result.calorie;
      },

      applyCalorieRecommendation: (calories, protein) => {
        const state = get();
        if (!state.userProfile) return;
        const fields: NextStepProfileFields = {};
        if (protein) Object.assign(fields, { minimumProteinGrams: protein.recommendedG, minimumProteinCustom: false });
        if (state.userProfile.customCaloriesKcal != null) {
          Object.assign(fields, { customCaloriesKcal: Math.round(calories), customCaloriesBelowFloorOk: false });
        }
        if (Object.keys(fields).length > 0) get().setProfileFields(fields, protein ? "Protein minimum set to the recommended amount" : "Calorie target updated");
        const profile = get().userProfile!;
        set({ targets: targetsWithCalories(profile, calories) });
      },

      assignMealPrepBatch: ({
        recipe,
        slot,
        portionsCooked,
        dateKeys,
        scale = 1,
        selectedVariationId,
      }) => {
        const state = get();
        const batchId = crypto.randomUUID();
        const keys = dateKeys.slice(0, portionsCooked);
        const portions = Math.min(portionsCooked, keys.length);
        if (portions === 0) return;

        const order = state.userProfile
          ? slotsForMealsPerDay(state.userProfile)
          : (["breakfast", "lunch", "dinner", "snack"] as MealSlotId[]);

        const nextDailyPlans = { ...state.dailyPlans };
        const cookDateKey = keys.find((k) => !state.lockedDays.includes(k));
        keys.forEach((dateKey, index) => {
          if (state.lockedDays.includes(dateKey)) return;
          const day = mealsForDate(state, dateKey);
          const existing = day.filter((m) => m.slot !== slot);
          const created = createPlannedMeal(slot, recipe, {
            scale,
            selectedVariationId,
            mealPrep: {
              batchId,
              portionsCooked: portions,
              portionIndex: index + 1,
              source: "manual",
              cookDateKey,
            },
          });
          // S10: a leftover day remembers the meal it replaced, in case the cook day is skipped.
          const meal = index > 0 ? withReplacedMeal(created, day.find((m) => m.slot === slot)) : created;
          const merged = [...existing, meal].sort(
            (a, b) => order.indexOf(a.slot) - order.indexOf(b.slot),
          );
          nextDailyPlans[dateKey] = merged;
        });

        set((s) => ({
          dailyPlans: nextDailyPlans,
          plannedMeals: nextDailyPlans[s.todayDateKey] ?? s.plannedMeals,
        }));
      },
    }),
    {
      name: "dailyplate-storage",
      partialize: (s) => ({
        authSession: s.authSession,
        onboardingComplete: s.onboardingComplete,
        userProfile: s.userProfile,
        targets: s.targets,
        todayDateKey: s.todayDateKey,
        plannedMeals: s.plannedMeals,
        dailyPlans: s.dailyPlans,
        lockedDays: s.lockedDays,
        lockedMeals: s.lockedMeals,
        selectedPlanDateKey: s.selectedPlanDateKey,
        grocerySelectedDateKeys: s.grocerySelectedDateKeys,
        groceryCheckedKeys: s.groceryCheckedKeys,
        groceryOwnedKeys: s.groceryOwnedKeys,
        pantryCheckedKeys: s.pantryCheckedKeys,
        pantryAmounts: s.pantryAmounts,
        unassumedMeals: s.unassumedMeals,
        leftoverOfferDeclined: s.leftoverOfferDeclined,
        userRecipes: s.userRecipes,
        todayHouseholdOverride: s.todayHouseholdOverride,
        lastBeverageBySlot: s.lastBeverageBySlot,
        mealTracking: s.mealTracking,
        snackLogs: s.snackLogs,
        savedSnacks: s.savedSnacks,
        swapLog: s.swapLog,
        displayPrefs: s.displayPrefs,
        usageEvents: s.usageEvents,
        questionQueue: s.questionQueue,
        questionLog: s.questionLog,
        lastQuestionAskedAt: s.lastQuestionAskedAt,
        questionSkipStreak: s.questionSkipStreak,
        lastNextStepAt: s.lastNextStepAt,
        slotSourceOverrides: s.slotSourceOverrides,
        checkpoints: s.checkpoints,
        myFoods: s.myFoods,
        scanNoticeSeen: s.scanNoticeSeen,
        scanCorrections: s.scanCorrections,
        pendingBarcodes: s.pendingBarcodes,
        dismissedUsageNotes: s.dismissedUsageNotes,
        favoriteIds: s.favoriteIds,
        dislikedIds: s.dislikedIds,
        autoPlannedDateKey: s.autoPlannedDateKey,
        autoPlanNoteSeen: s.autoPlanNoteSeen,
        closedMessages: s.closedMessages,
        dislikeSweepDone: s.dislikeSweepDone,
        profileAnchoredAt: s.profileAnchoredAt,
        tdeeFeedbackHistory: s.tdeeFeedbackHistory,
        lastFeedbackSubmittedAt: s.lastFeedbackSubmittedAt,
        lastFeedbackPromptDismissedAt: s.lastFeedbackPromptDismissedAt,
        adaptiveTdeeEstimate: s.adaptiveTdeeEstimate,
        personalizationInsight: s.personalizationInsight,
      }),
      onRehydrateStorage: () => (state) => {
        // An on-device account from before item 48 ({ email } only) isn't a real sign-in.
        if (state?.authSession && !state.authSession.userId) state.setAuthSession(null);
        state?.normalizeProfileDefaults();
        state?.ensureTodaySynced();
      },
    },
  ),
);

/** What a D7 / D10 Yes points at: a logged snack (by loggedAt) or a meal slot. */
export type RebalanceTarget = { kind: "snack"; loggedAt: string } | { kind: "slot"; slot: MealSlotId };

/** Everything setMealCeiling changed, so Undo can put it back. */
export type MealCeilingUndo = {
  previous: Pick<UserProfile, "snacksPerDay" | "mealsPerDay"> & { mealCeiling: MealCeilingChoice | null };
  addedSnack: MealSlotId | null;
  addedDays: string[];
};

function withRebalance(entry: MealTrackingEntry, on: boolean): MealTrackingEntry {
  const { rebalance: _old, ...rest } = entry;
  return on ? { ...rest, rebalance: true } : rest;
}

/** D7: logged snacks the user chose to re-balance around count first in that day's split. */
export function rebalancedSnackTotals(entries: MealTrackingEntry[] | undefined): DailyTargets | null {
  const yes = (entries ?? []).filter((e) => e.rebalance);
  if (yes.length === 0) return null;
  return yes.reduce<DailyTargets>(
    (a, e) => ({
      calories: a.calories + Math.round(e.calories ?? 0),
      protein: a.protein + Math.round(e.protein ?? 0),
      carbs: a.carbs + Math.round(e.carbs ?? 0),
      fat: a.fat + Math.round(e.fat ?? 0),
      fiber: (a.fiber ?? 0) + Math.round(e.fiber ?? 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
  );
}

/** Apply profile to targets (call after profile save / activity change). */
export function applyProfileToTargets(profile: UserProfile): DailyTargets {
  return computeDailyTargets(profile);
}

export function useTodayTotals() {
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  const dailyPlans = useAppStore((s) => s.dailyPlans);
  const plannedMeals = useAppStore((s) => s.plannedMeals);
  return sumPlannedMacros(mealsForDate({ dailyPlans, plannedMeals, todayDateKey }, todayDateKey));
}

/**
 * The share of the day a logged meal had in the plan, so that logging it moves nothing: its own, or that of the plan
 * kept when something else was eaten instead. Without one, what was eaten is all there is.
 */
function plannedNutrition(meal: PlannedMeal, eaten: DailyTargets | null): DailyTargets | null {
  const plan = isEatenInstead(meal.recipe) ? meal.original : meal;
  if (!plan) return eaten;
  // Packaged foods come in whole units, and the day is split around what they come to.
  if (plan.portion && !isPackagedRecipe(plan.recipe)) return plan.portion.target;
  const n = mealFoodNutrition(plan);
  return { calories: n.calories, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber };
}

type SizingState = Pick<AppState, "userProfile" | "targets" | "lockedMeals" | "mealTracking" | "snackLogs"> & Partial<Pick<AppState, "lockedDays">>;

/** One day's meals at their share of the targets, given what was logged, skipped and locked. */
function resizeDay(s: SizingState, dateKey: string, meals: PlannedMeal[]): PlannedMeal[] {
  if (!s.userProfile) return meals;
  const prefs = splitPrefs(s.userProfile, slotsForMealsPerDay(s.userProfile));
  const lockedSlots = new Set(
    meals.filter((m) => isMealLocked(s.lockedMeals, dateKey, m.slot)).map((m) => m.slot),
  );
  // Meals already logged as eaten keep the amounts they were eaten at.
  const day = s.mealTracking[dateKey] ?? {};
  const fixedSlots = new Set([
    ...meals
      .filter((m) => {
        const entry = day[m.slot];
        return entry != null && entry.status !== "skipped";
      })
      .map((m) => m.slot),
  ]);
  // D10: skipped with a Yes to moving its calories; D7: logged snacks with a Yes to re-balancing.
  const movedSlots = new Set(
    meals.filter((m) => day[m.slot]?.status === "skipped" && day[m.slot]?.rebalance).map((m) => m.slot),
  );
  const extraFixed = rebalancedSnackTotals(s.snackLogs[dateKey]);
  // D7: a logged meal counts at its plan until the user says Yes to re-balancing, so the open meals stay as they are;
  // then at what was eaten (something else, or more or fewer servings).
  const fixedNutrition = new Map<MealSlotId, DailyTargets>();
  for (const m of meals) {
    if (!fixedSlots.has(m.slot)) continue;
    const eaten = loggedFixedNutrition(m, day[m.slot]);
    const n = day[m.slot]?.rebalance ? eaten : plannedNutrition(m, eaten);
    if (n) fixedNutrition.set(m.slot, n);
  }
  return applyGoalPortions(meals, s.targets, {
    fixedNutrition,
    sizes: prefs.sizes,
    declineFreed: prefs.declineFreed,
    spread: prefs.spread,
    customShares: prefs.custom,
    pattern: prefs.pattern,
    lockedSlots,
    fixedSlots,
    movedSlots,
    extraFixed,
    addOns: s.userProfile?.slotAddOns,
    autoAddSides: s.userProfile?.autoAddSides === true,
    snackFoods: s.lockedDays?.includes(dateKey) ? null : pickedSnackFoods(s.userProfile),
  });
}

/**
 * D7: what re-balancing the rest of a day would change, without changing it. It counts everything extra logged that
 * day, what each logged meal came to, and every skipped meal, so the meals left end up using what's left. `targets` are what a Yes turns on.
 */
export function previewRebalance(
  s: SizingState,
  dateKey: string,
  meals: PlannedMeal[],
): { targets: RebalanceTarget[]; meals: PlannedMeal[] } {
  const tracking = s.mealTracking[dateKey] ?? {};
  const snacks = s.snackLogs[dateKey] ?? [];
  const skipped = meals.filter((m) => tracking[m.slot]?.status === "skipped" && !tracking[m.slot]?.rebalance).map((m) => m.slot);
  // Every eaten meal at what was eaten, so the change closes the whole gap.
  const logged = meals.filter((m) => tracking[m.slot] && tracking[m.slot]!.status !== "skipped" && !tracking[m.slot]!.rebalance).map((m) => m.slot);
  const slots = [...skipped, ...logged];
  const targets: RebalanceTarget[] = [
    ...snacks.filter((e) => !e.rebalance).map((e) => ({ kind: "snack" as const, loggedAt: e.loggedAt })),
    ...slots.map((slot) => ({ kind: "slot" as const, slot })),
  ];
  const on: SizingState = {
    ...s,
    snackLogs: { ...s.snackLogs, [dateKey]: snacks.map((e) => withRebalance(e, true)) },
    mealTracking: {
      ...s.mealTracking,
      [dateKey]: { ...tracking, ...Object.fromEntries(slots.map((slot) => [slot, withRebalance(tracking[slot]!, true)])) },
    },
  };
  return { targets, meals: resizeDay(on, dateKey, meals) };
}

/**
 * Goal-based portions: whenever plans, targets, the profile, meal locks, or logs change, re-size
 * today's and future meals to their share of the daily targets. Never changed: past days, kept
 * meals, locked meals, and meals logged as eaten. The samePortions check stops the update from
 * re-triggering itself.
 */
function portionedPlans(
  s: AppState,
): Pick<AppState, "dailyPlans" | "plannedMeals"> | null {
  if (!s.userProfile || !(s.targets.calories > 0)) return null;
  const resize = (dateKey: string, meals: PlannedMeal[]) => resizeDay(s, dateKey, meals);
  let dailyChanged = false;
  let todayChanged = false;
  const nextDaily: Record<string, PlannedMeal[]> = {};
  for (const [dateKey, meals] of Object.entries(s.dailyPlans)) {
    if (dateKey < s.todayDateKey) {
      nextDaily[dateKey] = meals;
      continue;
    }
    const next = resize(dateKey, meals);
    if (samePortions(next, meals)) {
      nextDaily[dateKey] = meals;
    } else {
      nextDaily[dateKey] = next;
      dailyChanged = true;
    }
  }
  let plannedMeals = s.plannedMeals;
  const today = nextDaily[s.todayDateKey];
  if (today) {
    if (today !== s.plannedMeals && !samePortions(today, s.plannedMeals)) {
      plannedMeals = today;
      todayChanged = true;
    }
  } else if (s.plannedMeals.length > 0) {
    const next = resize(s.todayDateKey, s.plannedMeals);
    if (!samePortions(next, s.plannedMeals)) {
      plannedMeals = next;
      todayChanged = true;
    }
  }
  if (!dailyChanged && !todayChanged) return null;
  return { dailyPlans: dailyChanged ? nextDaily : s.dailyPlans, plannedMeals };
}

useAppStore.subscribe((s, prev) => {
  if (
    s.dailyPlans === prev.dailyPlans &&
    s.plannedMeals === prev.plannedMeals &&
    s.targets === prev.targets &&
    s.userProfile === prev.userProfile &&
    s.lockedMeals === prev.lockedMeals &&
    s.mealTracking === prev.mealTracking &&
    s.snackLogs === prev.snackLogs &&
    s.unassumedMeals === prev.unassumedMeals &&
    s.todayDateKey === prev.todayDateKey
  ) {
    return;
  }
  const next = portionedPlans(s);
  if (next) useAppStore.setState(next);
});
