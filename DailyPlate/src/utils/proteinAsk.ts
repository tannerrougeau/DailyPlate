/**
 * "42 g protein shake" (L10): grams before "protein" describe the product, not the amount. It means one shake whose
 * label says about 42 g of protein. Shared by the server's search and "Describe it".
 */
import type { FoodItem } from "./foodTypes";
import { foodWords } from "./foodWords";

export type ProteinAsk = { grams: number; /** The product without the number: "protein shake". */ product: string };

const GRAMS = String.raw`(\d+(?:\.\d+)?)\s*-?\s*(?:g|gr|grams?)\b\s*-?\s*(?:of\s+)?protein`;
/** "42 g protein and rice" names no product. */
const NOT_A_PRODUCT = /^(and|with|in|from|or|per|for|plus|a|an|the)\b/i;
const BEFORE = new RegExp(String.raw`^(.*?)\b${GRAMS}\s+([a-z].*)$`, "i");
const AFTER = new RegExp(String.raw`^(.*\b(?:shakes?|bars?|drinks?|smoothies?|yogurts?|cookies?|puddings?))\s+(?:with|that has|has)\s+${GRAMS}\s*$`, "i");
/** More than this in one product is an amount of something else. */
const MAX_GRAMS = 100;

const askOf = (grams: string, product: string): ProteinAsk | null => {
  const n = Number(grams);
  return n > 0 && n <= MAX_GRAMS ? { grams: n, product: product.replace(/\s+/g, " ").trim() } : null;
};

/** The product asked for in a search, or null: "42 gram protein shake" → 42 g, "protein shake". */
export function proteinAsk(query: string): ProteinAsk | null {
  const q = query.trim();
  const before = BEFORE.exec(q);
  if (before && !NOT_A_PRODUCT.test(before[3]!)) return askOf(before[2]!, `${before[1]} protein ${before[3]}`);
  const after = AFTER.exec(q);
  if (after) return askOf(after[2]!, /\bprotein\b/i.test(after[1]!) ? after[1]! : after[1]!.replace(/(\S+)$/, "protein $1"));
  return null;
}

/** 4 kcal in a gram of protein. */
const KCAL_PER_G = 4;
/** Label rounding, and USDA's slightly lower factors for soy and gelatin (about 3.8 kcal per gram). */
const FACTOR_SLACK = 0.93;
const ROUNDING_KCAL = 5;

/** L10: a food can't have fewer calories than its protein alone. */
export function impossibleProtein(food: Pick<FoodItem, "calories" | "protein">): boolean {
  return food.calories + ROUNDING_KCAL < food.protein * KCAL_PER_G * FACTOR_SLACK;
}

const DRY = new Set(foodWords("powder mix scoop isolate concentrate"));
/** Protein this far from the number asked is still "about" it: 5%, at least 2 g. */
export const nearProtein = (food: Pick<FoodItem, "protein">, grams: number) => Math.abs(food.protein - grams) <= Math.max(2, grams * 0.05);

/**
 * The packaged products that can be the one asked for, label protein closest to the number first. Left out: foods per
 * 100 g, a scoop of powder (unless powder was asked), and anything with fewer calories than that protein has.
 */
export function proteinProducts(ask: ProteinAsk, foods: FoodItem[]): FoodItem[] {
  const asked = foodWords(ask.product);
  const kind = asked.at(-1)!;
  const saidDry = asked.some((w) => DRY.has(w));
  const wordsOf = (f: FoodItem) => foodWords(`${f.brand ?? ""} ${f.name}`);
  const can = foods.filter((f) => {
    if (f.generic || f.servingLabel === "100 g" || impossibleProtein(f)) return false;
    if (f.calories + ROUNDING_KCAL < ask.grams * KCAL_PER_G) return false;
    return wordsOf(f).includes(kind) && (saidDry || !foodWords(`${f.name} ${f.servingLabel}`).some((w) => DRY.has(w)));
  });
  // Every word typed ("core power protein shake"), or at least the kind of product.
  const all = can.filter((f) => asked.every((w) => wordsOf(f).includes(w)));
  const off = (f: FoodItem) => Math.round(Math.abs(f.protein - ask.grams));
  const seen = new Set<string>();
  return (all.length > 0 ? all : can)
    .map((f, i) => ({ f, i, extra: foodWords(f.name).filter((w) => !asked.includes(w)).length }))
    .sort((a, b) => off(a.f) - off(b.f) || a.extra - b.extra || a.i - b.i)
    .map((x) => x.f)
    .filter((f) => {
      const key = `${f.name}|${f.brand}|${f.calories}|${f.servingGrams}`.toLowerCase();
      return !seen.has(key) && Boolean(seen.add(key));
    });
}
