/**
 * N1: nutrients carried by foods, logs and recipes. An amount that isn't there wasn't reported (never 0), and
 * `partial` says how much of the calories an amount covers when only some of the foods reported it.
 */
import nutrientData from "@/data/nutrients.json";
import type { FoodItem } from "@/utils/foodTypes";
import { edibleFractionOf, matchIngredient, nutritionForGrams } from "@/utils/ingredientNutrition";
import { MICROS, type MicroId } from "@/utils/nutrientTargets";

export type NutrientId = MicroId | "fiber";
export type NutrientAmounts = Partial<Record<NutrientId, number>>;
/** Saved with foods, logs and your recipes (synced). Optional everywhere: older data doesn't have it. */
export type NutrientFacts = { amounts: NutrientAmounts; partial?: NutrientAmounts };

/** Some food and the nutrients it reports; `covers` is the share of its calories when below all of it. */
export type FoodPart = { kcal: number; micros: NutrientAmounts; covers?: NutrientAmounts };

/** Per 100 g, by USDA number (scripts/fetchNutrients.ts). */
const PER_100G = nutrientData as Record<string, NutrientAmounts>;
/** USDA "Soy sauce made from soy and wheat (shoyu), low sodium": ingredients.json has one soy sauce for both. */
const LOW_SODIUM_SOY = 172473;
const IDS: NutrientId[] = ["fiber", ...MICROS.map((m) => m.id)];
/** Less than this many calories without a value (black pepper, a diet drink) isn't worth calling partial. */
export const SMALL_KCAL = 0.5;

function times(amounts: NutrientAmounts, by: number): NutrientAmounts {
  return Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, v * by])) as NutrientAmounts;
}

/** A gram amount of a USDA food in the stored table. */
export function usdaPart(fdcId: number | null | undefined, grams: number, kcal: number, fiber?: number): FoodPart {
  const per = fdcId != null ? PER_100G[String(fdcId)] : undefined;
  const micros = times(per ?? {}, grams / 100);
  if (fiber != null) micros.fiber = fiber;
  return { kcal, micros };
}

/** A gram amount of a stored ingredient; null when the food isn't matched. */
export function ingredientPart(name: string, grams: number | null): FoodPart | null {
  const food = matchIngredient(name);
  const n = food && grams != null ? nutritionForGrams(name, grams) : null;
  if (!food || !n || grams == null) return null;
  const fdcId = food.id === "soy-sauce" && /low.sodium/i.test(name) ? LOW_SODIUM_SOY : food.fdcId;
  return usdaPart(fdcId, grams * edibleFractionOf(name), n.calories, n.fiber);
}

/** Servings of a food from search, a label or a scan. */
export function foodPart(food: FoodItem, servings: number): FoodPart {
  const table = food.source === "usda" && food.servingGrams ? times(PER_100G[food.sourceId] ?? {}, food.servingGrams / 100) : {};
  const micros: NutrientAmounts = { ...table, ...food.nutrients?.amounts };
  if (food.fiber != null) micros.fiber = food.fiber;
  if (micros.sodium == null && food.sodiumMg != null) micros.sodium = food.sodiumMg;
  return { kcal: food.calories * servings, micros: times(micros, servings), covers: food.nutrients?.partial };
}

export function partOfFacts(kcal: number, facts: NutrientFacts, by = 1): FoodPart {
  return { kcal, micros: times(facts.amounts, by), covers: facts.partial };
}

/** Calories of a part that report this nutrient. */
export function coveredKcal(part: FoodPart, id: NutrientId): number {
  return part.micros[id] == null ? 0 : part.kcal * (part.covers?.[id] ?? 1);
}

const short = (n: number) => Number(n.toPrecision(4));

/** The parts as one total to save, or undefined when none of them reports anything. */
export function factsOfParts(parts: FoodPart[]): NutrientFacts | undefined {
  const amounts: NutrientAmounts = {};
  const partial: NutrientAmounts = {};
  const kcal = parts.reduce((a, p) => a + p.kcal, 0);
  for (const id of IDS) {
    const having = parts.filter((p) => p.micros[id] != null);
    if (having.length === 0) continue;
    amounts[id] = short(having.reduce((a, p) => a + p.micros[id]!, 0));
    const covered = parts.reduce((a, p) => a + coveredKcal(p, id), 0);
    if (kcal - covered >= SMALL_KCAL) partial[id] = short(covered / kcal);
  }
  if (Object.keys(amounts).length === 0) return undefined;
  return Object.keys(partial).length > 0 ? { amounts, partial } : { amounts };
}

export function scaleFacts(facts: NutrientFacts | undefined, by: number): NutrientFacts | undefined {
  if (!facts) return undefined;
  const amounts = Object.fromEntries(Object.entries(facts.amounts).map(([k, v]) => [k, short(v * by)])) as NutrientAmounts;
  return facts.partial ? { amounts, partial: facts.partial } : { amounts };
}

/** Spread into an object so the field is left out, not undefined, when there's nothing to save. */
export function withFacts(facts: NutrientFacts | undefined): { nutrients?: NutrientFacts } {
  return facts ? { nutrients: facts } : {};
}

/** A per-100 g food with what USDA's details add; what it already has is kept. */
export function fillFacts(food: FoodItem, facts: NutrientFacts | undefined): FoodItem {
  if (!facts || !food.generic) return food;
  const { fiber, ...amounts } = facts.amounts;
  return {
    ...food,
    ...(food.fiber == null && fiber != null ? { fiber } : {}),
    nutrients: { amounts: { ...amounts, ...food.nutrients?.amounts } },
  };
}
