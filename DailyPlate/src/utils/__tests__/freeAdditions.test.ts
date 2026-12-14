import { describe, expect, it } from "vitest";
import type { DailyTargets, PlannedMeal, RecipeIngredient } from "@/types";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { isPackagedRecipe, mealFoodNutrition, sizeMealToTarget } from "@/utils/mealPortions";
import { macrosForMeal } from "@/utils/mealTracking";
import { groceriesFromMeals } from "@/utils/grocery";
import {
  ADDITION_OPTIONS,
  FREE_ADDITION_KCAL,
  additionsNutrition,
  additionsSizingExtra,
  isFreeAddition,
} from "@/utils/freeAdditions";

const item = (id: string): RecipeIngredient => ({ ...ADDITION_OPTIONS.find((o) => o.id === id)!.item });
const kcalOf = (items: RecipeIngredient[]) => additionsNutrition(items).calories;
const target: DailyTargets = { calories: 650, protein: 45, carbs: 70, fat: 20, fiber: 8 };

function dinner(additions?: RecipeIngredient[]): PlannedMeal {
  const recipe = recipeLibrary.find((r) => r.mealSlots.includes("dinner") && r.ingredients.length >= 4 && !isPackagedRecipe(r))!;
  const meal = { ...createPlannedMeal("dinner", recipe), additions };
  return sizeMealToTarget(meal, target);
}

describe("S9: free additions", () => {
  it("free vs not free", () => {
    for (const id of ["pepper", "broccoli", "berries", "salsa", "lime", "soy", "apple", "spinach", "tomatoes", "parsley", "oregano", "hot-sauce", "mustard"]) expect(isFreeAddition(item(id).name)).toBe(true);
    for (const id of ["olive-oil", "butter", "teriyaki", "honey"]) expect(isFreeAddition(item(id).name)).toBe(false);
    for (const n of ["Ranch dressing", "Creamy Caesar dressing", "BBQ sauce", "Ketchup"]) expect(isFreeAddition(n)).toBe(false);
  });

  it("every option has nutrition from ingredients.json (P1)", () => {
    for (const o of ADDITION_OPTIONS) expect(kcalOf([o.item])).toBeGreaterThan(0);
  });

  it("free additions under ~100 kcal: same portion and fit, but counted in totals", () => {
    const adds = [item("pepper"), item("salsa"), item("berries")];
    const k = kcalOf(adds);
    expect(k).toBeGreaterThan(20);
    expect(k).toBeLessThanOrEqual(FREE_ADDITION_KCAL);
    expect(additionsSizingExtra(adds).calories).toBe(0);
    const plain = dinner();
    const withAdds = dinner(adds);
    expect(withAdds.portion?.multipliers).toEqual(plain.portion?.multipliers);
    expect(withAdds.portion?.fits).toBe(plain.portion?.fits);
    expect(mealFoodNutrition(withAdds).calories).toBeCloseTo(mealFoodNutrition(plain).calories + k, 0);
    expect(macrosForMeal(withAdds).calories).toBeCloseTo(macrosForMeal(plain).calories + k, 0);
  });

  it("free additions past ~100 kcal: only the part past 100 re-sizes the meal", () => {
    const adds = [item("banana"), item("apple"), item("berries")];
    const k = kcalOf(adds);
    expect(k).toBeGreaterThan(FREE_ADDITION_KCAL);
    expect(additionsSizingExtra(adds).calories).toBeCloseTo(k - FREE_ADDITION_KCAL, 5);
    const plain = dinner();
    const withAdds = dinner(adds);
    expect(mealFoodNutrition(withAdds).calories).toBeLessThan(mealFoodNutrition(plain).calories + k);
  });

  it("oil isn't free: a tablespoon re-sizes the meal", () => {
    const oil = [item("olive-oil")];
    expect(kcalOf(oil)).toBeGreaterThan(100);
    expect(additionsSizingExtra(oil).calories).toBeCloseTo(kcalOf(oil), 5);
    const plain = dinner();
    const withOil = dinner(oil);
    expect(withOil.portion?.multipliers).not.toEqual(plain.portion?.multipliers);
    // The day still counts the oil: the meal's total stays near its target, not 120 kcal over.
    expect(Math.abs(mealFoodNutrition(withOil).calories - mealFoodNutrition(plain).calories)).toBeLessThan(kcalOf(oil));
  });

  it("additions go on the grocery list", () => {
    const qty = (meals: PlannedMeal[]) =>
      groceriesFromMeals(meals, 1)
        .filter((g) => /berr/i.test(g.name))
        .reduce((a, g) => a + g.quantity, 0);
    expect(qty([dinner([item("berries")])])).toBeGreaterThan(qty([dinner()]));
  });
});
