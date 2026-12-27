/** Item 75: a log keeps each food with its amount, unit, source, source ID and nutrients, not only the totals. */
import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { commonFormItems } from "@/server/foodSources";
import { fromUnits, toUnits } from "@/sync/syncDoc";
import type { LoggedFood, MealTrackingEntry } from "@/types";
import { addedMealEntry, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { recipeFromEaten } from "@/utils/mealActions";
import { cookingFatLine, newLine, sizedLine, withPortions } from "@/utils/mealBuilder";
import { foodLogForServings, foodLogFromRecipe, migrateMealTracking } from "@/utils/mealTracking";
import { ESTIMATE_ITEMS, estimate, estimateEntry } from "@/utils/quickEstimate";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { commonSnackItems, recentSnacks, snackItemFood, snackItemFromRecipe, snackItemFromSaved, snackLogEntry } from "@/utils/snackItems";

const DATE = "2026-12-27";
const rice = sizedLine(withPortions(newLine("r", commonFormItems("white rice")[0]!, { amount: 1.5, unit: "cup" }), [{ label: "1 cup", grams: 158 }]))!;
const waffles: FoodItem = {
  id: "usda:2190191",
  name: "Power Waffles",
  brand: "Kodiak",
  servingLabel: "2 waffles (76 g)",
  servingGrams: 76,
  calories: 230,
  protein: 12,
  carbs: 24,
  fat: 11,
  fiber: 3,
  micros: { sodium: 310, saturatedFat: 1, addedSugar: 2 },
  source: "usda",
  sourceId: "2190191",
};
const log = (lines: AddedLine[], ate = 1) => addedMealEntry({ dateKey: DATE, slot: "lunch", name: "Lunch", lines, made: 1, ate });

/** The saved foods add up to the entry's own totals (each is rounded on its own). */
function expectSum(e: MealTrackingEntry, label: string) {
  const foods = e.foods!;
  expect(foods.length, label).toBeGreaterThan(0);
  const sum = (of: (f: LoggedFood) => number | undefined) => foods.reduce((a, f) => a + (of(f) ?? 0), 0);
  for (const k of ["calories", "protein", "carbs", "fat", "fiber"] as const) {
    expect(Math.abs(sum((f) => f[k]) - (e[k] ?? 0)), `${label}: ${k}`).toBeLessThanOrEqual(1.5);
  }
  for (const [id, total] of Object.entries(e.micros ?? {})) {
    expect(Math.abs(sum((f) => f.micros?.[id as "sodium"]) - total), `${label}: ${id}`).toBeLessThanOrEqual(Math.max(0.5, total * 0.02));
  }
  for (const f of foods) {
    expect(f.name && f.unit && f.source && f.sourceId, `${label}: ${f.name}`).toBeTruthy();
    expect(f.amount, `${label}: ${f.name}`).toBeGreaterThan(0);
  }
}

describe("foods the user lists", () => {
  it("keeps each one with its amount, unit, source, ID, fiber and nutrients", () => {
    const e = log([rice, { food: waffles, servings: 1.5 }, cookingFatLine("tsp")!]);
    expectSum(e, "lunch");
    expect(e.foods).toMatchObject([
      { name: "Rice, white, long-grain, regular, enriched, cooked", amount: 1.5, unit: "cup", grams: 237, source: "usda", sourceId: "168878", calories: 308, micros: { sodium: 2.37 } },
      { name: "Power Waffles", brand: "Kodiak", amount: 3, unit: "waffles", grams: 114, source: "usda", sourceId: "2190191", calories: 345, fiber: 4.5, micros: { sodium: 465, saturatedFat: 1.5, addedSugar: 3 } },
      { name: "Oil or butter", amount: 1, unit: "tsp", source: "usda" },
    ]);
    expect(e.foods![0]!.fiber).toBeGreaterThan(0);
    expect(e.fiber).toBeGreaterThan(4);
  });

  it("a value the source doesn't report stays absent", () => {
    const { fiber: _f, micros: _m, ...bare } = waffles;
    const f = log([{ food: bare, servings: 1 }]).foods![0]!;
    expect(f).not.toHaveProperty("fiber");
    expect(f).not.toHaveProperty("micros");
  });

  it("stays through eating it instead of the plan and logging it again, half size, and a saved recipe", () => {
    const e = log([rice, { food: waffles, servings: 1 }]);
    const meal = { slot: "lunch" as const, recipe: recipeFromEaten(e, "lunch"), scale: 1 };
    const again = foodLogForServings(DATE, meal, 1);
    expect(again.foods).toEqual(e.foods);
    const half = foodLogForServings(DATE, meal, 0.5);
    expectSum(half, "half");
    expect(half.foods![1]).toMatchObject({ amount: 1, unit: "waffles", grams: 38 });
    const recipe = recipeFromAddedMeal({ name: "Mine", slot: "lunch", lines: [rice, { food: waffles, servings: 1 }], made: 2, nextNumber: 1 });
    const logged = foodLogFromRecipe(DATE, "lunch", recipe);
    expect(logged.foods!.map((f) => f.sourceId)).toEqual(["168878", "2190191"]);
    expectSum(logged, "saved recipe");
  });
});

describe("the other ways to log", () => {
  it("every built-in recipe, planned and as a snack or another meal", () => {
    for (const r of recipeLibrary) {
      const slot = r.mealSlots[0]!;
      expectSum(foodLogForServings(DATE, createPlannedMeal(slot, r), 1.5), r.name);
      expectSum(foodLogFromRecipe(DATE, slot, r), r.name);
      if (slot === "snack") expectSum(snackLogEntry(DATE, snackItemFromRecipe(r), 1), r.name);
    }
    const skipped = foodLogForServings(DATE, createPlannedMeal("lunch", recipeLibrary[0]!), 0);
    expect(skipped).not.toHaveProperty("foods");
  });

  it("common, saved and recent snacks, alone and in a list with other foods", () => {
    for (const item of commonSnackItems()) {
      const e = snackLogEntry(DATE, item, 2);
      expectSum(e, item.name);
      // These two have label-like values without a USDA number.
      expect(e.foods![0]!.source, item.name).toBe(["common:protein-bar", "common:protein-drink"].includes(item.key) ? "manual" : "usda");
      const recent = recentSnacks({ [DATE]: [e] })[0]!;
      expect(snackLogEntry(DATE, recent, 2).foods![0]).toMatchObject({ sourceId: e.foods![0]!.sourceId, amount: e.foods![0]!.amount });
      expectSum(log([{ food: snackItemFood(item), servings: 1.5 }]), `${item.name} in a list`);
    }
    const saved = snackLogEntry(DATE, snackItemFromSaved({ id: "s1", name: "Trail bar", calories: 200, protein: 5 }), 1);
    expect(saved.foods).toMatchObject([{ name: "Trail bar", amount: 1, unit: "serving", source: "manual", sourceId: "saved:s1", calories: 200 }]);
  });

  it("every quick estimate, with its oil", () => {
    for (const item of ESTIMATE_ITEMS.filter((i) => i.kind === "main")) {
      const est = estimate({ place: "home", main: { id: item.id, times: 1.5 }, size: "large", sides: [], sauces: [], homeOil: "tbsp" })!;
      const e = estimateEntry(DATE, "dinner", est);
      expectSum(e, item.label);
      expect(e.foods!.map((f) => f.name)).toEqual([item.label, "Cooking oil"]);
    }
  });
});

describe("saving and syncing", () => {
  it("foods sync with the entry, and older logs are left as they were", () => {
    const e = log([rice]);
    const old: MealTrackingEntry = { status: "custom", note: "Old lunch", loggedAt: "2026-12-22T12:00:00.000Z", date: "2026-12-22", slot: "lunch", source: "manual", portionMultiplier: 1, calories: 500, protein: 30, carbs: 0, fat: 0, fiber: 0 };
    const tracking = { [DATE]: { lunch: e }, "2026-12-22": { lunch: old } };
    const state = { mealTracking: tracking, dailyPlans: {}, plannedMeals: [], lockedDays: [], lockedMeals: [], todayDateKey: DATE } as unknown as Parameters<typeof toUnits>[0];
    const back = fromUnits(JSON.parse(JSON.stringify(toUnits(state))), state as never, DATE, state as never);
    expect(back.mealTracking).toEqual(JSON.parse(JSON.stringify(tracking)));
    expect(migrateMealTracking(tracking, {}, [], DATE)).toBe(tracking);
  });
});
