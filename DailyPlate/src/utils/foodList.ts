/**
 * Q8: "kiwi, apples and berries" as separate foods, each matched with the food search (L3). No AI: a list in Settings
 * is only split on commas, "and" and "or".
 */
import type { PantryAmount } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { shortName } from "@/utils/foodName";
import type { FoodSearchOutcome } from "@/utils/foodSearch";
import { grainOf, isDriedBeans, pantryName } from "@/utils/grains";
import { foodWords, nameTier } from "@/utils/foodWords";
import { saysBerries } from "@/utils/snackFoodPick";

export const FOOD_LIST_MAX = 12;
/** One food, although it has "and" in it. */
const ONE_FOOD = /\b(half|mac|macaroni) and (half|cheese)\b/gi;
const LEAD = /^(no|any|some|a|an|the|also|please|plus|and|or)\s+/i;

/** The pieces between commas, semicolons, lines, "and" and "or". */
export function foodParts(text: string): string[] {
  return text
    .replace(ONE_FOOD, (m) => m.replace(/ and /i, " + "))
    .split(/[,;\n]+|\s+(?:and|or)\s+|\.(?:\s|$)/i)
    .map((part) => part.trim().replace(" + ", " and "))
    .filter(Boolean);
}

export function splitFoodList(text: string): string[] {
  const out: string[] = [];
  for (const part of foodParts(text)) {
    let food = part;
    while (LEAD.test(food)) food = food.replace(LEAD, "");
    if (food.length >= 2 && !out.some((f) => f.toLowerCase() === food.toLowerCase())) out.push(food);
  }
  return out.slice(0, FOOD_LIST_MAX);
}

/** One food from the list, to confirm or change before it's added. */
export type FoodMatch = {
  /** As typed or spoken. */
  said: string;
  /** What the search found for it. */
  outcome: FoodSearchOutcome;
  /** The match; null when nothing was found or it has to be asked. */
  food: FoodItem | null;
  /** "berries" can be several foods: pick one. */
  askBerries: boolean;
  /** Set when the user picked another match. */
  changed?: boolean;
  /** The name to keep for a picked kind ("Mixed berries"). */
  name?: string;
  /** G8: how much is at home, when said. */
  amount?: PantryAmount | null;
};

/** Saved foods only when they have exactly that name; otherwise USDA, then Open Food Facts, then other saved foods. */
export function bestMatch(said: string, { local, remote }: FoodSearchOutcome): FoodItem | null {
  const words = foodWords(said);
  return local.find((f) => nameTier(words, foodWords(f.name)) === 0) ?? remote.find((f) => f.source === "usda") ?? remote[0] ?? local[0] ?? null;
}

export async function matchFoodList(text: string, search: (query: string) => Promise<FoodSearchOutcome>, opts: { askBerries?: boolean } = {}): Promise<FoodMatch[]> {
  return matchFoods(splitFoodList(text).map((said) => ({ said })), search, opts);
}

/** Each food matched with the food search. */
export async function matchFoods(foods: { said: string; amount?: PantryAmount | null }[], search: (query: string) => Promise<FoodSearchOutcome>, opts: { askBerries?: boolean } = {}): Promise<FoodMatch[]> {
  return Promise.all(
    foods.map(async ({ said, amount }): Promise<FoodMatch> => {
      if (opts.askBerries && saysBerries(said)) return { said, outcome: { local: [], remote: [], offline: false }, food: null, askBerries: true };
      const outcome = await search(said);
      return { said, outcome, food: bestMatch(said, outcome), askBerries: false, ...(amount ? { amount } : {}) };
    }),
  );
}

/**
 * The word a list of foods to avoid keeps. Recipes are checked for it, so it's the user's own word ("mushrooms") and not
 * USDA's full name, unless they picked another food or the match is spelled differently.
 */
export function avoidWord(m: FoodMatch): string {
  const own = m.said.toLowerCase();
  if (!m.food || (!m.changed && nameTier(foodWords(m.said), foodWords(m.food.name)) < 3)) return own;
  return shortName(m.food.name).split(/[,(]/)[0]!.trim().toLowerCase();
}

/** G7: the name a pantry item is kept under. Rice and other grains are dry unless the user said, or picked, cooked. */
export function pantryWord(m: FoodMatch): string {
  const word = avoidWord(m);
  const from = m.changed && m.food ? m.food.name : m.said;
  if (grainOf(word)) return pantryName(grainOf(from)?.cooked ? `cooked ${word}` : word);
  return isDriedBeans(from) ? pantryName(`dried ${word}`) : pantryName(word);
}
