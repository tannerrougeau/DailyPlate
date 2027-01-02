import type { MealSlotId, MealTrackingEntry, Recipe, RecipeMealSlotId } from "@/types";

/** Tag on a one-off recipe that stands for what was eaten instead of the planned meal. */
export const EATEN_INSTEAD_TAG = "eaten-instead";

/**
 * Swap → "Describe what you're having": the plan's slot shows what was eaten. A one-off recipe at the logged
 * amount, with no ingredients, so it adds nothing to groceries and isn't in the library.
 */
export function recipeFromEaten(entry: MealTrackingEntry, slot: MealSlotId): Recipe {
  const recipeSlot: RecipeMealSlotId = slot === "snack_2" || slot === "snack_3" ? "snack" : slot;
  return {
    id: `eaten-${slot}-${entry.loggedAt}`,
    number: 0,
    name: entry.note?.trim() || "Something else",
    cuisine: "Personal",
    tags: [EATEN_INSTEAD_TAG],
    mealSlots: [recipeSlot],
    calories: Math.round(entry.calories ?? 0),
    protein: Math.round(entry.protein ?? 0),
    carbs: Math.round(entry.carbs ?? 0),
    fat: Math.round(entry.fat ?? 0),
    fiber: Math.round(entry.fiber ?? 0),
    ...(entry.micros ? { micros: entry.micros } : {}),
    ...(entry.microGaps ? { microGaps: entry.microGaps } : {}),
    ...(entry.foods ? { foods: entry.foods } : {}),
    prepMinutes: 0,
    cookMinutes: 0,
    servings: 1,
    ingredients: [],
    instructions: [],
  };
}

export function isEatenInstead(recipe: Pick<Recipe, "tags">): boolean {
  return recipe.tags.includes(EATEN_INSTEAD_TAG);
}

export type MealCardActions = {
  ateIt: boolean;
  /** D10: skipped for today, with an undo. */
  skip: boolean;
  swap: boolean;
  /** Inside Swap: change the plan to another recipe. */
  pickRecipe: boolean;
  dislike: boolean;
};

/**
 * Which meal actions show. Logging (Ate it, Skip, and describing in Swap) is for today only: past days
 * never change (D8) and future meals can't be eaten yet, so there Swap only picks a recipe. A locked
 * meal keeps its recipe but can be described. Once a meal is logged the row is done (the circle
 * undoes it). Dislike is about the recipe, so it stays.
 */
export function mealCardActions(input: {
  isToday: boolean;
  isPast: boolean;
  logged: boolean;
  locked: boolean;
  /** A one-off "eaten instead" meal: not a recipe to swap or dislike. */
  eatenInstead?: boolean;
  /** F7: made from the user's picked foods: it can be swapped, but isn't a recipe to dislike. */
  pickedSnack?: boolean;
}): MealCardActions {
  const open = !input.logged;
  const pickRecipe = !input.isPast && open && !input.locked && !input.eatenInstead;
  return {
    ateIt: input.isToday && open,
    skip: input.isToday && open,
    swap: pickRecipe || (input.isToday && open),
    pickRecipe,
    dislike: !input.eatenInstead && !input.pickedSnack,
  };
}
