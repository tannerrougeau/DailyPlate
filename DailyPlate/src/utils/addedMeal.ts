/**
 * L9: "Add meal" on Today, for a meal the user cooks on their own. Logged by ingredients (food
 * search) or a quick estimate (F6, home-cooked). By ingredients it can be saved as a recipe, with
 * nutrition from those ingredients.
 */
import type { MealSlotId, MealTrackingEntry, Recipe, RecipeIngredient } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";

/** One food from search, with how many of its servings went into the pot. */
export type AddedLine = { food: FoodItem; servings: number };

export function linesTotal(lines: AddedLine[]): NutrientVector {
  return lines.reduce<NutrientVector>(
    (a, { food, servings }) => ({
      calories: a.calories + food.calories * servings,
      protein: a.protein + food.protein * servings,
      carbs: a.carbs + (food.carbs ?? 0) * servings,
      fat: a.fat + (food.fat ?? 0) * servings,
      fiber: a.fiber + (food.fiber ?? 0) * servings,
    }),
    { ...ZERO_NUTRIENTS },
  );
}

/** What was eaten: the whole pot ÷ servings it made × servings eaten. */
export function eatenFromPot(lines: AddedLine[], made: number, ate: number): NutrientVector {
  const total = linesTotal(lines);
  const f = made > 0 ? ate / made : 0;
  return {
    calories: total.calories * f,
    protein: total.protein * f,
    carbs: total.carbs * f,
    fat: total.fat * f,
    fiber: total.fiber * f,
  };
}

/** The log entry: on a planned meal's slot (like "ate something else"), or an extra meal on the day. */
export function addedMealEntry(input: {
  dateKey: string;
  slot?: MealSlotId;
  name: string;
  lines: AddedLine[];
  made: number;
  ate: number;
}): MealTrackingEntry {
  const n = eatenFromPot(input.lines, input.made, input.ate);
  const name = input.name.trim() || "Home-cooked meal";
  return {
    status: "custom",
    note: input.ate === 1 ? name : `${name} · ${input.ate} servings`,
    loggedAt: new Date().toISOString(),
    date: input.dateKey,
    ...(input.slot ? { slot: input.slot } : {}),
    source: "manual",
    portionMultiplier: input.ate,
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fat: Math.round(n.fat),
    fiber: Math.round(n.fiber),
  };
}

function ingredientOf({ food, servings }: AddedLine): RecipeIngredient {
  const name = food.brand ? `${food.name} (${food.brand})` : food.name;
  if (food.servingGrams && food.servingGrams > 0) {
    return { name, quantity: Math.round(food.servingGrams * servings), unit: "g", category: "Pantry" };
  }
  return { name, quantity: servings, unit: food.servingLabel || "serving", category: "Pantry" };
}

/**
 * "Save as recipe": the ingredient list makes `made` servings; stored nutrition is per serving and
 * comes from the ingredients as logged (not scaled to a meal target).
 */
export function recipeFromAddedMeal(input: {
  name: string;
  slot: MealSlotId;
  lines: AddedLine[];
  made: number;
  nextNumber: number;
}): Recipe {
  const made = Math.max(1, input.made);
  const per = eatenFromPot(input.lines, made, 1);
  return {
    id: `user-${crypto.randomUUID()}`,
    number: input.nextNumber,
    name: input.name.trim() || "My meal",
    cuisine: "Personal",
    tags: ["personal"],
    mealSlots: [input.slot === "snack_2" || input.slot === "snack_3" ? "snack" : input.slot],
    calories: Math.round(per.calories),
    protein: Math.round(per.protein),
    carbs: Math.round(per.carbs),
    fat: Math.round(per.fat),
    prepMinutes: 15,
    cookMinutes: 20,
    servings: made,
    ingredients: input.lines.map(ingredientOf),
    instructions: [],
    isUserRecipe: true,
  };
}
