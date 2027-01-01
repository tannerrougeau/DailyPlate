/** Oil and butter added to a described meal: the restaurant allowance (F6) and "Cooked with" (L9). */
import { gramsForIngredient, nutritionForGrams, ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";

export const OIL_NOTE =
  "Restaurants usually cook with more oil or butter than a recipe would, so we add about 1 tbsp (120 kcal).";

/** L9: how much oil or butter a home-cooked meal was cooked with. */
export type HomeOil = "none" | "tsp" | "tbsp";
export const HOME_OIL_CHOICES: { id: HomeOil; label: string }[] = [
  { id: "none", label: "None" },
  { id: "tsp", label: "1 tsp" },
  { id: "tbsp", label: "1 tbsp" },
];

export function oilGrams(amount: "tsp" | "tbsp"): number {
  return gramsForIngredient({ name: "Olive oil", quantity: 1, unit: amount }) ?? (amount === "tsp" ? 4.5 : 13.5);
}

/** Oil from ingredients.json: 1 tbsp by default, or 1 tsp. */
export function oilAllowance(amount: "tsp" | "tbsp" = "tbsp"): NutrientVector {
  return nutritionForGrams("Olive oil", oilGrams(amount)) ?? { ...ZERO_NUTRIENTS };
}
