/**
 * L9: "Add meal" on Today, for a meal the user cooks on their own. Logged by its foods, it can
 * be saved as a recipe, with nutrition from those foods.
 */
import type { IngredientCategory, IngredientRole, LoggedFood, MealSlotId, MealTrackingEntry, Recipe, RecipeIngredient } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { loggedFoodsOf, scaleLoggedFood, tidyLoggedFood, type FoodAmount } from "@/utils/loggedFoods";
import { combineParts, foodPart, scalePart } from "@/utils/micros";
import { matchIngredient, ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";

/** One food from search, with how many of its servings went into the pot. */
export type AddedLine = FoodAmount;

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

/** N1: the nutrients in what was eaten. */
export function eatenMicros(lines: AddedLine[], made: number, ate: number): ReturnType<typeof combineParts> {
  const f = made > 0 ? ate / made : 0;
  return combineParts(lines.map(({ food, servings }) => scalePart(foodPart(food, servings), f)));
}

/** Each food in what was eaten, for the log. */
export function eatenFoods(lines: AddedLine[], made: number, ate: number): LoggedFood[] {
  const f = made > 0 ? ate / made : 0;
  return lines.flatMap(loggedFoodsOf).map((food) => tidyLoggedFood(scaleLoggedFood(food, f)));
}

/** The log entry: on a planned meal's slot (like "ate something else"), or an extra meal on the day. */
export function addedMealEntry(input: {
  dateKey: string;
  slot?: MealSlotId;
  name: string;
  lines: AddedLine[];
  made: number;
  ate: number;
  /** "scan" when any of the foods were scanned. */
  source?: "manual" | "scan";
}): MealTrackingEntry {
  const n = eatenFromPot(input.lines, input.made, input.ate);
  const name = input.name.trim() || "Home-cooked meal";
  return {
    status: "custom",
    note: input.ate === 1 ? name : `${name} · ${input.ate} servings`,
    loggedAt: new Date().toISOString(),
    date: input.dateKey,
    ...(input.slot ? { slot: input.slot } : {}),
    source: input.source ?? "manual",
    portionMultiplier: input.ate,
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fat: Math.round(n.fat),
    fiber: Math.round(n.fiber),
    ...eatenMicros(input.lines, input.made, input.ate),
    foods: eatenFoods(input.lines, input.made, input.ate),
  };
}

/** Other foods described with a dish (B6), each a log of its own. The times differ, since a log is found by its time. */
export function ownLineEntries(dateKey: string, slot: MealSlotId | undefined, foods: { name: string; lines: AddedLine[] }[], after: string): MealTrackingEntry[] {
  return foods.map(({ name, lines }, i) => ({
    ...addedMealEntry({ dateKey, slot, name, lines, made: 1, ate: 1 }),
    loggedAt: new Date(Date.parse(after) + i + 1).toISOString(),
  }));
}

const FLAVOR = /\b(sauce|vinegar|mustard|ketchup|salsa|spices?|seasoning|salt|pepper, black|herbs?|garlic powder|broth|stock)\b/i;
const DAIRY = /\b(milk|yogurt|cheese|cream|kefir)\b/i;
const GRAIN = /\b(rice|bread|toast|pasta|noodles?|oats?|oatmeal|tortillas?|quinoa|cereal|bagel|flour|couscous|crackers?)\b/i;

/**
 * S1: an ingredient's role from what it's mostly made of, so planning can scale it. Without one it
 * counts as flavor, which is never scaled (S2), while the recipe's calories are.
 */
export function roleOfFood(food: FoodItem): IngredientRole {
  const known = matchIngredient(food.name)?.role;
  if (known) return known;
  if (FLAVOR.test(food.name)) return "flavor";
  const p = food.protein * 4;
  const c = (food.carbs ?? 0) * 4;
  const f = (food.fat ?? 0) * 9;
  const sum = p + c + f;
  if (!(sum > 0)) return "flavor";
  const to100 = food.servingGrams && food.servingGrams > 0 ? 100 / food.servingGrams : null;
  const enoughProtein = to100 == null || food.protein * to100 >= 5;
  if (enoughProtein && p / sum >= 0.25) return "protein";
  if (f / sum >= 0.6) return "fat";
  if (to100 != null && food.calories * to100 < 60 && !DAIRY.test(food.name)) return "vegetable";
  return "carb";
}

export function categoryOfFood(food: FoodItem, role: IngredientRole): IngredientCategory {
  if (DAIRY.test(food.name)) return "Dairy";
  if (role === "protein") return "Protein";
  if (role === "vegetable") return "Produce";
  if (role === "carb" && GRAIN.test(food.name)) return "Grains";
  return "Pantry";
}

function ingredientOf({ food, servings }: AddedLine): RecipeIngredient {
  const name = food.brand ? `${food.name} (${food.brand})` : food.name;
  const role = roleOfFood(food);
  const category = categoryOfFood(food, role);
  if (food.servingGrams && food.servingGrams > 0) {
    return { name, quantity: Math.round(food.servingGrams * servings), unit: "g", category, role };
  }
  return { name, quantity: servings, unit: food.servingLabel || "serving", category, role };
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
    fiber: Math.round(per.fiber),
    ...eatenMicros(input.lines, made, 1),
    foods: eatenFoods(input.lines, made, 1),
    prepMinutes: 15,
    cookMinutes: 20,
    servings: made,
    ingredients: input.lines.map(ingredientOf),
    instructions: [],
    isUserRecipe: true,
  };
}
