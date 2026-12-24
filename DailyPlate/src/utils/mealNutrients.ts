import type { PlannedMeal } from "@/types";
import { resolveBeverage } from "@/utils/beverages";
import type { PortionLine } from "@/utils/goalPortions";
import { gramsPerUnit } from "@/utils/ingredientNutrition";
import { hasLabelNutrition } from "@/utils/labelNutrition";
import { mealFoodNutrition, mealPortionLines } from "@/utils/mealPortions";
import { sideLines, sidesNutrition } from "@/utils/mealSides";
import { ingredientPart, partOfFacts, type FoodPart } from "@/utils/nutrientFacts";
import { effectiveVariationId } from "@/utils/recipeDisplay";

const isPart = (p: FoodPart | null): p is FoodPart => p != null;
const partsOfLines = (lines: PortionLine[]) => lines.map((l) => ingredientPart(l.ingredient.name, l.nutritionGrams));

/**
 * The food in the user's own serving, without the drink. A recipe with foods that aren't stored ingredients
 * uses the nutrients saved with it; calories nothing explains report nothing.
 */
export function mealFoodParts(meal: PlannedMeal): FoodPart[] {
  const extras = [...(meal.sides ?? []), ...(meal.additions ?? [])];
  const extraParts = partsOfLines(sideLines(extras)).filter(isPart);
  const lines = partsOfLines(mealPortionLines(meal));
  const matched = lines.filter(isPart);
  const incomplete = lines.length === 0 || matched.length < lines.length;
  if (!incomplete && !hasLabelNutrition(meal.recipe, effectiveVariationId(meal))) return [...matched, ...extraParts];
  const total = mealFoodNutrition(meal).calories - sidesNutrition(extras).calories;
  const { nutrients, calories } = meal.recipe;
  if (incomplete && nutrients) return [partOfFacts(total, nutrients, calories > 0 ? total / calories : 1), ...extraParts];
  const rest = total - matched.reduce((a, p) => a + p.kcal, 0);
  const unknown: FoodPart[] = rest >= 1 || incomplete ? [{ kcal: Math.max(1, rest), micros: {} }] : [];
  return [...matched, ...extraParts, ...unknown];
}

export function drinkParts(meal: PlannedMeal): FoodPart[] {
  const drink = resolveBeverage(meal.beverageId);
  if (!drink.grocery) return [];
  const { name, unit, quantity } = drink.grocery;
  const per = gramsPerUnit(name, unit);
  const part = per != null ? ingredientPart(name, per * quantity) : null;
  return [{ kcal: drink.calories, micros: part?.micros ?? {} }];
}
