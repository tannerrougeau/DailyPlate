/**
 * N1: each meal's nutrients, planned and eaten, and the day's: as logged so far and what the rest of today's plan adds. A log carries its own
 * nutrients from the food's source; the plan's, and older recipe logs', are worked out from ingredient data
 * (P1). A food that doesn't report a nutrient makes it partial data, never 0.
 */
import type { DailyTargets, DayMealTracking, MealSlotId, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import type { BiologicalSex } from "@/types/profile";
import { drinkParts, fiberKnown, mealFoodParts } from "@/utils/mealNutrients";
import { isMealLine } from "@/utils/mealLines";
import { isEatenInstead } from "@/utils/mealActions";
import { loggedNutrition, macrosForMeal, trackingMultiplier } from "@/utils/mealTracking";
import { loggedPart, scalePart, silentKcal, sumMicros, type FoodPart } from "@/utils/micros";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import { mealDisplayName } from "@/utils/recipeDisplay";
import { fiberTarget, isLimit, MICROS, nutrientLimit, vitaminMineralTarget, type MicroId } from "@/utils/nutrientTargets";

const scaled = (parts: FoodPart[], times: number) => parts.map((p) => scalePart(p, times));

export type NutrientStatus = "below" | "near" | "above" | "under the limit" | "over the limit";

export type NutrientRow = {
  id: "calories" | "protein" | "carbs" | "fat" | "fiber" | MicroId;
  label: string;
  unit: string;
  logged: number;
  planned: number;
  target: number;
  limit: boolean;
  /** Share of the day's calories from foods that report this nutrient. */
  coverage: number;
  partial: boolean;
  /** Null when missing data could change the answer. */
  status: NutrientStatus | null;
};

/** Below under 90% of the target, near up to 110%, above past that. Missing food can only add. */
export function nutrientStatus(total: number, target: number, limit: boolean, partial: boolean): NutrientStatus | null {
  if (limit) return total > target ? "over the limit" : partial ? null : "under the limit";
  if (total > target * 1.1) return "above";
  if (partial) return null;
  return total < target * 0.9 ? "below" : "near";
}

type Bucket = { parts: FoodPart[]; macros: DailyTargets; fiberKcal: number };
const bucket = (): Bucket => ({ parts: [], macros: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }, fiberKcal: 0 });

function add(b: Bucket, parts: FoodPart[], n: DailyTargets, hasFiber: boolean) {
  b.parts.push(...parts);
  b.macros.calories += n.calories;
  b.macros.protein += n.protein;
  b.macros.carbs += n.carbs;
  b.macros.fat += n.fat;
  b.macros.fiber = (b.macros.fiber ?? 0) + (n.fiber ?? 0);
  if (hasFiber) b.fiberKcal += Math.max(0, n.calories - parts.reduce((a, p) => a + (p.gaps?.fiber ?? 0), 0));
}

/** Another food's numbers on top: its parts stay separate, so what each reports is still known. */
function addAll(b: Bucket, from: Bucket) {
  add(b, from.parts, from.macros, false);
  b.fiberKcal += from.fiberKcal;
}

/** One nutrient of a meal. amount: null when none of its food reports it. partial: some of it doesn't. */
export type MealAmount = { amount: number | null; partial: boolean };
export type MealAmounts = Record<NutrientRow["id"], MealAmount>;
export type MealDetail = {
  key: string;
  /** "Lunch", "Snack", "Extra meal". */
  label: string;
  name: string;
  /** What the plan had, when something else was eaten. */
  insteadOf?: string;
  state: "planned" | "eaten" | "skipped";
  /** Null when it wasn't planned, or was replaced before the plan kept the original (Jan 2, 2027). */
  planned: MealAmounts | null;
  /** Null until it's logged, and when it was skipped. */
  eaten: MealAmounts | null;
};

function amountsOf(b: Bucket): MealAmounts {
  const { macros } = b;
  const sure = (amount: number): MealAmount => ({ amount, partial: false });
  const micros = sumMicros(b.parts);
  const fiberGap = macros.calories - b.fiberKcal >= 0.5;
  const out = {
    calories: sure(macros.calories),
    protein: sure(macros.protein),
    carbs: sure(macros.carbs),
    fat: sure(macros.fat),
    fiber: { amount: fiberGap && !macros.fiber ? null : (macros.fiber ?? 0), partial: fiberGap },
  } as MealAmounts;
  for (const { id } of MICROS) {
    const partial = b.parts.reduce((a, p) => a + silentKcal(p, id), 0) >= 0.5;
    out[id] = { amount: micros[id] ?? (partial ? null : 0), partial };
  }
  return out;
}

