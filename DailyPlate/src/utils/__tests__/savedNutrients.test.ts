/** N1: foods from search, scans, labels and estimates keep their nutrients when logged. */
import { describe, expect, it, vi } from "vitest";
import { normalizeOff, normalizeUsda, usdaDetails } from "@/server/foodSources";
import type { MealTrackingEntry, PlannedMeal } from "@/types";
import { addedMealEntry, recipeFromAddedMeal } from "@/utils/addedMeal";
import { dayNutrients } from "@/utils/dayNutrients";
import { applyPortion, manualFood } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { cookingFatLine, newLine, savedFood, sizedLine, toBase, withPortions } from "@/utils/mealBuilder";
import { recipeFromEaten } from "@/utils/mealActions";
import { foodLogForServings, foodLogFromRecipe } from "@/utils/mealTracking";
import { factsOfParts, foodPart } from "@/utils/nutrientFacts";
import { estimate, estimateEntry } from "@/utils/quickEstimate";
import { commonSnackItems, recentSnacks, snackItemFood, snackLogEntry } from "@/utils/snackItems";
import { sizeFood } from "@/utils/scan/scanFlow";
import { recipeLibrary } from "@/recipes/recipeLibrary";

const DATE = "2026-12-24";
const row = (nutrientId: number, value: number) => ({ nutrientId, value });
const usda = (extra: { nutrientId: number; value: number }[], over = {}) =>
  normalizeUsda({ fdcId: 999001, description: "Soup, lentil", dataType: "SR Legacy", foodNutrients: [row(1008, 60), row(1003, 4), ...extra], ...over })!;
const soup = usda([row(1079, 3.7), row(1089, 1.36), row(1093, 244)]);
const plain: FoodItem = { id: "manual:x", name: "Bun", servingLabel: "1 bun", calories: 120, protein: 4, source: "manual", sourceId: "x" };
const targets = { calories: 2000, protein: 125, carbs: 200, fat: 67 };
const day = (input: Partial<Parameters<typeof dayNutrients>[0]>) => {
  const rows = dayNutrients({ meals: [], tracking: undefined, snackLogs: [], targets, age: 35, sex: "female", ...input });
  return (id: string) => rows.find((r) => r.id === id)!;
};

describe("Food sources keep nutrients and fiber", () => {
  it("USDA: per 100 g; what isn't reported is left out, a reported 0 stays 0", () => {
    const f = usda([row(1079, 3.7), row(1089, 1.36), row(1114, 0)]);
    expect(f.fiber).toBe(3.7);
    expect(f.nutrients).toEqual({ amounts: { iron: 1.36, vitaminD: 0 } });
    expect(usda([]).nutrients).toBeUndefined();
    expect(usda([]).fiber).toBeUndefined();
  });
  it("Branded: for the label serving; vitamin D in IU becomes mcg, vitamin A in IU isn't guessed", () => {
    const f = usda([row(1093, 400), row(1235, 8), row(1110, 80), row(1104, 500)], { dataType: "Branded", servingSize: 50, servingSizeUnit: "g" });
    expect(f.nutrients).toEqual({ amounts: { sodium: 200, addedSugar: 4, vitaminD: 1 } });
  });
  it("Open Food Facts: grams become mg and mcg; an impossible amount is dropped", () => {
    const f = normalizeOff({ code: "1", product_name: "Bar", serving_quantity: 50, nutriments: { "energy-kcal_100g": 400, proteins_100g: 10, fiber_100g: 6, sodium_100g: 0.4, "vitamin-d_100g": 0.000005, "added-sugars_100g": 20, calcium_100g: 120 } })!;
    expect(f.fiber).toBe(3);
    expect(f.nutrients!.amounts).toEqual({ sodium: 200, vitaminD: 2.5, addedSugar: 10 });
  });
  it("USDA details give nutrients with the portions", async () => {
    const body = { foodPortions: [{ amount: 1, modifier: "cup", gramWeight: 240 }], foodNutrients: [{ nutrient: { id: 1089 }, amount: 1.4 }, { nutrient: { id: 1079 }, amount: 3 }] };
    const fetchImpl = vi.fn(async () => Response.json(body)) as unknown as typeof fetch;
    expect(await usdaDetails("9", "KEY", fetchImpl)).toEqual({ portions: [{ label: "1 cup", grams: 240 }], nutrients: { amounts: { iron: 1.4, fiber: 3 } } });
  });
});

describe("Sizing", () => {
  it("nutrients scale with the portion and back to 100 g", () => {
    const cup = applyPortion(soup, { label: "1 cup", grams: 250 });
    expect(cup.nutrients!.amounts).toEqual({ iron: 3.4, sodium: 610 });
    expect(cup.fiber).toBeCloseTo(9.3, 1);
    expect(toBase(cup).nutrients!.amounts).toEqual({ iron: 1.36, sodium: 244 });
  });
  it("a label's sodium scales too", () => {
    const food = manualFood({ name: "Soup", servingLabel: "1 cup (200 g)", calories: 100, protein: 5, sodiumMg: 600, servingGrams: 200 });
    expect(sizeFood(food, 100, "½ cup")!.sodiumMg).toBe(300);
  });
  it("USDA details fill in a food that came without nutrients, such as an older saved one", () => {
    const line = withPortions(newLine("a", usda([])), [{ label: "1 cup", grams: 200 }], { amounts: { iron: 2, fiber: 5 } });
    const sized = sizedLine({ ...line, amount: "100", unit: "g" })!;
    expect(sized.food).toMatchObject({ fiber: 5, nutrients: { amounts: { iron: 2 } } });
    expect(savedFood(line)!.nutrients!.amounts.iron).toBe(4);
  });
});

