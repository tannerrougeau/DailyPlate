import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { MealSlotId, PlannedMeal } from "@/types";
import { nutritionOfLines } from "@/utils/goalPortions";
import { buyGrainsDry, groceriesFromMeals } from "@/utils/grocery";
import { grainOf } from "@/utils/grains";
import { grainYield, roundDryGrams } from "@/utils/grainYield";
import { cookedPerMeasured, ingredientCatalog } from "@/utils/ingredientNutrition";
import { mealPortionLines } from "@/utils/mealPortions";
import { prepTips } from "@/utils/prepSteps";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import before from "./grainMealNutrition.json";

/** "recipe/version/scale" */
const mealFor = (key: string): PlannedMeal => {
  const [id, version, scale] = key.split("/");
  const recipe = recipeLibrary.find((r) => r.id === id)!;
  return { ...createPlannedMeal(recipe.mealSlots[0] as MealSlotId, recipe, { scale: Number(scale) }), ...(version ? { variationId: version, selectedVariationId: version } : {}) } as PlannedMeal;
};
const meals = Object.keys(before).map((key) => ({ key, meal: mealFor(key) }));

describe("G7: one yield for recipe pages and the grocery list", () => {
  it("the same cooked amount gives the same dry amount on both", () => {
    let compared = 0;
    for (const { key, meal } of meals) {
      const line = mealPortionLines(meal).find((l) => grainOf(l.ingredient.name)?.cooked && !grainOf(l.ingredient.name)!.pouch);
      if (!line) continue;
      const row = buyGrainsDry(groceriesFromMeals([meal])).find((i) => i.name === "Rice (dry)")!;
      expect(roundDryGrams(row.quantity), key).toBe(line.grams);
      compared++;
    }
    expect(compared).toBeGreaterThan(20);
  });

  it("no meal's nutrition changed", () => {
    for (const { key, meal } of meals) {
      const n = nutritionOfLines(mealPortionLines(meal))!;
      const was = before[key as keyof typeof before];
      [n.calories, n.protein, n.carbs, n.fat, n.fiber].forEach((v, i) => expect(v, key).toBeCloseTo(was[i]!, 1));
    }
  });

  it("rice, pasta and protein pasta read their yield from USDA's entries, and nothing has its own", () => {
    expect(cookedPerMeasured("Cooked rice")).toBe(grainYield("rice"));
    expect(cookedPerMeasured("Orzo (dry)")).toBe(grainYield("pasta"));
    expect(cookedPerMeasured("Protein pasta (dry)")).toBe(grainYield("pasta"));
    for (const food of ingredientCatalog()) expect(food.yield?.cookedPerRaw ?? 1, food.id).toBeLessThanOrEqual(1);
    const files = readdirSync(new URL("../", import.meta.url)).filter((f) => f.endsWith(".ts"));
    for (const f of files) expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f).not.toMatch(/[*/] ?2\.6\b|2\.6 ?×|cookedPerDry/);
  });

  it("the weigh-it-dry tips use it too", () => {
    const tip = (id: string, key: string) => prepTips(mealPortionLines(mealFor(key))).find((t) => t.id === id)?.detail;
    expect(tip("weigh-rice", "beef-broccoli-stir-fry-bowl-with-white-rice-07//1")).toMatch(/^Weigh 55 g of dry rice before cooking\. It cooks to about 155 g;/);
  });
});