export type DayInput = {
  meals: PlannedMeal[];
  tracking: DayMealTracking | undefined;
  snackLogs: MealTrackingEntry[];
  targets: DailyTargets;
  age: number;
  sex: BiologicalSex;
  /** A meal the user buys: only its calorie and macro target is known until it's logged. */
  isBought?: (slot: MealSlotId) => boolean;
  /** The recipe a log points to. */
  findRecipe?: (id: string) => Recipe | undefined;
};

/** The day's totals against personal targets. */
export const dayNutrients = (input: DayInput): NutrientRow[] => dayDetails(input).rows;

export function dayDetails(input: DayInput): { meals: MealDetail[]; rows: NutrientRow[] } {
  const logged = bucket();
  const planned = bucket();
  const meals: MealDetail[] = [];

  /** Something eaten that isn't the planned meal: its own nutrients, else a known recipe, else totals only. */
  const addLog = (to: Bucket, entry: MealTrackingEntry, n: DailyTargets) => {
    const own = loggedPart(entry, n.calories);
    if (own) return add(to, [own], n, true);
    const recipe = entry.source === "recipe" && entry.recipeId ? input.findRecipe?.(entry.recipeId) : undefined;
    const parts = recipe
      ? scaled(
          mealFoodParts({ slot: entry.slot ?? "snack", recipe, scale: 1, selectedVariationId: entry.variationId } as PlannedMeal),
          entry.portionMultiplier ?? 1,
        )
      : [{ kcal: n.calories, micros: {} }];
    // Older logs store 0 fiber when it wasn't known.
    add(to, parts, n, recipe != null || (n.fiber ?? 0) > 0);
  };

  /** The meal as the plan has it. */
  const asPlan = (meal: PlannedMeal, bought: boolean): Bucket => {
    const b = bucket();
    if (bought) {
      const t = meal.portion?.target ?? macrosForMeal(meal);
      add(b, [{ kcal: t.calories, micros: {} }], { ...t, fiber: 0 }, false);
    } else {
      const n = macrosForMeal(meal);
      add(b, [...mealFoodParts(meal), ...drinkParts(meal)], n, fiberKnown(meal.recipe, n.fiber));
    }
    return b;
  };

  for (const meal of input.meals) {
    const entry = input.tracking?.[meal.slot];
    const bought = input.isBought?.(meal.slot) ?? false;
    const plan = asPlan(meal, bought);
    const detail: MealDetail = {
      key: meal.slot,
      label: SLOT_LABELS[meal.slot],
      name: bought ? "A meal you buy" : mealDisplayName(meal),
      state: "planned",
      planned: amountsOf(plan),
      eaten: null,
    };
    meals.push(detail);
    if (!entry) {
      addAll(planned, plan);
      continue;
    }
    // Eaten in the meal's place: the plan holds the eaten food now, with what was planned kept next to it.
    const replaced = isEatenInstead(meal.recipe);
    if (replaced) {
      detail.name = mealDisplayName(meal);
      detail.planned = meal.original ? amountsOf(asPlan(meal.original, bought)) : null;
      if (meal.original && !bought) detail.insteadOf = mealDisplayName(meal.original);
    }
    const n = loggedNutrition(meal, entry);
    if (!n) {
      detail.state = "skipped";
      continue;
    }
    const eaten = bucket();
    const typedIn = entry.status === "custom" && !entry.source && !entry.recipeId;
    const asPlanned =
      !typedIn &&
      (entry.source ?? "recipe") === "recipe" &&
      (entry.recipeId ?? meal.recipe.id) === meal.recipe.id;
    if (!asPlanned || entry.micros) {
      addLog(eaten, entry, n);
    } else {
      // The drink is counted once whatever the portion, except in the oldest logs (same as loggedNutrition).
      const servings = entry.portionMultiplier ?? trackingMultiplier(entry.status);
      const parts = [
        ...scaled(mealFoodParts(meal), servings),
        ...scaled(drinkParts(meal), typeof entry.calories === "number" ? 1 : servings),
      ];
      add(eaten, parts, n, fiberKnown(meal.recipe, n.fiber));
    }
    detail.state = "eaten";
    detail.eaten = amountsOf(eaten);
    if (!asPlanned && !replaced) {
      const other = entry.note?.trim() || input.findRecipe?.(entry.recipeId ?? "")?.name || "Something else";
      if (!bought && other !== detail.name) detail.insteadOf = detail.name;
      detail.name = other;
    }
    addAll(logged, eaten);
  }
  for (const entry of input.snackLogs) {
    const eaten = bucket();
    addLog(eaten, entry, {
      calories: entry.calories ?? 0,
      protein: entry.protein ?? 0,
      carbs: entry.carbs ?? 0,
      fat: entry.fat ?? 0,
      fiber: entry.fiber ?? 0,
    });
    addAll(logged, eaten);
    // B6: a food logged with a meal comes right after it, and after the others logged with it.
    const own = isMealLine(entry) ? SLOT_LABELS[entry.slot!] : null;
    const at = own ? meals.map((m) => m.label).lastIndexOf(own) : -1;
    meals.splice(at < 0 ? meals.length : at + 1, 0, {
      key: `logged-${entry.loggedAt}-${meals.length}`,
      label: own ?? (entry.slot === "snack" ? "Snack" : "Extra meal"),
      name: entry.note?.trim() || "Something else",
      state: "eaten",
      planned: null,
      eaten: amountsOf(eaten),
    });
  }

  const row = (
    r: Pick<NutrientRow, "id" | "label" | "unit" | "logged" | "planned" | "target">,
    limit = false,
    coverage = 1,
    partial = false,
  ): NutrientRow => ({ ...r, limit, coverage, partial, status: nutrientStatus(r.logged + r.planned, r.target, limit, partial) });

  const { targets } = input;
  const macro = (id: "calories" | "protein" | "carbs" | "fat", label: string, unit: string) =>
    row({ id, label, unit, logged: logged.macros[id], planned: planned.macros[id], target: targets[id] });
  const dayKcal = logged.macros.calories + planned.macros.calories;
  const fiberKcal = logged.fiberKcal + planned.fiberKcal;
  const rows = [
    macro("calories", "Calories", "kcal"),
    macro("protein", "Protein", "g"),
    macro("carbs", "Carbs", "g"),
    macro("fat", "Fat", "g"),
    row(
      { id: "fiber", label: "Fiber", unit: "g", logged: logged.macros.fiber ?? 0, planned: planned.macros.fiber ?? 0, target: fiberTarget(targets) },
      false,
      dayKcal > 0 ? fiberKcal / dayKcal : 1,
      dayKcal - fiberKcal >= 0.5,
    ),
  ];

  const all = [...logged.parts, ...planned.parts];
  const kcal = all.reduce((a, p) => a + p.kcal, 0);
  const have = sumMicros(logged.parts);
  const more = sumMicros(planned.parts);
  for (const { id, label, unit } of MICROS) {
    const silent = all.reduce((a, p) => a + silentKcal(p, id), 0);
    const limit = isLimit(id);
    const target = limit ? nutrientLimit(id, input.age, targets.calories) : vitaminMineralTarget(id, input.age, input.sex);
    // Under half a calorie (black pepper, a diet drink) isn't worth calling the whole day partial.
    rows.push(
      row({ id, label, unit, logged: have[id] ?? 0, planned: more[id] ?? 0, target }, limit, kcal > 0 ? 1 - silent / kcal : 1, silent >= 0.5),
    );
  }
  return { meals, rows };
}

