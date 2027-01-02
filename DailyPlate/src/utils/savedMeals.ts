/**
 * L9: meals saved "For tracking only" (a smoked salmon bagel with cream cheese): offered first when logging, never
 * planned. They're kept with the saved snacks, apart from the recipes that plans, swaps and groceries read, and they
 * sync like any saved snack. A device still on an older version shows one as a saved snack and keeps its foods.
 */
import type { MealSlotId, MealTrackingEntry, Recipe } from "@/types";
import { addedMealEntry, eatenFoods, eatenMicros, linesTotal, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords } from "@/utils/foodWords";
import { splitPlace } from "@/utils/mealPlace";
import type { RecipeCategory } from "@/utils/recipeProteinSource";
import { isRestaurantFood, saysRestaurant } from "@/utils/restaurant";
import type { SavedSnack, SnackItem } from "@/utils/snackItems";

export type SavedMeal = SavedSnack & { meal: NonNullable<SavedSnack["meal"]> };
export type SavedMealInput = { name: string; slot: MealSlotId; lines: AddedLine[] };

export const isSavedMeal = (s: SavedSnack): s is SavedMeal => (s.meal?.lines?.length ?? 0) > 0;

/** The tracking-only meals, newest first. */
export function savedMeals(saved: SavedSnack[]): SavedMeal[] {
  return saved.filter(isSavedMeal).sort((a, b) => b.meal.savedAt.localeCompare(a.meal.savedAt));
}

/** R3: the ones for the highlighted meal on the Recipes screen. */
export const savedMealsIn = (meals: SavedMeal[], category: RecipeCategory): SavedMeal[] =>
  category === "all" ? meals : meals.filter((m) => m.meal.slot.replace(/_\d$/, "") === category);

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** An extra meal is saved with the dinners. */
export const savedMealSlot = (slot: MealSlotId | undefined): MealSlotId => slot ?? "dinner";

export function savedMealFrom({ name, slot, lines }: SavedMealInput, id: string, savedAt: string): SavedMeal {
  const n = linesTotal(lines);
  return {
    id,
    name: name.trim() || "My meal",
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fat: Math.round(n.fat),
    meal: { lines, slot, savedAt },
  };
}

/** Logged as eaten: its foods with their amounts and nutrients. */
export function savedMealEntry(dateKey: string, slot: MealSlotId | undefined, { name, meal }: SavedMeal): MealTrackingEntry {
  return addedMealEntry({ dateKey, slot, name, lines: meal.lines, made: 1, ate: 1 });
}

/** One serving, for Add snack's lists. */
export function savedMealItem({ id, name, meal }: SavedMeal): SnackItem {
  return {
    key: `saved:${id}`,
    name,
    servingLabel: "1 serving",
    nutrition: linesTotal(meal.lines),
    ...eatenMicros(meal.lines, 1, 1),
    foods: eatenFoods(meal.lines, 1, 1),
    servingGrams: null,
    source: "manual",
  };
}

/** "Can be planned": the same foods as a recipe. */
export function savedMealRecipe({ name, meal }: SavedMeal, nextNumber: number): Recipe {
  return recipeFromAddedMeal({ name, slot: meal.slot, lines: meal.lines, made: 1, nextNumber });
}

/** What "Save as a recipe" starts on: tracking only for a bought meal, or when the description or the foods say a restaurant. */
export function tracksByDefault(input: { bought: boolean; name: string; restaurant: boolean; foods: FoodItem[] }): boolean {
  return (
    input.bought ||
    input.restaurant ||
    saysRestaurant(input.name) ||
    input.foods.some((food) => isRestaurantFood(food) || saysRestaurant(`${food.name} ${food.brand ?? ""}`))
  );
}

// ---------- Finding one by what's typed or said ----------

const SMALL_WORDS = /^(and|with|plus|an|the|my|of|on)$/;
const words = (s: string) => foodWords(s).filter((w) => !SMALL_WORDS.test(w));
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where one food ends and the next begins. */
const ENDS = /(^|[,;.\n+&]|\b(?:and|with|plus|then))\s*(?:(?:a|an|the|my)\s+)?$/i;
const BEGINS = /^\s*($|[,;.\n+&]|(?:and|with|plus|then)\b)/i;
/** "I had … for lunch": said around the food, not part of it. */
const SAID = /^\s*(?:i\s+)?(?:just\s+)?(?:had|ate)\s+|\s+(?:today|for\s+(?:breakfast|lunch|dinner|(?:a\s+)?snack))\s*[.!]?\s*$/gi;
const EDGES = /^(?:[\s,;.+&]+|(?:and|with|plus|then)\b)+|(?:[\s,;.+&]+|\b(?:and|with|plus|then))+$/gi;

/**
 * A saved meal named in full in a description, and the rest of it ("… and a coffee" → "a coffee"). Null when the
 * name is part of another food ("chicken salad" for a saved "Salad") or has its own amount ("2 smoked salmon bagels").
 */
export function takeSavedMeal(said: string, meals: SavedMeal[]): { meal: SavedMeal; rest: string } | null {
  const text = said.replace(SAID, "");
  for (const meal of [...meals].sort((a, b) => b.name.length - a.name.length)) {
    const wordsIn = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(escaped).join("[^\\p{L}\\p{N}]+");
    const { base, place } = splitPlace(meal.name);
    // "… sandwich (The Worx)" is also said "… sandwich from The Worx".
    const name = wordsIn(base) + (place ? `[^\\p{L}\\p{N}]+(?:(?:from|at)\\s+)?${wordsIn(place)}` : "");
    if (!name) continue;
    const found = new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])\\)?`, "iu").exec(text);
    if (!found) continue;
    const before = text.slice(0, found.index);
    const after = text.slice(found.index + found[0].length);
    if (!ENDS.test(before) || !BEGINS.test(after)) continue;
    const rest = [before.replace(ENDS, ""), after].map((s) => s.replace(EDGES, "").trim()).filter(Boolean).join(", ");
    return { meal, rest };
  }
  return null;
}

/** Saved meals for what's typed so far: every word starts a word of the name, or the name is in the description. */
export function matchingSavedMeals(text: string, meals: SavedMeal[]): SavedMeal[] {
  const typed = words(text);
  if (typed.length === 0) return [];
  // B6: "The Worx", "a sandwich from The Worx": what's saved from there comes first.
  const isFrom = (m: SavedMeal) => {
    const place = words(splitPlace(m.name).place);
    return place.length > 0 && place.every((w) => typed.includes(w));
  };
  const named = takeSavedMeal(text, meals)?.meal;
  const starts = meals.filter((m) => {
    const name = words(m.name);
    return m !== named && (isFrom(m) || typed.every((w) => name.some((x) => x.startsWith(w))));
  });
  const ordered = [...starts.filter(isFrom), ...starts.filter((m) => !isFrom(m))];
  return named ? [named, ...ordered] : ordered;
}
