import type { DayMealTracking, GroceryItem, PantryAmount, PlannedMeal, RecipeIngredient } from "@/types";
import { dryGrainName, grainGrams, grainOf, grainPackage, pouchesToBuy } from "@/utils/grains";
import { grainYield, roundDryGrams } from "@/utils/grainYield";
import { amountInUnit, MASS, pantryCovers, pantryKey, VOLUME } from "@/utils/pantry";
import { groceryItemForBeverage, resolveBeverage } from "@/utils/beverages";
import { batchServings, mealPortionLines } from "@/utils/mealPortions";
import type { PortionLine } from "@/utils/goalPortions";
import { sideLines } from "@/utils/mealSides";
import {
  formatPracticalQty,
  roundIngredientQuantity,
} from "@/utils/practicalScaling";

const TINY_SEASONING =
  /salt|pepper|paprika|cumin|oregano|chili|herb|zest|garlic powder|onion powder|pinch|seasoning|spice/i;

/**
 * Meals of one day that still need buying: never past days; for today, only meals not yet logged
 * (eaten, half, extra, skipped or "something else" all mean there's nothing left to buy). Future
 * days are unchanged. Bought meals are taken out separately (cookedMeals).
 */
export function groceryMealsForDay(
  dateKey: string,
  todayKey: string,
  meals: PlannedMeal[],
  dayTracking: DayMealTracking | undefined,
): PlannedMeal[] {
  if (dateKey < todayKey) return [];
  if (dateKey > todayKey) return meals;
  return meals.filter((m) => dayTracking?.[m.slot] == null);
}

/**
 * A batch is already cooked (nothing left to buy for its other days) when its cook day is past, or
 * is today and that meal is already logged. A cook-day meal logged as Skipped means the batch
 * wasn't cooked, so its groceries stay on the list (G3).
 */
export function batchAlreadyCooked(
  cook: { dateKey: string; slot: PlannedMeal["slot"] },
  todayKey: string,
  /** Logs for the cook day. */
  cookDayTracking: DayMealTracking | undefined,
): boolean {
  const entry = cookDayTracking?.[cook.slot];
  if (entry?.status === "skipped") return false;
  if (cook.dateKey < todayKey) return true;
  return cook.dateKey === todayKey && entry != null;
}

/**
 * `batchLinesFor` returns the whole batch a meal belongs to (the same amounts the prep section
 * shows), so the list matches what gets cooked. Without it, the batch is this meal × household × days.
 */
export function groceriesFromMeals(
  meals: PlannedMeal[],
  householdMultiplier = 1,
  batchLinesFor?: (meal: PlannedMeal) => PortionLine[] | null,
  /** Share across days so a batch spanning several selected days is bought once. */
  countedBatches: Set<string> = new Set<string>(),
): GroceryItem[] {
  const map = new Map<string, GroceryItem>();

  for (const meal of meals) {
    const drinkItem = groceryItemForBeverage(
      resolveBeverage(meal.beverageId),
      householdMultiplier,
    );
    if (drinkItem) {
      const existingDrink = map.get(drinkItem.key);
      if (existingDrink) existingDrink.quantity += drinkItem.quantity;
      else map.set(drinkItem.key, { ...drinkItem });
    }

    // Sides belong to each day's serving, so they are counted before batch de-duplication.
    // S9: the user's additions are bought for that day too.
    const sides = [...sideLines(meal.sides), ...sideLines(meal.additions)].map((line) => line.ingredient);

    let ingredients: RecipeIngredient[] = sides;
    if (!meal.mealPrep || !countedBatches.has(meal.mealPrep.batchId)) {
      if (meal.mealPrep) countedBatches.add(meal.mealPrep.batchId);
      const lines = batchLinesFor?.(meal) ?? mealPortionLines(meal, batchServings(meal, householdMultiplier));
      ingredients = [...lines.map((line) => line.ingredient), ...sides];
    }

    for (const ing of ingredients) {
      if (/^(water|ice)$/i.test(ing.name.trim())) continue;
      const key = `${ing.category}::${ing.name.toLowerCase()}::${ing.unit}`;
      const quantity = ing.quantity;
      const existing = map.get(key);
      if (existing) {
        existing.quantity += quantity;
      } else {
        map.set(key, {
          key,
          name: ing.name,
          quantity,
          unit: ing.unit,
          category: ing.category,
        });
      }
    }
  }

  return roundAndSortGrocery([...map.values()]);
}

export function mergeGroceryLists(lists: GroceryItem[][]): GroceryItem[] {
  const map = new Map<string, GroceryItem>();
  for (const list of lists) {
    for (const item of list) {
      const existing = map.get(item.key);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        map.set(item.key, { ...item });
      }
    }
  }
  return roundAndSortGrocery([...map.values()]);
}

/** A cooked grain in a recipe. The list shows it in grams: dry, or cooked when it's sold ready-cooked. */
const weighedGrain = (name: string) => grainOf(name)?.cooked === true;