const ONE_DECIMAL = new Set<NutrientRow["id"]>(["iron", "zinc", "vitaminD", "vitaminE", "vitaminB12"]);

export function formatNutrient(id: NutrientRow["id"], value: number): string {
  const n = ONE_DECIMAL.has(id) && value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return n.toLocaleString("en-US");
}

/** "6 mg so far + 9 planned · 18 mg target" */
export function nutrientNumbers(r: NutrientRow): string {
  const goal = `${formatNutrient(r.id, r.target)} ${r.unit} ${r.limit ? "limit" : "target"}`;
  if (r.partial && r.logged + r.planned === 0 && r.coverage < 0.005) return `Not reported · ${goal}`;
  const plan = r.planned > 0 ? ` + ${formatNutrient(r.id, r.planned)} planned` : "";
  return `${formatNutrient(r.id, r.logged)} ${r.unit} so far${plan} · ${goal}`;
}

export function partialText(r: NutrientRow): string | null {
  if (!r.partial) return null;
  return `partial data, covers about ${Math.min(99, Math.round(r.coverage * 100))}% of the day's calories`;
}

/** "12 mg", with "+" when some of the meal's food doesn't report it; "–" when none does. */
export function mealAmountText(id: NutrientRow["id"], unit: string, a: MealAmount | undefined): string {
  if (!a || a.amount == null) return "–";
  return `${formatNutrient(id, a.amount)}${a.partial ? "+" : ""} ${unit}`;
}
