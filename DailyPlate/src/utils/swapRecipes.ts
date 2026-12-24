/** "Pick a recipe" in Swap: suggestions that fit the meal, and a search of the whole library plus the user's own. */
import type { PlannedMeal, Recipe } from "@/types";
import { isBeverageRecipe, recipeFitsSlot } from "@/utils/generateDayPlan";
import { closestFitRecipes, type RecipeFit } from "@/utils/macroRedistribution";
import { recipeMatchesSearch } from "@/utils/recipeProteinSource";

export const SWAP_SUGGESTIONS = 5;

const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** Every recipe for this meal's slot, by name. All recipes when the slot has none. */
export function recipesForSwap(library: Recipe[], meal: PlannedMeal): Recipe[] {
  const others = library.filter((r) => !isBeverageRecipe(r) && r.id !== meal.recipe.id).sort(byName);
  const pool = others.filter((r) => recipeFitsSlot(r, meal.slot));
  return pool.length > 0 ? pool : others;
}

/** The closest fits for the meal's target, without recipes already on the day or that clash with the user's tastes. */
export function suggestedSwaps(
  library: Recipe[],
  meal: PlannedMeal,
  exclude: Set<string>,
  clashes: (recipe: Recipe) => boolean,
): { recipe: Recipe; fit: RecipeFit }[] {
  const { calories, protein, carbs, fat, fiber } = meal.recipe;
  const target = meal.portion?.target ?? { calories, protein, carbs, fat, fiber: fiber ?? 0 };
  const skip = new Set([...exclude, meal.recipe.id]);
  const ranked = closestFitRecipes(library, meal.slot, target, skip, library.length);
  const out: typeof ranked = [];
  for (const c of ranked) {
    if (clashes(c.recipe)) continue;
    out.push(c);
    if (out.length === SWAP_SUGGESTIONS) break;
  }
  return out;
}

/** Any recipe, for any meal; the ones for this meal come first. */
export function searchSwapRecipes(library: Recipe[], meal: PlannedMeal, query: string): Recipe[] {
  const q = query.trim().toLowerCase();
  const found = library
    .filter((r) => !isBeverageRecipe(r) && r.id !== meal.recipe.id && recipeMatchesSearch(r, q))
    .sort(byName);
  const fits = (r: Recipe) => recipeFitsSlot(r, meal.slot);
  return [...found.filter(fits), ...found.filter((r) => !fits(r))];
}