function roundAndSortGrocery(items: GroceryItem[]): GroceryItem[] {
  return items
    .map((item) => ({
      ...item,
      // G7: buyGrainsDry turns these into grams, so they match the recipe's.
      quantity: weighedGrain(item.name)
        ? item.quantity
        : roundIngredientQuantity(
            {
              name: item.name,
              unit: item.unit,
              quantity: item.quantity,
              category: item.category,
            },
            item.quantity,
          ),
    }))
    .filter((item) => item.quantity > 0)
    .sort((a, b) => {
      if (a.category !== b.category) return a.category.localeCompare(b.category);
      return a.name.localeCompare(b.name);
    });
}

/**
 * G7: rice, pasta and other grains are bought dry. Cooked rows become one dry row in grams per grain; rows already dry stay
 * as listed, and join it when they're the same food. Microwave rice and other ready-cooked grains stay cooked, in grams.
 */
export function buyGrainsDry(items: GroceryItem[]): GroceryItem[] {
  const out: GroceryItem[] = [];
  const dry = new Map<string, GroceryItem>();
  const waiting: { item: GroceryItem; name: string; grams: number | null }[] = [];
  for (const item of items) {
    const grain = grainOf(item.name);
    const grams = grain ? grainGrams(grain, item.quantity, item.unit, MASS, VOLUME) : null;
    const name = grain ? dryGrainName(grain) : "";
    if (grain?.pouch && grams != null) out.push({ ...item, quantity: grams, unit: "g" });
    else if (grain?.cooked && grams != null) {
      const add = grams / grainYield(grain.id);
      const row = dry.get(name);
      if (row) {
        row.quantity += add;
        row.from!.push(item.key);
      } else {
        const made: GroceryItem = { key: `Grains::${name.toLowerCase()}::g`, name, quantity: add, unit: "g", category: "Grains", from: [item.key] };
        dry.set(name, made);
        out.push(made);
      }
    } else if (grain && !grain.cooked && grams != null) waiting.push({ item, name, grams });
    else out.push(item);
  }
  for (const { item, name, grams } of waiting) {
    const row = dry.get(name);
    if (!row) out.push(item);
    else {
      row.quantity += grams!;
      if (item.key !== row.key) row.from!.push(item.key);
    }
  }
  return out.length === items.length && out.every((row, i) => row === items[i]) ? items : out;
}

/**
 * G7: subtract what's at home. An amount covers the rows of its food (pantryCovers), converted to each row's unit, and is
 * used up across rows, so a food listed in two units is subtracted once. A row with nothing left to buy keeps quantity 0
 * and `have`, and shows as in the pantry (G6: never hidden).
 */
export function applyPantryAmounts(items: GroceryItem[], amounts: Record<string, PantryAmount>): GroceryItem[] {
  const stocks = Object.entries(amounts).flatMap(([name, a]) => (a.quantity > 0 ? [{ name, left: a.quantity, unit: a.unit, shown: pantryAmountLabel(a) }] : []));
  if (stocks.length === 0) return items;
  // A row's own name first, so "red onion" at home goes to the red onions before the other onions.
  const exact = (item: GroceryItem) => stocks.some((s) => s.name === pantryKey(item.name));
  const done = new Map<GroceryItem, GroceryItem>();
  for (const item of [...items.filter(exact), ...items.filter((i) => !exact(i))]) {
    const mine = stocks.filter((s) => pantryCovers(s.name, item.name)).sort((a, b) => Number(b.name === pantryKey(item.name)) - Number(a.name === pantryKey(item.name)));
    if (mine.length === 0) continue;
    let have = 0;
    let compared = false;
    const shown: string[] = [];
    const grain = grainOf(item.name);
    for (const stock of mine) {
      const inUnit = amountInUnit(stock.name, { quantity: stock.left, unit: stock.unit }, item);
      if (inUnit == null) continue;
      compared = true;
      const used = Math.min(item.quantity - have, inUnit);
      have += used;
      if (used > 0) shown.push(`${stock.shown}${grainOf(stock.name)?.cooked ? " cooked" : grain?.cooked ? " dry" : ""}`);
      if (inUnit > 0) stock.left *= (inUnit - used) / inUnit;
    }
    // A few grams short of a grain isn't another bag.
    const short = item.quantity - have;
    if (compared && short > 0 && grain && !grain.cooked && (grainGrams(grain, short, item.unit, MASS, VOLUME) ?? SMALL_GRAMS) < SMALL_GRAMS) have = item.quantity;
    done.set(
      item,
      compared
        ? { ...item, needed: item.quantity, have, quantity: Math.max(0, item.quantity - have), ...(grain && shown.length > 0 ? { haveShown: shown.join(" and ") } : {}) }
        : // Not converted, never guessed: the full amount is bought, with what's at home shown beside it.
          { ...item, pantryUnitMismatch: true, pantryHave: { quantity: mine[0]!.left, unit: mine[0]!.unit } },
    );
  }
  return items.map((item) => done.get(item) ?? item);
}

function isTinyFragment(item: GroceryItem): boolean {
  const unit = item.unit.toLowerCase();
  if (item.category === "Spices") return true;
  if (unit === "pinch") return true;
  if ((unit === "tsp" || unit === "teaspoon" || unit === "teaspoons") && item.quantity < 3) {
    return TINY_SEASONING.test(item.name);
  }
  return false;
}

