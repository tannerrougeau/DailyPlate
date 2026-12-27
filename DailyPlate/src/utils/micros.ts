/**
 * N1: the nutrients a food carries into the log. A nutrient its source doesn't report is absent; when several
 * foods are added up, the calories of the foods that don't report it are kept as a gap, so Day details can
 * say "partial data" instead of counting 0.
 */
import nutrientData from "@/data/nutrients.json";
import type { MealTrackingEntry } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { edibleFractionOf, matchIngredient, nutritionForGrams } from "@/utils/ingredientNutrition";
import { MICROS, type MicroId } from "@/utils/nutrientTargets";
import { roundMicro, type Micros } from "@/utils/usdaNutrients";

export type { Micros };
/** Calories of the foods that don't report a nutrient. */
export type MicroGaps = Partial<Record<MicroId | "fiber", number>>;
/** Some food and the nutrients it reports. */
export type FoodPart = { kcal: number; micros: Micros; gaps?: MicroGaps };

/** Per 100 g, by USDA number (scripts/fetchNutrients.ts). */
const PER_100G = nutrientData as Record<string, Micros>;
/** USDA "Soy sauce made from soy and wheat (shoyu), low sodium": ingredients.json has one soy sauce for both. */
const LOW_SODIUM_SOY = 172473;

export function scaleAmounts<T extends Partial<Record<string, number>>>(amounts: T, times: number): T {
  return Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, roundMicro(v! * times)])) as T;
}

/** Nutrients of a stored USDA entry (ingredients and quick estimates) for a gram amount. */
export function microsForFdc(fdcId: number | null | undefined, grams: number): Micros {
  const per = fdcId != null ? PER_100G[String(fdcId)] : undefined;
  return per ? scaleAmounts(per, grams / 100) : {};
}

/** The USDA number whose values a stored ingredient uses. */
export function fdcIdOf(name: string): number | null {
  const food = matchIngredient(name);
  return food?.id === "soy-sauce" && /low.sodium/i.test(name) ? LOW_SODIUM_SOY : (food?.fdcId ?? null);
}

/** Nutrients for a gram amount of a stored ingredient; null when the food isn't matched. */
export function partForGrams(name: string, grams: number | null): FoodPart | null {
  const food = matchIngredient(name);
  const n = food && grams != null ? nutritionForGrams(name, grams) : null;
  if (!food || !n || grams == null) return null;
  return { kcal: n.calories, micros: microsForFdc(fdcIdOf(name), grams * edibleFractionOf(name)) };
}

/** A food's nutrients per serving. Labels scanned before Dec 2026 kept sodium on its own. */
export function foodMicros(food: Pick<FoodItem, "micros" | "sodiumMg">): Micros {
  return { ...(food.sodiumMg != null ? { sodium: food.sodiumMg } : {}), ...food.micros };
}

/** The nutrient fields of a food at `times` its serving. Unknown stays unknown. */
export function scaledFoodMicros(food: FoodItem, times: number): Pick<FoodItem, "micros" | "microGaps" | "sodiumMg"> {
  return {
    micros: food.micros && scaleAmounts(foodMicros(food), times),
    microGaps: food.microGaps && scaleAmounts(food.microGaps, times),
    sodiumMg: food.micros || food.sodiumMg == null ? undefined : food.sodiumMg * times,
  };
}

export function foodPart(food: FoodItem, servings: number): FoodPart {
  const gaps: MicroGaps = { ...food.microGaps };
  if (food.fiber == null) gaps.fiber = food.calories;
  return scalePart({ kcal: food.calories, micros: foodMicros(food), gaps }, servings);
}

export function scalePart(p: FoodPart, times: number): FoodPart {
  return { kcal: p.kcal * times, micros: scaleAmounts(p.micros, times), ...(p.gaps ? { gaps: scaleAmounts(p.gaps, times) } : {}) };
}

/** Calories in this part that don't report a nutrient. */
export function silentKcal(p: FoodPart, id: MicroId): number {
  return p.micros[id] == null ? p.kcal : (p.gaps?.[id] ?? 0);
}

/** Sum of the parts; a nutrient none of them reports is absent. */
export function sumMicros(parts: FoodPart[]): Micros {
  const out: Micros = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.micros)) out[k as MicroId] = (out[k as MicroId] ?? 0) + v;
  return out;
}

/** Several foods as one, to save with a log or a recipe. */
export function combineParts(parts: FoodPart[]): { micros: Micros; microGaps?: MicroGaps } {
  const micros = scaleAmounts(sumMicros(parts), 1);
  const gaps: MicroGaps = {};
  for (const { id } of MICROS) {
    if (micros[id] == null) continue; // none of them reports it: all of it is a gap
    const kcal = parts.reduce((a, p) => a + silentKcal(p, id), 0);
    if (kcal >= 0.5) gaps[id] = Math.round(kcal);
  }
  const fiber = parts.reduce((a, p) => a + (p.gaps?.fiber ?? 0), 0);
  if (fiber >= 0.5) gaps.fiber = Math.round(fiber);
  return { micros, ...(Object.keys(gaps).length > 0 ? { microGaps: gaps } : {}) };
}

/** What a log saved, or null for logs from before nutrients were kept. */
export function loggedPart(entry: Pick<MealTrackingEntry, "micros" | "microGaps">, kcal: number): FoodPart | null {
  return entry.micros ? { kcal, micros: entry.micros, ...(entry.microGaps ? { gaps: entry.microGaps } : {}) } : null;
}
