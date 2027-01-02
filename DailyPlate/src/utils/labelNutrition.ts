import type { Recipe } from "@/types";

/** Built-in items that keep label nutrition: packaged snacks and the ready-to-drink shake. */
export const LABEL_NUTRITION_VARIATIONS = new Set(["rtd-packaged"]);

/** F7: a snack made from the foods the user picked; its numbers are those foods' own. */
export const PICKED_SNACK_TAG = "picked-snack";

export function hasLabelNutrition(recipe: Pick<Recipe, "tags">, variationId?: string): boolean {
  return recipe.tags.includes("packaged") || recipe.tags.includes(PICKED_SNACK_TAG) || LABEL_NUTRITION_VARIATIONS.has(variationId ?? "");
}
