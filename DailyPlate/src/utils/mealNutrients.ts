/** N1: the nutrients in a planned meal or a recipe, from ingredient data (P1). */
import type { LoggedFood, PlannedMeal, Recipe, RecipeIngredient } from "@/types";
import { resolveBeverage } from "@/utils/beverages";
import type { PortionLine } from "@/utils/goalPortions";
import { gramsForIngredient, gramsPerUnit, nutritionForGrams } from "@/utils/ingredientNutrition";
import { hasLabelNutrition, PICKED_SNACK_TAG } from "@/utils/labelNutrition";
import { mealFoodNutrition, mealPortionLines } from "@/utils/mealPortions";
import { sideLines, sidesNutrition } from "@/utils/mealSides";
import { partFields, scaleLoggedFood, tidyLoggedFood } from "@/utils/loggedFoods";
import { combineParts, fdcIdOf, partForGrams, scalePart, type FoodPart } from "@/utils/micros";
import { effectiveVariationId, resolveRecipeIngredients } from "@/utils/recipeDisplay";

const partsOfLines = (lines: PortionLine[]) => lines.map((l) => partForGrams(l.ingredient.name, l.nutritionGrams));
const isPart = (p: FoodPart | null): p is FoodPart => p != null;

/** The food in the user's own serving, without the drink. Calories no ingredient explains report nothing. */
export function mealFoodParts(meal: PlannedMeal): FoodPart[] {
  const extras = [...(meal.sides ?? []), ...(meal.additions ?? [])];
  const sides = partsOfLines(sideLines(extras)).filter(isPart);
  const lines = partsOfLines(mealPortionLines(meal));
  const matched = lines.filter(isPart);
  const { recipe } = meal;
  // F7: a picked snack has its foods' own nutrients, also when a name is in the ingredient data.
  const incomplete = lines.length === 0 || matched.length < lines.length || recipe.tags.includes(PICKED_SNACK_TAG);
  if (incomplete || hasLabelNutrition(recipe, effectiveVariationId(meal))) {
    const total = mealFoodNutrition(meal).calories - sidesNutrition(extras).calories;
    // Built from searched foods, or something eaten instead: its own nutrients, scaled like its calories.
    if (incomplete && recipe.micros) {
      const own: FoodPart = { kcal: recipe.calories, micros: recipe.micros, ...(recipe.microGaps ? { gaps: recipe.microGaps } : {}) };
      return [scalePart(own, recipe.calories > 0 ? total / recipe.calories : 1), ...sides];
    }
    if (recipe.tags.includes(PICKED_SNACK_TAG)) return [...sides, { kcal: Math.max(1, total), micros: {} }];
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

/** A stored ingredient at a gram amount; without a match, its name and amount only. */
function ingredientFood(name: string, amount: number, unit: string, grams: number | null, recipeId: string): LoggedFood {
  const n = grams != null ? nutritionForGrams(name, grams) : null;
  const fdcId = fdcIdOf(name);
  if (!n || grams == null) return { name, amount, unit, source: "recipe", sourceId: recipeId };
  return { name, amount, unit, grams, source: fdcId ? "usda" : "recipe", sourceId: String(fdcId ?? recipeId), ...n, micros: partForGrams(name, grams)?.micros };
}

/** The separate foods in the user's own serving, without the drink (same rules as mealFoodParts). */
function mealFoods(meal: PlannedMeal): LoggedFood[] {
  const { recipe } = meal;
  const of = (l: PortionLine) => ingredientFood(l.ingredient.name, l.ingredient.quantity, l.ingredient.unit, l.nutritionGrams, recipe.id);
  const extras = [...(meal.sides ?? []), ...(meal.additions ?? [])];
  const sides = sideLines(extras).map(of);
  const lines = mealPortionLines(meal);
  const incomplete = lines.length === 0 || lines.some((l) => partForGrams(l.ingredient.name, l.nutritionGrams) == null) || recipe.tags.includes(PICKED_SNACK_TAG);
  const label = hasLabelNutrition(recipe, effectiveVariationId(meal));
  if (!incomplete && !label) return [...lines.map(of), ...sides];
  const all = mealFoodNutrition(meal);
  const extra = sidesNutrition(extras);
  const calories = all.calories - extra.calories;
  if (incomplete && recipe.foods?.length) {
    const times = recipe.calories > 0 ? calories / recipe.calories : 1;
    return [...recipe.foods.map((f) => scaleLoggedFood(f, times)), ...sides];
  }
  // A package or a recipe's own numbers: one food, whose ingredients don't add up to it.
  const parts = combineParts(mealFoodParts({ ...meal, sides: undefined, additions: undefined }));
  const own: LoggedFood = {
    name: recipe.name,
    amount: recipe.calories > 0 ? calories / recipe.calories : 1,
    unit: "serving",
    source: "recipe",
    sourceId: recipe.id,
    calories,
    protein: all.protein - extra.protein,
    carbs: all.carbs - extra.carbs,
    fat: all.fat - extra.fat,
    fiber: fiberKnown(recipe, all.fiber - extra.fiber) ? all.fiber - extra.fiber : undefined,
    ...partFields({ micros: parts.micros, gaps: parts.microGaps }),
  };
  return [own, ...sides];
}

function drinkFoods(meal: PlannedMeal): LoggedFood[] {
  const drink = resolveBeverage(meal.beverageId);
  if (!drink.grocery) return [];
  const { name, unit, quantity } = drink.grocery;
  const per = gramsPerUnit(name, unit);
  const { calories, protein, carbs, fat, fiber } = drink;
  return [{ ...ingredientFood(name, quantity, unit, per != null ? per * quantity : null, drink.id), calories, protein, carbs, fat, fiber }];
}

/** Each food in a logged meal: the food at `servings`, and its drink once. */
export function mealLogFoods(meal: PlannedMeal, servings: number): LoggedFood[] {
  return [...mealFoods(meal).map((f) => scaleLoggedFood(f, servings)), ...drinkFoods(meal)].map(tidyLoggedFood);
}

/**
 * A recipe's ingredients with their exact weights, as its calories are counted (a planned portion is rounded for
 * cooking instead). Null for a label's or stored numbers, or when an ingredient isn't matched.
 */
function asWritten(recipe: Recipe, variationId: string | undefined): { i: RecipeIngredient; grams: number; part: FoodPart }[] | null {
  if (hasLabelNutrition(recipe, variationId)) return null;
  const all = resolveRecipeIngredients(recipe, variationId).map((i) => {
    const grams = gramsForIngredient(i);
    return { i, grams, part: partForGrams(i.name, grams) };
  });
  const known = all.filter((x): x is { i: RecipeIngredient; grams: number; part: FoodPart } => x.grams != null && x.part != null);
  return known.length > 0 && known.length === all.length ? known : null;
}

/** Each food in one serving of a recipe as written. */
export function recipeLogFoods(recipe: Recipe, variationId: string | undefined): LoggedFood[] {
  const exact = asWritten(recipe, variationId);
  if (exact) return exact.map(({ i, grams }) => tidyLoggedFood(ingredientFood(i.name, i.quantity, i.unit, grams, recipe.id)));
  return mealLogFoods({ slot: "snack", recipe, scale: 1, selectedVariationId: variationId }, 1);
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
  const exact = asWritten(recipe, variationId);
  if (exact) return combineParts(exact.map((x) => x.part));
  return mealLogMicros({ slot: "snack", recipe, scale: 1, selectedVariationId: variationId }, 1, kcal, fiber);
}
