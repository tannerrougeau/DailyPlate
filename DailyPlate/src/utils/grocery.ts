import type { DayMealTracking, GroceryItem, PantryAmount, PlannedMeal, RecipeIngredient } from "@/types";
import { gramsForIngredient } from "@/utils/ingredientNutrition";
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

function roundAndSortGrocery(items: GroceryItem[]): GroceryItem[] {
  return items
    .map((item) => ({
      ...item,
      quantity: roundIngredientQuantity(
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
 * G7: subtract what's at home. Pantry amounts are keyed by grocery name; the amount is converted to
 * each row's unit (directly for the same unit, otherwise through grams from ingredients.json) and
 * used up across rows, so a name listed in two units is subtracted once. A row with nothing left to
 * buy keeps quantity 0 and `have`, and shows as in the pantry (G6: never hidden).
 */
export function applyPantryAmounts(items: GroceryItem[], amounts: Record<string, PantryAmount>): GroceryItem[] {
  const left = new Map<string, { grams: number | null; quantity: number; unit: string; entered: { quantity: number; unit: string } }>();
  for (const [name, a] of Object.entries(amounts)) {
    if (!(a.quantity > 0)) continue;
    left.set(pantryKey(name), {
      grams: gramsForIngredient({ name, quantity: a.quantity, unit: a.unit }),
      quantity: a.quantity,
      unit: a.unit.toLowerCase(),
      entered: { quantity: a.quantity, unit: a.unit },
    });
  }
  if (left.size === 0) return items;
  return items.map((item) => {
    const stock = left.get(pantryKey(item.name));
    if (!stock) return item;
    let haveInUnit: number | null = null;
    if (stock.unit === item.unit.toLowerCase()) {
      haveInUnit = stock.quantity;
    } else {
      const perUnit = gramsForIngredient({ name: item.name, quantity: 1, unit: item.unit });
      const stockGrams = stock.grams ?? gramsForIngredient({ name: item.name, quantity: stock.quantity, unit: stock.unit });
      if (perUnit && perUnit > 0 && stockGrams != null) haveInUnit = stockGrams / perUnit;
    }
    // Not converted, never guessed: the full amount is bought, with what's at home shown beside it.
    if (haveInUnit == null) return { ...item, pantryUnitMismatch: true, pantryHave: stock.entered };
    const used = Math.min(item.quantity, haveInUnit);
    // What's left at home after this row, in the pantry's own unit.
    const remainingShare = haveInUnit > 0 ? (haveInUnit - used) / haveInUnit : 0;
    stock.quantity *= remainingShare;
    if (stock.grams != null) stock.grams *= remainingShare;
    return { ...item, needed: item.quantity, have: used, quantity: Math.max(0, item.quantity - used) };
  });
}

/** The key a pantry amount is stored under (same as the grocery name match). */
export function pantryKey(name: string): string {
  return normalizeGroceryName(name);
}

function normalizeGroceryName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
    const nameKey = normalizeGroceryName(item.name);
    const unitKey = item.unit.toLowerCase();
    const existing = kept.find(
      (row) => normalizeGroceryName(row.name) === nameKey && row.unit.toLowerCase() === unitKey,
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

/** Grocery line volume, e.g. "~1.5 lb" or "to taste". */
export function groceryVolumeLabel(item: GroceryItem): string {
  const unit = item.unit.trim();
  if (unit.toLowerCase() === "to taste") return "to taste";
  const base = `~${amountText(item.quantity, unit)}`;
  // G7: what's at home was subtracted.
  if (item.have != null && item.have > 0 && item.quantity > 0) {
    return `Buy about ${amountText(item.quantity, unit)} (you have about ${amountText(item.have, unit)})`;
  }
  // G7: units that can't be converted: the full amount, and what's at home as entered.
  if (item.pantryUnitMismatch && item.pantryHave) {
    return `${base} (you have ${amountText(item.pantryHave.quantity, item.pantryHave.unit)})`;
  }
  return base;
}

export function ingredientList(recipeIngredients: RecipeIngredient[], scale = 1): string[] {
  return recipeIngredients.map(
    (i) => `${formatQty(i.quantity * scale)} ${i.unit} ${i.name}`,
  );
}
