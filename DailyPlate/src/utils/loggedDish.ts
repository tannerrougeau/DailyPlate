/**
 * B6: foods logged in one meal as separate entries that make a sandwich (a bread and B3's fillings) show as one made
 * meal. Only how the meal is shown: the logs stay as they are until the user changes the meal.
 */
import type { LoggedFood, MealTrackingEntry, PlannedMeal } from "@/types";
import { dishMealName, foodOf, isSideDish, isUsualPart, isWholeDish, type Dish } from "@/utils/describedDish";
import { partKind } from "@/utils/dishParts";
import { isDescribedLog, loggedTitle, wholeOf } from "@/utils/eatenMeal";
import { shortName } from "@/utils/foodName";
import { isEatenInstead } from "@/utils/mealActions";
import { isMealLine, linesOfMeal } from "@/utils/mealLines";
import { splitPlace, withPlace } from "@/utils/mealPlace";
import { combineParts } from "@/utils/micros";
import { sameName } from "@/utils/savedMeals";

/** What to show for a log: the meal, and the other foods on lines of their own. */
export type ShownLog = { entry: MealTrackingEntry; lines: MealTrackingEntry[] };

const BREAD = /\b(breads?|toast|buns?|rolls?|bagels?|tortillas?|wraps?|baguettes?|ciabattas?|focaccia|croissants?|brioche|pitas?|naan|sourdough|hoagie)\b/i;
const NOT_BREAD = /\b(french toast|(garlic|banana|zucchini|pumpkin|monkey|corn) ?bread|bread(crumbs?| (crumbs?|pudding|sticks?|stuffing))|(sushi|egg|spring|summer|cinnamon|california|sweet|tootsie|fruit) rolls?|chips?|crackers?|croutons?|soup|corn tortillas?|taco)\b/i;
/** Had on a breakfast plate with toast as often as in a sandwich, so they don't make one by themselves. */
const ALONGSIDE = /\b(bacon|sausages?|jelly|jam|oil|margarine)$|(?<!\b(peanut|almond|cashew) )butter$/i;
const DELI = /\b(deli|luncheon|ham|salami|pastrami|bologna|mortadella|pepperoni|prosciutto|corned beef|smoked salmon|salmon, smoked|lox)\b/i;
/** With these, cooked meat and a roll are a plate. */
const PLATE = /\b(potato(es)?|broccoli|cauliflower|asparagus|green beans|beans|peas|corn|carrots?|brussels sprouts|eggs?)\b/i;

/** What the food is called in the meal's name: "Turkey, prepackaged or deli, luncheon meat" → "deli turkey". */
function partName(entry: string): string {
  const [first = "", second = ""] = entry.split(",").map((s) => s.trim());
  if (/^cheese$/i.test(first) && second) return `${second} cheese`;
  if (/^avocados?$/i.test(first)) return "avocado";
  const food = foodOf(entry);
  if (/salmon/i.test(food) && /\bsmoked\b/i.test(entry)) return "smoked salmon";
  if (/^(turkey|chicken|roast beef|beef)( breast)?$/i.test(food) && /\b(deli|luncheon)\b/i.test(entry)) return `deli ${food.toLowerCase()}`;
  return food !== first ? food : shortName(entry).split(",")[0]!.trim();
}

/** Days before this showed their foods separately, and past days don't change (D8). */
const GROUP_FROM = "2027-01-01";

const SANDWICH: Dish = { id: "logged", name: "Sandwich" };
const isBread = (name: string) => {
  const first = name.split(",")[0]!;
  return BREAD.test(first) && !NOT_BREAD.test(first) && !isWholeDish(first.replace(/\bwraps?$/i, ""));
};
const inSandwich = (name: string) => isBread(name) || isUsualPart(partName(name), SANDWICH) || /\boil$/i.test(partName(name));

/** The sandwich these foods make, or null. */
function sandwichOf(foods: LoggedFood[]): Dish | null {
  const bread = foods.find((f) => isBread(f.name));
  if (!bread || foods.some((f) => !isBread(f.name) && isWholeDish(partName(f.name)))) return null;
  const fillings = foods.filter((f) => !isBread(f.name) && inSandwich(f.name)).map((f) => partName(f.name));
  if (!fillings.some((n) => !ALONGSIDE.test(n) && partKind(n) !== "sauce")) return null;
  const plate = foods.some((f) => {
    const name = partName(f.name);
    return !inSandwich(f.name) && !isSideDish(name, true) && (PLATE.test(name) || partKind(name) === "base");
  });
  if (plate && !foods.some((f) => DELI.test(f.name))) return null;
  const kind = bread.name.split(",")[0]!;
  return { ...SANDWICH, name: /\b(tortilla|wrap)/i.test(kind) ? "Wrap" : /\bbagel/i.test(kind) ? "Bagel" : "Sandwich" };
}

const MACROS = ["calories", "protein", "carbs", "fat", "fiber"] as const;

