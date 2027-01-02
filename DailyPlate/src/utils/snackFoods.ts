/**
 * F7: snacks planned only from foods the user picked ("kiwi, apples, berries"). Each food is kept as one of its usual
 * unit (a kiwi, a cup of strawberries) with its nutrition from search, so planning needs no connection.
 */
import type { IngredientCategory, MealSlotId, PlannedMeal, Recipe, RecipeIngredient } from "@/types";
import type { UserProfile } from "@/types/profile";
import { categoryOfFood, eatenFoods, eatenMicros, linesTotal, roleOfFood, type AddedLine } from "@/utils/addedMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { FIT_KCAL_TOLERANCE } from "@/utils/goalPortions";
import { PICKED_SNACK_TAG } from "@/utils/labelNutrition";
import { isSnackPlanSlot } from "@/utils/planningPrefs";
import { formatPracticalQty } from "@/utils/practicalScaling";

export type SnackFood = {
  /** USDA number, barcode or label ID, without the portion, so picking it again replaces it. */
  id: string;
  /** "Kiwi", "Strawberries". */
  name: string;
  /** "whole", "medium", "cup", "serving" or "g", and how many of it one unit is (1, or 100 g). */
  unit: string;
  each: number;
  /** Amounts go up in these: whole pieces, half cups. */
  step: number;
  /** One unit, with its nutrients. */
  food: FoodItem;
};

/** F7: at most this much of one food in a snack. */
export const MAX_SNACK_UNITS = 2;

/** The foods snacks are planned from, or null for any snack (also while the list is empty). */
export function pickedSnackFoods(profile: Pick<UserProfile, "snackFrom" | "snackFoods"> | null | undefined): SnackFood[] | null {
  if (profile?.snackFrom !== "picked") return null;
  const foods = (profile.snackFoods ?? []).filter((f) => f?.food?.calories > 0 && f.step > 0);
  return foods.length > 0 ? foods : null;
}

export const isPickedSnack = (meal: Pick<PlannedMeal, "pickedSnack" | "slot">): boolean => meal.pickedSnack != null && isSnackPlanSlot(meal.slot);

/** F4: the user chose Keep. A picked snack also carries `kept`, for devices on an older version (see pickedSnackMeal). */
export const isKept = (meal: Pick<PlannedMeal, "kept" | "pickedSnack">): boolean => meal.kept === true && meal.pickedSnack == null;

/** Whose turn it is: the next one each day, and for each snack of a day. */
export function snackTurn(dateKey: string | undefined, slot: MealSlotId, slots: MealSlotId[]): number {
  const snacks = slots.filter(isSnackPlanSlot);
  const day = dateKey ? Math.round(Date.parse(`${dateKey}T00:00:00Z`) / 86_400_000) : 0;
  return day * Math.max(1, snacks.length) + Math.max(0, snacks.indexOf(slot));
}

export type SnackPart = { food: SnackFood; units: number };

const partsKcal = (parts: SnackPart[]) => parts.reduce((a, p) => a + p.food.food.calories * p.units, 0);

function amountsOf(food: SnackFood): number[] {
  const out: number[] = [];
  for (let n = food.step; n <= MAX_SNACK_UNITS + 1e-9; n += food.step) out.push(n);
  return out;
}

/** The amounts of one food, or of two together, closest to the snack's share. One food wins a tie. */
function closest(a: SnackFood, b: SnackFood | undefined, kcal: number): SnackPart[] {
  const options: SnackPart[][] = amountsOf(a).map((units) => [{ food: a, units }]);
  if (b) for (const [first] of [...options]) for (const units of amountsOf(b)) options.push([first!, { food: b, units }]);
  return options.reduce((best, o) => (Math.abs(partsKcal(o) - kcal) < Math.abs(partsKcal(best) - kcal) - 1e-9 ? o : best));
}

/**
 * The snack for a turn: the foods take turns to lead, and the second food changes each time around. When that pair can't
 * come within F1 of the share, the lead food goes with the one that comes closest.
 */
