/**
 * F6 / L9: a quick estimate in a few taps (place, main item, amount and size, sides, sauces).
 * Numbers come from USDA generic entries (src/data/quickEstimates.json, from `npm run usda:estimates`).
 * Meals cooked by a restaurant, or at home, include an added-fat allowance of 1 tbsp oil.
 */
import data from "@/data/quickEstimates.json";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { gramsForIngredient, nutritionForGrams, ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";

export type EstimatePlace = "fast_food" | "mexican" | "pizza" | "deli" | "asian" | "sit_down" | "home" | "packaged";
export type EstimateKind = "main" | "side" | "sauce";

export type EstimateItem = {
  id: string;
  label: string;
  kind: EstimateKind;
  places?: EstimatePlace[];
  fdcId: number;
  usda: { description: string; dataType?: string };
  per100g: NutrientVector;
  portion: { label: string; grams: number; usda: string };
};

export const ESTIMATE_ITEMS = data as EstimateItem[];

export const PLACES: { id: EstimatePlace; label: string }[] = [
  { id: "fast_food", label: "Fast food" },
  { id: "mexican", label: "Mexican" },
  { id: "pizza", label: "Pizza" },
  { id: "deli", label: "Deli or sandwich shop" },
  { id: "asian", label: "Asian takeout" },
  { id: "sit_down", label: "Sit-down restaurant" },
  { id: "packaged", label: "Store-bought or packaged" },
];
export const HOME_PLACE = { id: "home" as const, label: "Home-cooked" };

export const SIZES = [
  { id: "small", label: "Small", factor: 0.75 },
  { id: "regular", label: "Regular", factor: 1 },
  { id: "large", label: "Large", factor: 1.5 },
] as const;
export type EstimateSize = (typeof SIZES)[number]["id"];

/** How many of the USDA portion (½ to 3). */
export const AMOUNTS = [0.5, 1, 1.5, 2, 3] as const;

export const OIL_NOTE =
  "Restaurants usually cook with more oil or butter than a recipe would, so we add about 1 tbsp (120 kcal).";
export const HOME_OIL_NOTE = "Includes about 1 tbsp of cooking oil (120 kcal). Leave it on unless you cooked without oil.";

/** The added-fat allowance applies to everything cooked by someone: not to store-bought or packaged food. */
export function oilApplies(place: EstimatePlace): boolean {
  return place !== "packaged";
}

/** 1 tbsp oil from ingredients.json. */
export function oilAllowance(): NutrientVector {
  const grams = gramsForIngredient({ name: "Olive oil", quantity: 1, unit: "tbsp" }) ?? 13.5;
  return nutritionForGrams("Olive oil", grams) ?? { ...ZERO_NUTRIENTS };
}

/** Main items for a place; home-cooked and store-bought can pick any main. */
export function mainsFor(place: EstimatePlace): EstimateItem[] {
  const mains = ESTIMATE_ITEMS.filter((i) => i.kind === "main");
  if (place === "home" || place === "packaged") return mains;
  return mains.filter((i) => i.places?.includes(place));
}
export const SIDES = () => ESTIMATE_ITEMS.filter((i) => i.kind === "side");
export const SAUCES = () => ESTIMATE_ITEMS.filter((i) => i.kind === "sauce");

/** "1 each burrito" → "1 burrito". */
export function portionLabel(item: EstimateItem): string {
  return item.portion.label.replace(/\beach\s+/i, "");
}

export function itemNutrition(item: EstimateItem, times: number): NutrientVector {
  const f = (item.portion.grams * times) / 100;
  return {
    calories: item.per100g.calories * f,
    protein: item.per100g.protein * f,
    carbs: item.per100g.carbs * f,
    fat: item.per100g.fat * f,
    fiber: item.per100g.fiber * f,
  };
}

export type EstimatePick = { id: string; times: number };
export type EstimateInput = {
  place: EstimatePlace;
  main: EstimatePick | null;
  size: EstimateSize;
  sides: EstimatePick[];
  sauces: EstimatePick[];
  /** Home-cooked only: the user can drop the oil allowance. */
  withoutOil?: boolean;
};

export type Estimate = NutrientVector & { name: string; oil: number };

const byId = (id: string) => ESTIMATE_ITEMS.find((i) => i.id === id);
const add = (a: NutrientVector, b: NutrientVector): NutrientVector => ({
  calories: a.calories + b.calories,
  protein: a.protein + b.protein,
  carbs: a.carbs + b.carbs,
  fat: a.fat + b.fat,
  fiber: a.fiber + b.fiber,
});

function timesText(times: number): string {
  return times === 1 ? "" : times === 0.5 ? "½ × " : `${String(times).replace(".5", "½").replace(/^0/, "")} × `;
}

export function estimate(input: EstimateInput): Estimate | null {
  const main = input.main ? byId(input.main.id) : null;
  if (!main) return null;
  const sizeFactor = SIZES.find((s) => s.id === input.size)?.factor ?? 1;
  let total = itemNutrition(main, input.main!.times * sizeFactor);
  const parts = [`${main.label}${input.size === "regular" ? "" : ` (${input.size})`}${input.main!.times === 1 ? "" : ` × ${input.main!.times}`}`];
  for (const pick of [...input.sides, ...input.sauces]) {
    const item = byId(pick.id);
    if (!item || !(pick.times > 0)) continue;
    total = add(total, itemNutrition(item, pick.times));
    parts.push(`${timesText(pick.times)}${item.label.toLowerCase()}`);
  }
  let oil = 0;
  if (oilApplies(input.place) && !(input.place === "home" && input.withoutOil)) {
    const o = oilAllowance();
    oil = o.calories;
    total = add(total, o);
  }
  return { ...total, name: parts.join(" + "), oil };
}

/** A log entry for the estimate: a planned meal's slot, or an extra item on the day. */
export function estimateEntry(dateKey: string, slot: MealSlotId | undefined, e: Estimate): MealTrackingEntry {
  return {
    status: "custom",
    note: e.name,
    loggedAt: new Date().toISOString(),
    date: dateKey,
    ...(slot ? { slot } : {}),
    source: "estimate",
    portionMultiplier: 1,
    calories: Math.round(e.calories),
    protein: Math.round(e.protein),
    carbs: Math.round(e.carbs),
    fat: Math.round(e.fat),
    fiber: Math.round(e.fiber),
  };
}