/** The foods of a logged meal as a sandwich and the rest; null when they aren't one, or the meal has a name of its own. */
export function groupLog(entry: MealTrackingEntry, lines: MealTrackingEntry[], title: string): ShownLog | null {
  if ((entry.date ?? entry.loggedAt) < GROUP_FROM) return null;
  const { base, place } = splitPlace(title);
  const own = entry.foods?.length ? entry.foods : [wholeOf(base, entry)];
  const listed = own.map((f) => shortName(f.name)).join(" + ");
  if (!sameName(base, listed) && !(own.length === 1 && sameName(base, own[0]!.name))) return null;
  const foodsOf = (e: MealTrackingEntry) => (e.foods?.length ? e.foods : [wholeOf(e.note ?? "Food", e)]);
  const dish = sandwichOf([...own, ...lines.flatMap(foodsOf)]);
  if (!dish) return null;

  const isIn = (e: MealTrackingEntry) => foodsOf(e).every((f) => inSandwich(f.name));
  const joining = lines.filter(isIn);
  const leaving = own.filter((f) => !inSandwich(f.name));
  const foods = [...own.filter((f) => inSandwich(f.name)), ...joining.flatMap(foodsOf)];
  if (!sandwichOf(foods)) return null;
  const name = withPlace(dishMealName(foods.map((f, i) => ({ name: isBread(f.name) ? "bread" : partName(f.name), group: `${i}`, batch: 0, dish })), dish), place);
  if (joining.length === 0 && leaving.length === 0) return { entry: { ...entry, note: name }, lines };

  const asLine = (f: LoggedFood, i: number): MealTrackingEntry => ({
    status: "custom",
    note: shortName(f.name),
    loggedAt: new Date(Date.parse(entry.loggedAt) + 500 + i).toISOString(),
    date: entry.date,
    ...(entry.slot ? { slot: entry.slot } : {}),
    source: "manual",
    portionMultiplier: 1,
    ...Object.fromEntries(MACROS.map((k) => [k, Math.round(f[k] ?? 0)])),
    ...(f.micros ? { micros: f.micros } : {}),
    ...(f.microGaps ? { microGaps: f.microGaps } : {}),
    foods: [f],
  });
  const ownLines = leaving.map(asLine);
  // What's left of the logs' own totals, so the cards still add up to the day.
  const total = (k: (typeof MACROS)[number]) =>
    Math.max(0, (entry[k] ?? 0) + joining.reduce((a, e) => a + (e[k] ?? 0), 0) - ownLines.reduce((a, e) => a + (e[k] ?? 0), 0));
  const { micros: _m, microGaps: _g, ...rest } = entry;
  return {
    entry: {
      ...rest,
      note: name,
      ...Object.fromEntries(MACROS.map((k) => [k, total(k)])),
      ...combineParts(foods.map((f) => ({ kcal: f.calories ?? 0, micros: f.micros ?? {}, gaps: { ...f.microGaps, ...(f.fiber == null ? { fiber: f.calories ?? 0 } : {}) } }))),
      foods,
    },
    lines: [...ownLines, ...lines.filter((e) => !joining.includes(e))],
  };
}

/** An eaten meal as its card shows it. */
export function shownMeal(meal: PlannedMeal, entry: MealTrackingEntry | undefined, lines: MealTrackingEntry[]): { meal: PlannedMeal; entry: MealTrackingEntry | undefined; lines: MealTrackingEntry[] } {
  const shown = entry && isDescribedLog(entry, meal) && entry.source !== "recipe" ? groupLog(entry, lines, loggedTitle(entry, meal)) : null;
  if (!shown) return { meal, entry, lines };
  return { ...shown, meal: isEatenInstead(meal.recipe) ? { ...meal, recipe: { ...meal.recipe, name: shown.entry.note! } } : meal };
}

/** An extra meal, which has no lines of its own. */
export const shownExtra = (entry: MealTrackingEntry): ShownLog => (!entry.slot && (entry.foods?.length ?? 0) > 1 && groupLog(entry, [], loggedTitle(entry))) || { entry, lines: [] };

/** Today for Day details: the same meals as on the cards. */
export function shownDay(meals: PlannedMeal[], tracking: Record<string, MealTrackingEntry> | undefined, logs: MealTrackingEntry[]) {
  const shown = meals.map((m) => shownMeal(m, tracking?.[m.slot], linesOfMeal(logs, m.slot)));
  const slots = new Set(meals.map((m) => m.slot));
  return {
    meals: shown.map((s) => s.meal),
    tracking: tracking && { ...tracking, ...Object.fromEntries(shown.flatMap((s) => (s.entry ? [[s.meal.slot, s.entry]] : []))) },
    snackLogs: [
      ...shown.flatMap((s) => s.lines),
      ...logs.filter((e) => !(isMealLine(e) && slots.has(e.slot!))).flatMap((e) => { const x = shownExtra(e); return [x.entry, ...x.lines]; }),
    ],
  };
}