export function snackForTurn(foods: SnackFood[], turn: number, kcal: number): SnackPart[] {
  const n = foods.length;
  const at = ((turn % n) + n) % n;
  const lead = foods[at]!;
  const others = foods.slice(at + 1).concat(foods.slice(0, at));
  if (others.length === 0) return closest(lead, undefined, kcal);
  const round = ((Math.floor(turn / n) % others.length) + others.length) % others.length;
  const inOrder = others.slice(round).concat(others.slice(0, round));
  const off = (parts: SnackPart[]) => Math.abs(partsKcal(parts) - kcal);
  const first = closest(lead, inOrder[0], kcal);
  if (off(first) <= FIT_KCAL_TOLERANCE) return first;
  return inOrder.slice(1).reduce((best, other) => {
    const next = closest(lead, other, kcal);
    return off(next) < off(best) - 1e-9 ? next : best;
  }, first);
}

function plural(name: string): string {
  if (/s$/i.test(name)) return name;
  if (/(ch|sh|x)$/i.test(name)) return `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

/** "2 kiwis", "1½ cups strawberries", "1 String cheese". */
function partText({ name, unit, quantity }: RecipeIngredient): string {
  const n = formatPracticalQty(quantity);
  const word = /^[A-Z][a-z]*( [a-z]+)*$/.test(name) ? name.toLowerCase() : name;
  if (unit === "whole" || unit === "medium") return `${n} ${quantity > 1 ? plural(word) : word}`;
  if (unit === "serving") return `${n} × ${name}`;
  if (unit === "g") return `${n} g ${word}`;
  return `${n} ${quantity > 1 ? plural(unit) : unit} ${word}`;
}

/** "2 kiwis + 1 apple". */
export const pickedSnackText = (recipe: Pick<Recipe, "ingredients">): string => recipe.ingredients.map(partText).join(" + ");

/** "1 piece", "1 medium", "1 cup", "100 g". */
export const snackUnitText = (f: Pick<SnackFood, "unit" | "each">): string => `${f.each} ${f.unit === "whole" ? "piece" : f.unit}`;

const PRODUCE = /\b(berr(y|ies)|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|fruit|kiwi|apple|banana|grapes?|orange|clementine|pear|peach|melon|carrots?|celery)\b/i;
function categoryOf(food: FoodItem): IngredientCategory {
  const known = categoryOfFood(food, roleOfFood(food));
  if (known !== "Pantry" || food.brand) return known;
  return /\braw\b/i.test(food.name) || PRODUCE.test(food.name) ? "Produce" : known;
}

/** One-off recipe at these amounts. Its ID has the foods and amounts, so a change of either is a change of the plan. */
function snackRecipe(parts: SnackPart[]): Recipe {
  const lines: AddedLine[] = parts.map(({ food: f, units }) => ({ food: f.food, servings: units, amount: f.each * units, unit: f.unit }));
  const n = linesTotal(lines);
  return {
    id: `${PICKED_SNACK_TAG}-${parts.map((p) => `${p.food.food.id}x${p.units}`).join("+")}`,
    number: 0,
    name: parts.map((p) => p.food.name).join(" + "),
    cuisine: "Personal",
    tags: [PICKED_SNACK_TAG],
    mealSlots: ["snack"],
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fat: Math.round(n.fat),
    fiber: Math.round(n.fiber),
    ...eatenMicros(lines, 1, 1),
    foods: eatenFoods(lines, 1, 1),
    prepMinutes: 0,
    cookMinutes: 0,
    servings: 1,
    ingredients: parts.map(({ food: f, units }) => ({
      name: f.name,
      quantity: f.each * units,
      unit: f.unit,
      category: categoryOf(f.food),
      role: "carb",
    })),
    instructions: [],
  };
}

/**
 * The planned meal for a picked snack. `kept` and a portion at its own nutrition make a device on an older version count
 * it as a fixed meal: shown, logged and bought as it is, and never re-sized or paired with something else there.
 */
export function pickedSnackMeal(slot: MealSlotId, foods: SnackFood[], turn: number, kcal: number, before?: PlannedMeal): PlannedMeal {
  const made = snackRecipe(snackForTurn(foods, turn, kcal));
  const recipe = before?.recipe.id === made.id ? before.recipe : made;
  const { calories, protein, carbs, fat, fiber } = recipe;
  return {
    slot,
    recipe,
    scale: 1,
    beverageId: before?.beverageId,
    ...(before?.additions ? { additions: before.additions } : {}),
    ...(before?.daySize ? { daySize: before.daySize } : {}),
    kept: true,
    pickedSnack: { turn },
    portion: {
      multipliers: { protein: 1, carb: 1, fat: 1, vegetable: 1 },
      target: { calories, protein, carbs, fat, fiber },
      kcalGap: 0,
      fits: true,
    },
  };
}
