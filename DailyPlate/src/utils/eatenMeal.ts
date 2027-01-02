/**
 * L11: a logged meal opened again. Its parts come from the foods saved with the log, so nothing new is saved for it.
 */
import type { LoggedFood, MealTrackingEntry, PlannedMeal } from "@/types";
import { eatenFoods, type AddedLine } from "@/utils/addedMeal";
import { sameFoods } from "@/utils/savedCopy";
import { dishMealName, splitMeal, type Dish } from "@/utils/describedDish";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords } from "@/utils/foodWords";
import { isEatenInstead } from "@/utils/mealActions";
import { mealName } from "@/utils/mealBuilder";
import { splitPlace } from "@/utils/mealPlace";

/** Eaten and logged by its foods, not as a recipe. */
export function isDescribedLog(entry: MealTrackingEntry | undefined, meal?: Pick<PlannedMeal, "recipe">): boolean {
  if (!entry || entry.status === "skipped") return false;
  return (meal != null && isEatenInstead(meal.recipe)) || (entry.source !== "recipe" && !entry.recipeId && entry.calories != null);
}

/** What the logged meal was called: its note, or the meal's own name when it was logged again by servings. */
export const loggedTitle = (entry: MealTrackingEntry, meal?: Pick<PlannedMeal, "recipe">): string =>
  (entry.source !== "recipe" && entry.note?.trim()) || meal?.recipe.name || "Meal";

/** A saved food as one to change: USDA's and packaged foods by their own source, others at what was logged. */
function lineOf(f: LoggedFood): AddedLine {
  const own = (f.source === "off" || (f.source === "usda" && Boolean(f.grams) && /^\d+$/.test(f.sourceId))) && !f.microGaps;
  const amount = `${Math.round(f.amount * 100) / 100} ${f.unit}`;
  const food: FoodItem = {
    id: own ? `${f.source}:${f.sourceId}` : `manual:logged-${f.source}-${f.sourceId}`,
    name: f.name,
    ...(f.brand ? { brand: f.brand } : {}),
    servingLabel: f.grams ? `${amount} (${Math.round(f.grams)} g)` : amount,
    servingGrams: f.grams ?? null,
    calories: f.calories ?? 0,
    protein: f.protein ?? 0,
    carbs: f.carbs,
    fat: f.fat,
    fiber: f.fiber,
    micros: f.micros,
    source: own && f.source !== "recipe" ? f.source : "manual",
    sourceId: f.sourceId,
    ...(own && f.source === "usda" ? { kcalPer100g: ((f.calories ?? 0) * 100) / f.grams! } : {}),
    ...(own ? {} : { microGaps: f.microGaps, foods: [f] }),
  };
  return { food, servings: 1 };
}

/** The whole log as one food, for logs from before their foods were saved. */
export const wholeOf = (name: string, e: MealTrackingEntry): LoggedFood => ({
  name,
  amount: 1,
  unit: "serving",
  source: "manual",
  sourceId: `log-${e.loggedAt}`,
  calories: e.calories ?? 0,
  protein: e.protein ?? 0,
  carbs: e.carbs,
  fat: e.fat,
  fiber: e.fiber,
  micros: e.micros,
  microGaps: e.microGaps,
});

/** called: what the meal's name calls it. group: foods that stay together. dish: the one it's a part of (B6). */
export type KeptFood = { line: AddedLine; group: string; called?: string; dish?: Dish };
/** name: "" when it's the one its foods give, so it follows them as they change. place: where it's from, kept in that name (B6). */
export type ReopenedMeal = { name: string; place?: string; loggedAt: string; title: string; foods: KeptFood[] };

const DISH = /^(.+?) ((?:burrito |poke |taco |grain |breakfast |buddha |power )?(?:bowl|salad|plate)|sandwich|wrap|sub|hoagie|panini|bagel|toast|burger|burrito|quesadilla)$/i;

/** A logged meal and the foods on lines of their own in it, as a list to change. */
export function reopenMeal(entry: MealTrackingEntry, title: string, also: MealTrackingEntry[] = []): ReopenedMeal {
  const own = entry.foods?.length ? entry.foods : [wholeOf(title, entry)];
  const { base, place } = splitPlace(title);
  const said = DISH.exec(base);
  const whole = own.length === 1 ? { whole: true } : {};
  const dish: Dish | undefined = said ? { id: "kept", name: said[2]!, ...whole } : also.length > 0 ? { id: "kept", name: "Meal", ...whole } : undefined;

  const called = new Map<number, string>();
  const labels = said && own.length > 1 ? said[1]!.split(" + ") : [];
  for (const label of labels) {
    const words = foodWords(label);
    const free = own.flatMap((f, i) => (called.has(i) ? [] : [{ i, has: foodWords(f.name) }]));
    const found = free.find((f) => words.every((w) => f.has.includes(w))) ?? free.find((f) => f.has.includes(words.at(-1)!));
    if (found) called.set(found.i, label);
  }
  if (own.length === 1) called.set(0, base);
  const foods: KeptFood[] = [
    ...own.map((f, i) => ({ line: lineOf(f), group: dish ? `kept${i}` : "kept", called: called.get(i), dish })),
    ...also.flatMap((e) => (e.foods?.length ? e.foods : [wholeOf(e.note ?? "Food", e)]).map((f) => ({ line: lineOf(f), group: `line-${e.loggedAt}` }))),
  ];
  return { name: own.length > 1 && givenName(foods, dish) === base ? "" : title, ...(place ? { place } : {}), loggedAt: entry.loggedAt, title, foods };
}

/** L11: whether the meal on screen differs from the one opened: its name, its foods, or the ones on lines of their own. */
export function isEdited(opened: ReopenedMeal, now: { name: string; meal: AddedLine[]; others: AddedLine[] }): boolean {
  const isOwn = (f: KeptFood) => !f.group.startsWith("line-");
  const foods = (lines: AddedLine[]) => eatenFoods(lines, 1, 1);
  const was = (own: boolean) => foods(opened.foods.filter((f) => isOwn(f) === own).map((f) => f.line));
  return now.name !== opened.title || !sameFoods(foods(now.meal), was(true)) || !sameFoods(foods(now.others), was(false));
}

function givenName(foods: KeptFood[], dish: Dish | undefined): string {
  if (!dish) return mealName("", foods.map((f) => f.line));
  const named = foods.map((f) => ({ name: f.called ?? f.line.food.name, group: f.group, batch: 0, dish: f.dish }));
  const split = splitMeal(named);
  return split ? dishMealName(split.meal.map((i) => named[i]!), split.dish) : "";
}
