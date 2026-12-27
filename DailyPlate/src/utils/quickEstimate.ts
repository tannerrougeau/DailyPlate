/**
 * F6 / L9: a quick estimate in a few taps (place, main item, amount and size, sides, sauces).
 * Numbers come from USDA entries (src/data/quickEstimates.json, from `npm run usda:estimates`).
 * A bought main from a generic, home-style entry adds 1 tbsp oil; entries USDA lists as restaurant or
 * fast-food food already include their cooking fat. Home-cooked asks how much oil or butter was used.
 */
import data from "@/data/quickEstimates.json";
import type { LoggedFood, MealSlotId, MealTrackingEntry } from "@/types";
import { partFields, tidyLoggedFood } from "@/utils/loggedFoods";
import { combineParts, fdcIdOf, microsForFdc, partForGrams, scalePart, type FoodPart } from "@/utils/micros";
import { gramsForIngredient, nutritionForGrams, ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";

export type EstimatePlace = "fast_food" | "mexican" | "pizza" | "deli" | "asian" | "sit_down" | "home" | "packaged";
/** "part" entries are used only inside combos (e.g. a burrito's tortilla) and are never offered. */
export type EstimateKind = "main" | "side" | "sauce" | "part";

type UsdaRef = { description: string; dataType?: string };

export type EstimateItem = {
  id: string;
  label: string;
  kind: EstimateKind;
  places?: EstimatePlace[];
  /** One USDA entry… */
  fdcId?: number;
  usda?: UsdaRef;
  /** …or a combo of two (e.g. burrito bowl + flour tortilla). */
  parts?: { id: string; fdcId: number; usda: UsdaRef; portion: { label: string; grams: number; usda: string }; times: number }[];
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
export const RESTAURANT_ENTRY_NOTE = "USDA's restaurant entry for this already includes the cooking oil.";

/** L9: how much oil or butter a home-cooked meal was cooked with. */
export type HomeOil = "none" | "tsp" | "tbsp";
export const HOME_OIL_CHOICES: { id: HomeOil; label: string }[] = [
  { id: "none", label: "None" },
  { id: "tsp", label: "1 tsp" },
  { id: "tbsp", label: "1 tbsp" },
];

/** USDA describes restaurant and fast-food food as such ("Fast foods, …", "Restaurant, …", "…, restaurant", a chain's name in capitals). */
export function isRestaurantEntry(description: string): boolean {
  return /\b(fast ?foods?|restaurant|pizza chain)\b/i.test(description) || /^[A-Z0-9'&. -]{3,},/.test(description);
}

function entryDescriptions(item: EstimateItem): string[] {
  return item.parts ? item.parts.map((p) => p.usda.description) : [item.usda?.description ?? ""];
}

/**
 * F6: the 1 tbsp oil allowance applies to a bought main from a generic, home-style USDA entry: never
 * to restaurant or fast-food entries (their cooking fat is counted), packaged food, sides, sauces or
 * drinks. A combo counts as restaurant food when either entry is. Salads, wraps and sushi aren't
 * cooked in oil: they get their dressing or sauce instead (picked under sauces, or part of the combo).
 */
export function oilApplies(place: EstimatePlace, main: EstimateItem | null | undefined): boolean {
  if (!main || main.kind !== "main") return false;
  if (place === "packaged" || place === "home") return false;
  if (isUncookedDish(main)) return false;
  return !entryDescriptions(main).some(isRestaurantEntry);
}

/** Salads, wraps and sushi: dressing or sauce instead of cooking oil. */
export function isUncookedDish(item: EstimateItem): boolean {
  return [item.label, ...entryDescriptions(item)].some((t) => /\b(salad|wrap|sushi)\b/i.test(t));
}

export function oilGrams(amount: "tsp" | "tbsp"): number {
  return gramsForIngredient({ name: "Olive oil", quantity: 1, unit: amount }) ?? (amount === "tsp" ? 4.5 : 13.5);
}

/** Oil from ingredients.json: 1 tbsp by default, or 1 tsp. */
export function oilAllowance(amount: "tsp" | "tbsp" = "tbsp"): NutrientVector {
  return nutritionForGrams("Olive oil", oilGrams(amount)) ?? { ...ZERO_NUTRIENTS };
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

/** The item's nutrients from its USDA entry, or from each entry of a combo. */
export function itemParts(item: EstimateItem, times: number): FoodPart[] {
  if (!item.parts) return [{ kcal: itemNutrition(item, times).calories, micros: microsForFdc(item.fdcId, item.portion.grams * times) }];
  // A combo's calories are kept as a whole, so they're shared out by weight.
  const total = item.parts.reduce((a, p) => a + p.portion.grams * p.times, 0);
  return item.parts.map((p) => {
    const grams = p.portion.grams * p.times;
    return scalePart({ kcal: (itemNutrition(item, 1).calories * grams) / total, micros: microsForFdc(p.fdcId, grams) }, times);
  });
}

/** The item as one saved food. A combo's calories are kept as a whole, so it's one food with both USDA numbers. */
function itemFood(item: EstimateItem, times: number): LoggedFood {
  const { micros, microGaps } = combineParts(itemParts(item, times));
  return {
    name: item.label,
    amount: times,
    unit: portionLabel(item).replace(/^1\s+/, ""),
    grams: item.portion.grams * times,
    source: "usda",
    sourceId: item.parts ? item.parts.map((p) => p.fdcId).join("+") : String(item.fdcId),
    ...itemNutrition(item, times),
    ...partFields({ micros, gaps: microGaps }),
  };
}

export type EstimatePick = { id: string; times: number };
export type EstimateInput = {
  place: EstimatePlace;
  main: EstimatePick | null;
  size: EstimateSize;
  sides: EstimatePick[];
  sauces: EstimatePick[];
  /** Home-cooked only (L9): oil or butter it was cooked with. */
  homeOil?: HomeOil;
};

/** `oil`: kcal of added oil; `fatIncluded`: a restaurant entry already counts its cooking fat. */
export type Estimate = NutrientVector & { name: string; oil: number; fatIncluded: boolean; foods: FoodPart[]; logged: LoggedFood[] };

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
  const foods = itemParts(main, input.main!.times * sizeFactor);
  const logged = [itemFood(main, input.main!.times * sizeFactor)];
  const parts = [`${main.label}${input.size === "regular" ? "" : ` (${input.size})`}${input.main!.times === 1 ? "" : ` × ${input.main!.times}`}`];
  for (const pick of [...input.sides, ...input.sauces]) {
    const item = byId(pick.id);
    if (!item || !(pick.times > 0)) continue;
    total = add(total, itemNutrition(item, pick.times));
    foods.push(...itemParts(item, pick.times));
    logged.push(itemFood(item, pick.times));
    parts.push(`${timesText(pick.times)}${item.label.toLowerCase()}`);
  }
  let oil = 0;
  const amount = input.place === "home" ? (input.homeOil && input.homeOil !== "none" ? input.homeOil : null) : oilApplies(input.place, main) ? "tbsp" : null;
  if (amount) {
    const o = oilAllowance(amount);
    oil = o.calories;
    total = add(total, o);
    const part = partForGrams("Olive oil", oilGrams(amount)) ?? { kcal: o.calories, micros: {} };
    foods.push(part);
    logged.push({ name: "Cooking oil", amount: 1, unit: amount, grams: oilGrams(amount), source: "usda", sourceId: String(fdcIdOf("Olive oil")), ...o, micros: part.micros });
  }
  const fatIncluded = input.place !== "home" && input.place !== "packaged" && entryDescriptions(main).some(isRestaurantEntry);
  return { ...total, name: parts.join(" + "), oil, fatIncluded, foods, logged };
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
    ...combineParts(e.foods),
    foods: e.logged.map(tidyLoggedFood),
  };
}