/**
 * Collapse spices/tiny fragments and merge duplicate names so the list is
 * item + approximate volume, not a checklist of pinches.
 */
export function simplifyGroceryList(items: GroceryItem[]): GroceryItem[] {
  const kept: GroceryItem[] = [];
  let foldedSpices = false;

  for (const item of items) {
    if (isTinyFragment(item)) {
      foldedSpices = true;
      continue;
    }
    const nameKey = pantryKey(item.name);
    const unitKey = item.unit.toLowerCase();
    const existing = kept.find(
      (row) => pantryKey(row.name) === nameKey && row.unit.toLowerCase() === unitKey,
    );
    if (existing) {
      existing.quantity += item.quantity;
      continue;
    }
    kept.push({
      ...item,
      name: item.name.replace(/\s+/g, " ").trim(),
    });
  }

  const rounded = roundAndSortGrocery(kept);
  if (foldedSpices) {
    rounded.push({
      key: "Spices::spices & seasonings::to taste",
      name: "Spices & seasonings",
      quantity: 1,
      unit: "to taste",
      category: "Spices",
    });
  }
  return rounded;
}

export function formatQty(v: number): string {
  return formatPracticalQty(v);
}

/** Units written the same for one or many: abbreviations, "whole" and sizes ("2 medium"). */
const UNCOUNTED_UNIT = /^(g|kg|mg|oz|lb|lbs|ml|l|tbsp|tsp|fl oz|whole|small|medium|large|to taste|pinch of)$/i;

/** "cup" → "cups" for more than one; abbreviations stay as they are. */
export function unitWord(unit: string, quantity: number): string {
  const u = unit.trim();
  if (!u || quantity <= 1 || UNCOUNTED_UNIT.test(u) || /s$/i.test(u)) return u;
  if (/(ch|sh|x)$/i.test(u)) return `${u}es`;
  if (/[^aeiou]y$/i.test(u)) return `${u.slice(0, -1)}ies`;
  return `${u}s`;
}

/** "2 cups", "1 cup", "200 g". */
function amountText(quantity: number, unit: string): string {
  const shown = formatQty(quantity);
  return `${shown} ${shown === "1" ? unit.trim() : unitWord(unit, quantity)}`.trim();
}

/** What's at home: "500 g", "½ bag", "12" eggs. */
export function pantryAmountLabel(a: PantryAmount): string {
  return amountText(a.quantity, a.unit === "each" ? "" : a.unit);
}

const SMALL_GRAMS = 5;

/** "150 g" for 149.3 g. */
const roundedText = (quantity: number, unit: string) => amountText(unit.toLowerCase() === "g" ? roundDryGrams(quantity) : quantity, unit);

/** G5, G7: a grain in a common package, next to the amount needed: "1 lb bag (about 150 g dry to buy, you have 100 g)". */
function grainLabel(item: GroceryItem): string | null {
  const grain = grainOf(item.name);
  const grams = grain && (grain.pouch || !grain.cooked) ? grainGrams(grain, item.quantity, item.unit, MASS, VOLUME) : null;
  if (!grain || grams == null) return null;
  const about = (n: number) => `about ${roundedText(n, item.unit)} ${grain.pouch ? "cooked" : "dry"}`;
  if (item.quantity <= 0) return item.needed != null ? `${about(item.needed)} needed (you have enough)` : null;
  const have = item.haveShown ? `, you have ${item.haveShown}` : item.pantryUnitMismatch && item.pantryHave ? `, you have ${pantryAmountLabel(item.pantryHave)}` : "";
  return `${grain.pouch ? pouchesToBuy(grams) : grainPackage(grain, grams)} (${about(item.quantity)}${item.have ? " to buy" : " needed"}${have})`;
}

/** Grocery line volume, e.g. "~1.5 lb" or "to taste". */
export function groceryVolumeLabel(item: GroceryItem): string {
  const unit = item.unit.trim();
  if (unit.toLowerCase() === "to taste") return "to taste";
  const grain = grainLabel(item);
  if (grain) return grain.charAt(0).toUpperCase() + grain.slice(1);
  const base = `~${amountText(item.quantity, unit)}`;
  // G7: what's at home was subtracted.
  if (item.have != null && item.have > 0 && item.quantity > 0) {
    return `Buy about ${amountText(item.quantity, unit)} (you have about ${amountText(item.have, unit)})`;
  }
  if (item.have != null && item.needed != null && item.quantity <= 0) return `~${amountText(item.needed, unit)} (you have enough)`;
  // G7: units that can't be converted: the full amount, and what's at home as entered.
  if (item.pantryUnitMismatch && item.pantryHave) {
    return `${base} (you have ${pantryAmountLabel(item.pantryHave)})`;
  }
  return base;
}

export function ingredientList(recipeIngredients: RecipeIngredient[], scale = 1): string[] {
  return recipeIngredients.map(
    (i) => `${formatQty(i.quantity * scale)} ${i.unit} ${i.name}`,
  );
}
