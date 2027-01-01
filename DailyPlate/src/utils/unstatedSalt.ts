/**
 * N1: salt a recipe uses without an amount ("season with salt", "salt to taste", salted pasta water) counts
 * as about ⅛ tsp per serving (about 290 mg of sodium), listed as an ingredient so it can be seen and changed.
 * Library recipes list it themselves; recipeData.test.ts checks that none is missed.
 */
import type { RecipeIngredient } from "@/types";
import { gramsPerUnit, isSalt } from "@/utils/ingredientNutrition";

export const UNSTATED_SALT: RecipeIngredient = { name: "Salt", quantity: 0.125, unit: "tsp", category: "Spices" };

/** The steps add salt themselves; "unsalted", "no salt" and "salted butter" don't count. */
export function stepsUseSalt(steps: string[]): boolean {
  return steps.some((s) =>
    /\bsalt(ed)?\b/i.test(
      s.replace(/\b(no|without|skip the|low|less)[\s-]+salt\b/gi, " ").replace(/\bsalt[\s-]free\b/gi, " ").replace(/\bsalted (?!(boiling |pasta )?water)/gi, " "),
    ),
  );
}

/** The ingredients with an amount for the salt: a "salt to taste" line gets one, and salt only in the steps is added. */
export function withUnstatedSalt(ingredients: RecipeIngredient[], steps: string[], alreadyListed = false): RecipeIngredient[] {
  const sized = ingredients.map((ing) =>
    isSalt(ing.name) && (!(ing.quantity > 0) || gramsPerUnit(ing.name, ing.unit) == null) ? { ...ing, quantity: UNSTATED_SALT.quantity, unit: UNSTATED_SALT.unit } : ing,
  );
  const listed = alreadyListed || sized.some((ing) => isSalt(ing.name));
  return listed || !stepsUseSalt(steps) ? sized : [...sized, { ...UNSTATED_SALT }];
}
