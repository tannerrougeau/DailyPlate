import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { MealSlotId, PlannedMeal } from "@/types";
import { formatPortionLine, nutritionOfLines } from "@/utils/goalPortions";
import { applyPantryAmounts, buyGrainsDry, groceriesFromMeals, groceryVolumeLabel } from "@/utils/grocery";
import { grainOf, pantryLabel, pouchesToBuy, pouchShare } from "@/utils/grains";
import { grainYield, roundDryGrams } from "@/utils/grainYield";
import { cookedPerMeasured, ingredientCatalog } from "@/utils/ingredientNutrition";
import { mealPortionLines } from "@/utils/mealPortions";
import { splitPantryList } from "@/utils/pantryList";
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

describe("G7: foods sold ready-cooked stay as sold", () => {
  const BOWL = "chicken-burrito-bowl-11//1";

  it("the Burrito Bowl's microwave rice is cooked on its page and on the grocery list, with the same amount", () => {
    const lines = mealPortionLines(mealFor(BOWL));
    const rice = lines.find((l) => /rice/i.test(l.ingredient.name))!;
    expect(formatPortionLine(rice)).toBe("Microwave rice: 155 g cooked (about ⅔ of an 8.8 oz pouch)");
    const list = buyGrainsDry(groceriesFromMeals([mealFor(BOWL)]));
    const row = list.find((i) => /rice/i.test(i.name))!;
    expect(groceryVolumeLabel(row)).toBe("1 × 8.8 oz pouch (about 155 g cooked needed)");
    expect(roundDryGrams(row.quantity)).toBe(rice.grams);
    expect(list.some((i) => i.name === "Rice (dry)")).toBe(false);
    expect(prepTips(lines).some((tip) => tip.id === "weigh-rice")).toBe(false);
  });

  it("the page and the list agree at every size", () => {
    for (const { key, meal } of meals.filter((m) => m.key.startsWith("chicken-burrito"))) {
      const rice = mealPortionLines(meal).find((l) => /rice/i.test(l.ingredient.name))!;
      expect(rice.stateLabel, key).toBe("cooked");
      expect(roundDryGrams(buyGrainsDry(groceriesFromMeals([meal])).find((i) => /rice/i.test(i.name))!.quantity), key).toBe(rice.grams);
    }
  });

  it("plain rice is still dry, and canned beans as sold", () => {
    const show = (key: string, re: RegExp) => formatPortionLine(mealPortionLines(mealFor(key)).find((l) => re.test(l.ingredient.name))!);
    expect(show("beef-broccoli-stir-fry-bowl-with-white-rice-07//1", /rice/i)).toContain("55 g dry");
    expect(show(BOWL, /beans/i)).not.toMatch(/dry|dried/);
  });

  it("shares of a pouch", () => {
    expect([60, 125, 155, 250, 300, 500].map(pouchShare)).toEqual(["¼ of an 8.8 oz pouch", "½ of an 8.8 oz pouch", "⅔ of an 8.8 oz pouch", "one 8.8 oz pouch", "one 8.8 oz pouch", "2 pouches (8.8 oz each)"]);
    expect([155, 250, 470].map(pouchesToBuy)).toEqual(["1 × 8.8 oz pouch", "1 × 8.8 oz pouch", "2 × 8.8 oz pouches"]);
  });

  it("the pantry keeps it as sold too", () => {
    expect(["microwave rice", "precooked quinoa", "rice"].map(pantryLabel)).toEqual(["Microwave rice", "Precooked quinoa", "Rice (dry)"]);
    expect(splitPantryList("2 pouches of microwave rice")).toEqual([{ said: "microwave rice", amount: { quantity: 2, unit: "pouch" } }]);
    const rows = buyGrainsDry(groceriesFromMeals([mealFor(BOWL)]));
    const label = (pantry: Record<string, { quantity: number; unit: string }>) => groceryVolumeLabel(applyPantryAmounts(rows, pantry).find((i) => /rice/i.test(i.name))!);
    expect(label({ "microwave rice": { quantity: 2, unit: "pouch" } })).toBe("About 155 g cooked needed (you have enough)");
    expect(label({ "microwave rice": { quantity: 100, unit: "g" } })).toBe("1 × 8.8 oz pouch (about 55 g cooked to buy, you have 100 g cooked)");
  });
});