describe("Logs", () => {
  it("a described meal saves what its foods report, and how much of it that covers", () => {
    const entry = addedMealEntry({ dateKey: DATE, name: "Soup and bun", lines: [{ food: soup, servings: 3 }, { food: plain, servings: 1 }], made: 1, ate: 1 });
    expect(entry.calories).toBe(300);
    expect(entry.nutrients).toEqual({ amounts: { fiber: 11.1, iron: 4.08, sodium: 732 }, partial: { fiber: 0.6, iron: 0.6, sodium: 0.6 } });
    const get = day({ snackLogs: [entry] });
    expect(get("iron")).toMatchObject({ logged: 4.08, partial: true });
    expect(get("iron").coverage).toBeCloseTo(0.6);
    expect(get("fiber").coverage).toBeCloseTo(0.6);
    expect(get("zinc").coverage).toBe(0);
  });
  it("half the pot is half the nutrients", () => {
    expect(addedMealEntry({ dateKey: DATE, name: "x", lines: [{ food: soup, servings: 2 }], made: 2, ate: 1 }).nutrients!.amounts.iron).toBeCloseTo(1.36);
  });
  it("in a planned meal's place, it's counted once and adjusts with the portion", () => {
    const entry = { ...addedMealEntry({ dateKey: DATE, slot: "lunch", name: "Soup", lines: [{ food: soup, servings: 5 }], made: 1, ate: 1 }), slot: "lunch" as const };
    const meal: PlannedMeal = { slot: "lunch", recipe: recipeFromEaten(entry, "lunch"), scale: 1, beverageId: "water" };
    expect(day({ meals: [meal], tracking: { lunch: entry } })("iron")).toMatchObject({ logged: 6.8, planned: 0, partial: false });
    const half = day({ meals: [meal], tracking: { lunch: foodLogForServings(DATE, meal, 0.5) } });
    expect(half("iron").logged).toBeCloseTo(3.4);
    expect(half("fiber").partial).toBe(false);
  });
  it("saved as a recipe, it plans with its nutrients", () => {
    const recipe = recipeFromAddedMeal({ name: "Soup", slot: "lunch", lines: [{ food: { ...soup, name: "Lentil soup, my brand" }, servings: 10 }], made: 2, nextNumber: 1 });
    expect(recipe.nutrients!.amounts.iron).toBeCloseTo(6.8);
    expect(day({ meals: [{ slot: "lunch", recipe, scale: 1, beverageId: "water" }] })("iron").planned).toBeCloseTo(6.8, 0);
  });
  it("another recipe keeps its nutrients after it loses its link", () => {
    const r = recipeLibrary.find((x) => !x.tags.includes("packaged") && x.ingredients.length > 3)!;
    const { recipeId: _r, ...rest } = foodLogFromRecipe(DATE, "lunch", r);
    expect(day({ snackLogs: [{ ...rest, source: "manual" }] })("potassium").logged).toBeGreaterThan(50);
  });
  it("snacks: common ones, and again from Recent", () => {
    const banana = commonSnackItems().find((s) => s.key === "common:banana")!;
    const entry = snackLogEntry(DATE, banana, 2);
    expect(entry.nutrients!.amounts.potassium).toBeGreaterThan(800);
    const again = recentSnacks({ [DATE]: [entry] })[0]!;
    expect(again.nutrients!.amounts.potassium).toBeCloseTo(entry.nutrients!.amounts.potassium! / 2, 0);
    expect(foodPart(snackItemFood(again), 1).micros.potassium).toBeCloseTo(again.nutrients!.amounts.potassium!);
  });
  it("quick estimates, a combo included, carry USDA's nutrients", () => {
    for (const id of ["hamburger", "chicken-burrito"]) {
      const e = estimate({ place: "fast_food", main: { id, times: 1 }, size: "regular", sides: [], sauces: [] })!;
      const n = estimateEntry(DATE, undefined, e).nutrients!;
      expect(n.amounts.sodium, id).toBeGreaterThan(100);
      expect(n.partial?.sodium, id).toBeUndefined();
      expect(n.amounts.fiber).toBeCloseTo(e.fiber, 1);
    }
  });
  it("cooking oil has its saturated fat", () => {
    expect(factsOfParts([foodPart(cookingFatLine("tbsp")!.food, 1)])!.amounts.saturatedFat).toBeGreaterThan(1);
  });
  it("a log from before this change still loads, as partial data", () => {
    const old: MealTrackingEntry = { status: "custom", note: "Old", loggedAt: "x", source: "manual", portionMultiplier: 1, calories: 300, protein: 10, carbs: 40, fat: 9, fiber: 0 };
    expect(day({ snackLogs: [old] })("iron")).toMatchObject({ logged: 0, partial: true, status: null });
    expect(recentSnacks({ [DATE]: [old] })[0]).not.toHaveProperty("nutrients");
    expect(snackItemFood(recentSnacks({ [DATE]: [old] })[0]!).fiber).toBeUndefined();
  });
  it("nothing reported: no nutrients field is saved", () => {
    expect(addedMealEntry({ dateKey: DATE, name: "Bun", lines: [{ food: plain, servings: 1 }], made: 1, ate: 1 })).not.toHaveProperty("nutrients");
  });
});
