/**
 * The separate foods saved with a log: each with its amount, unit, source, source ID and nutrients, next to the
 * meal's totals. A value the source doesn't report is absent, never 0. Logs from before Dec 27, 2026 have none.
 */
import type { LoggedFood } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { foodPart, scaleAmounts, type FoodPart } from "@/utils/micros";

/** A food in a list with how many of its servings, and the amount and unit the user chose. */
export type FoodAmount = { food: FoodItem; servings: number; amount?: number; unit?: string };

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;
/** Three digits are as exact as USDA's own values, and keep a year of logs small. */
const digits3 = (v: number) => Number(v.toPrecision(3));

const NUTRIENTS = ["calories", "protein", "carbs", "fat", "fiber"] as const;

/** Rounded for saving, without empty fields. */
export function tidyLoggedFood(f: LoggedFood): LoggedFood {
  const out: LoggedFood = { name: f.name, ...(f.brand ? { brand: f.brand } : {}), amount: round(f.amount, 2), unit: f.unit, source: f.source, sourceId: f.sourceId };
  if (f.grams != null) out.grams = round(f.grams, 1);
  for (const k of NUTRIENTS) if (f[k] != null) out[k] = round(f[k]!, 1);
  if (f.micros && Object.keys(f.micros).length > 0) {
    out.micros = Object.fromEntries(Object.entries(f.micros).map(([k, v]) => [k, digits3(v)])) as LoggedFood["micros"];
  }
  if (f.microGaps && Object.keys(f.microGaps).length > 0) out.microGaps = f.microGaps;
  return out;
}

export function scaleLoggedFood(f: LoggedFood, times: number): LoggedFood {
  if (times === 1) return f;
  const out: LoggedFood = { ...f, amount: f.amount * times };
  if (f.grams != null) out.grams = f.grams * times;
  for (const k of NUTRIENTS) if (f[k] != null) out[k] = f[k]! * times;
  if (f.micros) out.micros = scaleAmounts(f.micros, times);
  if (f.microGaps) out.microGaps = scaleAmounts(f.microGaps, times);
  return out;
}

/** The nutrient fields of a food part, for a food that isn't a search result. */
export const partFields = (p: Pick<FoodPart, "micros" | "gaps">): Pick<LoggedFood, "micros" | "microGaps"> => ({
  micros: p.micros,
  ...(p.gaps ? { microGaps: p.gaps } : {}),
});

/** "2 waffles (76 g)" × 1.5 → 3 waffles; a label without a number is a unit itself. */
function amountOf(food: FoodItem, servings: number): { amount: number; unit: string } {
  const m = food.servingLabel.replace(/\s*\([^)]*\)\s*$/, "").match(/^(\d+(?:\.\d+)?)\s*(\D.*)$/);
  return m ? { amount: Number(m[1]) * servings, unit: m[2]!.trim() } : { amount: servings, unit: food.servingLabel || "serving" };
}

/** One row of a list as saved foods: usually one, or the parts of a snack or recipe added to the list. */
export function loggedFoodsOf({ food, servings, amount, unit }: FoodAmount): LoggedFood[] {
  if (food.foods?.length) {
    // Sized by weight, a row is one serving of a bigger or smaller amount: its calories say how much.
    const whole = food.foods.reduce((a, f) => a + (f.calories ?? 0), 0);
    const times = whole > 0 && food.calories > 0 ? (food.calories / whole) * servings : servings;
    return food.foods.map((f) => scaleLoggedFood(f, Math.abs(times - servings) <= 0.02 * servings ? servings : times));
  }
  const up = (v: number | undefined) => (v == null ? undefined : v * servings);
  const part = foodPart(food, servings);
  const { fiber: _fiber, ...gaps } = part.gaps ?? {};
  return [
    {
      name: food.name,
      brand: food.brand,
      ...(amount != null && unit ? { amount, unit } : amountOf(food, servings)),
      grams: food.servingGrams ? food.servingGrams * servings : undefined,
      source: food.source,
      sourceId: food.sourceId,
      calories: food.calories * servings,
      protein: food.protein * servings,
      carbs: up(food.carbs),
      fat: up(food.fat),
      fiber: up(food.fiber),
      micros: part.micros,
      microGaps: gaps,
    },
  ];
}
