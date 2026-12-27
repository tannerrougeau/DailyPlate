/** N1: the nutrients in a planned meal or a recipe, from ingredient data (P1). */
import type { PlannedMeal, Recipe } from "@/types";
import { resolveBeverage } from "@/utils/beverages";
import type { PortionLine } from "@/utils/goalPortions";
import { gramsPerUnit } from "@/utils/ingredientNutrition";
import { hasLabelNutrition } from "@/utils/labelNutrition";
import { mealFoodNutrition, mealPortionLines } from "@/utils/mealPortions";
import { sideLines, sidesNutrition } from "@/utils/mealSides";
import { combineParts, partForGrams, scalePart, type FoodPart } from "@/utils/micros";
import { effectiveVariationId } from "@/utils/recipeDisplay";

const partsOfLines = (lines: PortionLine[]) => lines.map((l) => partForGrams(l.ingredient.name, l.nutritionGrams));
const isPart = (p: FoodPart | null): p is FoodPart => p != null;

/** The food in the user's own serving, without the drink. Calories no ingredient explains report nothing. */
export function mealFoodParts(meal: PlannedMeal): FoodPart[] {
  const extras = [...(meal.sides ?? []), ...(meal.additions ?? [])];
  const sides = partsOfLines(sideLines(extras)).filter(isPart);
  const lines = partsOfLines(mealPortionLines(meal));
  const matched = lines.filter(isPart);
  const incomplete = lines.length === 0 || matched.length < lines.length;
  const { recipe } = meal;
  if (incomplete || hasLabelNutrition(recipe, effectiveVariationId(meal))) {
    const total = mealFoodNutrition(meal).calories - sidesNutrition(extras).calories;
    // Built from searched foods, or something eaten instead: its own nutrients, scaled like its calories.
    if (incomplete && recipe.micros) {
      const own: FoodPart = { kcal: recipe.calories, micros: recipe.micros, ...(recipe.microGaps ? { gaps: recipe.microGaps } : {}) };
      return [scalePart(own, recipe.calories > 0 ? total / recipe.calories : 1), ...sides];
    }
    const rest = total - matched.reduce((a, p) => a + p.kcal, 0);
    if (rest >= 1 || incomplete) return [...matched, ...sides, { kcal: Math.max(1, rest), micros: {} }];
  }
  return [...matched, ...sides];
}

export function drinkParts(meal: PlannedMeal): FoodPart[] {
  const drink = resolveBeverage(meal.beverageId);
  if (!drink.grocery) return [];
  const { name, unit, quantity } = drink.grocery;
  const per = gramsPerUnit(name, unit);
  const part = per != null ? partForGrams(name, per * quantity) : null;
  return [{ kcal: drink.calories, micros: part?.micros ?? {} }];
}

/** Whether a recipe's fiber is a number from data rather than a 0 for "not known". */
export function fiberKnown(recipe: Recipe, fiber: number | undefined): boolean {
  return recipe.micros != null || recipe.ingredients.length > 0 || (fiber ?? 0) > 0;
}

/** What to save with a logged meal: the food at `servings`, and its drink once. */
export function mealLogMicros(meal: PlannedMeal, servings: number, kcal: number, fiber: number | undefined): ReturnType<typeof combineParts> {
  const parts = [...mealFoodParts(meal).map((p) => scalePart(p, servings)), ...drinkParts(meal)];
  if (!fiberKnown(meal.recipe, fiber)) parts.push({ kcal: 0, micros: {}, gaps: { fiber: kcal } });
  return combineParts(parts);
}

/** One serving of a recipe as written. */
export function recipeMicros(recipe: Recipe, variationId: string | undefined, kcal: number, fiber: number | undefined): ReturnType<typeof combineParts> {
  return mealLogMicros({ slot: "snack", recipe, scale: 1, selectedVariationId: variationId }, 1, kcal, fiber);
}
