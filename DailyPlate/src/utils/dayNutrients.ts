/**
 * N1: the day's nutrients, as logged so far and what the rest of today's plan adds. A log carries its own
 * nutrients from the food's source; the plan's, and older recipe logs', are worked out from ingredient data
 * (P1). A food that doesn't report a nutrient makes it partial data, never 0.
 */
import type { DailyTargets, DayMealTracking, MealSlotId, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import type { BiologicalSex } from "@/types/profile";
import { drinkParts, fiberKnown, mealFoodParts } from "@/utils/mealNutrients";
import { loggedNutrition, macrosForMeal, trackingMultiplier } from "@/utils/mealTracking";
import { loggedPart, scalePart, silentKcal, sumMicros, type FoodPart } from "@/utils/micros";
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

export function dayNutrients(input: {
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
}): NutrientRow[] {
  const logged = bucket();
  const planned = bucket();

  /** Something eaten that isn't the planned meal: its own nutrients, else a known recipe, else totals only. */
  const addLog = (entry: MealTrackingEntry, n: DailyTargets) => {
    const own = loggedPart(entry, n.calories);
    if (own) return add(logged, [own], n, true);
    const recipe = entry.source === "recipe" && entry.recipeId ? input.findRecipe?.(entry.recipeId) : undefined;
    const parts = recipe
      ? scaled(
          mealFoodParts({ slot: entry.slot ?? "snack", recipe, scale: 1, selectedVariationId: entry.variationId } as PlannedMeal),
          entry.portionMultiplier ?? 1,
        )
      : [{ kcal: n.calories, micros: {} }];
    // Older logs store 0 fiber when it wasn't known.
    add(logged, parts, n, recipe != null || (n.fiber ?? 0) > 0);
  };

  for (const meal of input.meals) {
    const entry = input.tracking?.[meal.slot];
    if (!entry) {
      if (input.isBought?.(meal.slot)) {
        const t = meal.portion?.target ?? macrosForMeal(meal);
        add(planned, [{ kcal: t.calories, micros: {} }], { ...t, fiber: 0 }, false);
      } else {
        const n = macrosForMeal(meal);
        add(planned, [...mealFoodParts(meal), ...drinkParts(meal)], n, fiberKnown(meal.recipe, n.fiber));
      }
      continue;
    }
    const n = loggedNutrition(meal, entry);
    if (!n) continue;
    const typedIn = entry.status === "custom" && !entry.source && !entry.recipeId;
    const asPlanned =
      !typedIn &&
      (entry.source ?? "recipe") === "recipe" &&
      (entry.recipeId ?? meal.recipe.id) === meal.recipe.id;
    if (!asPlanned || entry.micros) {
      addLog(entry, n);
      continue;
    }
    // The drink is counted once whatever the portion, except in the oldest logs (same as loggedNutrition).
    const servings = entry.portionMultiplier ?? trackingMultiplier(entry.status);
    const parts = [
      ...scaled(mealFoodParts(meal), servings),
      ...scaled(drinkParts(meal), typeof entry.calories === "number" ? 1 : servings),
    ];
    add(logged, parts, n, fiberKnown(meal.recipe, n.fiber));
  }
  for (const entry of input.snackLogs) {
    addLog(entry, {
      calories: entry.calories ?? 0,
      protein: entry.protein ?? 0,
      carbs: entry.carbs ?? 0,
      fat: entry.fat ?? 0,
      fiber: entry.fiber ?? 0,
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
  return rows;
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
