/**
 * B6: the saved meal a logged one goes by, and whether the log has changed since. Found by name and compared by foods, so
 * nothing extra is saved. The saved copy changes only through updateSavedCopy, after the user says so.
 */
import type { LoggedFood, MealTrackingEntry, Recipe } from "@/types";
import { eatenFoods, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { splitPlace } from "@/utils/mealPlace";
import { sameName, savedMeals, type SavedMeal, type SavedMealInput } from "@/utils/savedMeals";
import type { SavedSnack } from "@/utils/snackItems";

export type SavedCopy = { kind: "tracking"; meal: SavedMeal } | { kind: "recipe"; meal: Recipe };
/** same: it has the log's foods and amounts. */
export type FoundCopy = { copy: SavedCopy; same: boolean };
type Logged = Pick<MealTrackingEntry, "foods" | "calories" | "protein"> & { loggedAt?: string };

const near = (a: number | undefined, b: number | undefined, by: number) => Math.abs((a ?? 0) - (b ?? 0)) <= by;
const sameFood = (a: LoggedFood, b: LoggedFood) =>
  sameName(a.name, b.name) && near(a.calories, b.calories, 0.6) && near(a.protein, b.protein, 0.6) && (a.grams == null || b.grams == null || near(a.grams, b.grams, 0.6));

/** The same foods in the same amounts, in any order. */
export function sameFoods(a: LoggedFood[], b: LoggedFood[]): boolean {
  const left = [...b];
  return (
    a.length === b.length &&
    a.every((f) => {
      const at = left.findIndex((x) => sameFood(f, x));
      if (at >= 0) left.splice(at, 1);
      return at >= 0;
    })
  );
}

function isSame(log: Logged, copy: SavedCopy): boolean {
  const foods = copy.kind === "tracking" ? eatenFoods(copy.meal.meal.lines, 1, 1) : copy.meal.foods;
  // Older logs and recipes have totals only.
  if (!log.foods?.length || !foods?.length) return near(log.calories, copy.meal.calories, 1) && near(log.protein, copy.meal.protein, 1);
  return sameFoods(log.foods, foods);
}

export function findSavedCopy(name: string, log: Logged, saved: SavedSnack[], recipes: Recipe[]): FoundCopy | null {
  const meals = savedMeals(saved);
  const found = (copy: SavedCopy): FoundCopy => ({ copy, same: isSame(log, copy) });
  const named = [
    ...meals.filter((m) => sameName(m.name, name)).map((meal) => found({ kind: "tracking", meal })),
    ...recipes.filter((r) => sameName(r.name, name)).map((meal) => found({ kind: "recipe", meal })),
  ];
  if (named.length > 0) return named.find((f) => f.same) ?? named[0]!;
  if (!log.loggedAt || splitPlace(name).place) return null;
  // Saved from its card as "… (The Worx)", while the log keeps its own name.
  const placed = meals.filter((m) => splitPlace(m.name).place && sameName(splitPlace(m.name).base, name)).map((meal) => ({ ...found({ kind: "tracking", meal }), at: meal.meal.savedAt }));
  const hit = placed.find((f) => f.same) ?? placed.find((f) => f.at >= log.loggedAt!);
  return hit ? { copy: hit.copy, same: hit.same } : null;
}

/** "Update": the saved meal keeps its name and what it's saved as, with the log's foods and amounts. */
export function updateSavedCopy(
  copy: SavedCopy,
  lines: AddedLine[],
  store: { saveTrackingMeal: (meal: SavedMealInput) => unknown; addUserRecipe: (recipe: Recipe) => void },
): void {
  if (copy.kind === "tracking") {
    store.saveTrackingMeal({ name: copy.meal.name, slot: copy.meal.meal.slot, lines });
    return;
  }
  const { micros: _m, microGaps: _g, foods: _f, ...old } = copy.meal;
  const { calories, protein, carbs, fat, fiber, micros, microGaps, foods, servings, ingredients } = recipeFromAddedMeal({ name: old.name, slot: old.mealSlots[0] ?? "dinner", lines, made: 1, nextNumber: old.number });
  store.addUserRecipe({ ...old, calories, protein, carbs, fat, fiber, micros, ...(microGaps ? { microGaps } : {}), foods, servings, ingredients });
}

