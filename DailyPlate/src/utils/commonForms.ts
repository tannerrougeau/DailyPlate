/**
 * The common prepared forms of a plain food name (L3), shared by the server's ranking and "Describe it".
 * Plain grains are cooked without salt unless the words say salted: USDA's survey entries for cooked rice, pasta
 * and other grains include cooking salt (a cup of rice has 387 mg of sodium).
 */
import commonForms from "../data/commonForms.json";
import type { FoodItem } from "./foodTypes";
import { queryKey } from "./foodWords";

const QUERIES = commonForms.queries as Record<string, number[]>;
const GRAINS = new Set(commonForms.grains);
/** USDA entries for plain grains cooked with salt. */
const SALTED_IDS = new Set(commonForms.saltedGrainIds.map(String));

const NO_SALT = /\b(unsalted|(without|no|with no)( added)? salt|salt[- ]free)\b/gi;
const SALTED = /\b(salted|with( added| some| a little)? salt)\b/gi;
/** Words that leave a cooked grain the same food. "Dry", "fried" and "instant" don't. */
const PLAIN_STATE = /\b(plain|cooked|steamed|boiled|leftover)\b/gi;

/** "Cooked rice with salt" → rice, salted; null when it isn't a plain grain ("fried rice", "rice and beans"). */
export function plainGrain(query: string): { key: string; salted: boolean } | null {
  const rest = query.replace(NO_SALT, " ");
  const plain = rest.replace(SALTED, " ");
  // "Cooked oats" is oatmeal, but "oats" may be dry: the words as typed come first.
  const key = [plain, plain.replace(PLAIN_STATE, " ")].map(queryKey).find((k) => GRAINS.has(k));
  return key ? { key, salted: plain !== rest } : null;
}

/** USDA IDs of the common forms for a food name, in the order shown ("eggs" → scrambled, fried, …). */
export function commonFormIds(query: string): string[] {
  const grain = plainGrain(query);
  const key = grain ? (grain.salted ? `salted ${grain.key}` : grain.key) : queryKey(query);
  return (QUERIES[key] ?? []).map(String);
}

/** A salted entry for a plain grain nobody called salted: left out, also when it was saved from an earlier log. */
export function isUnaskedSalt(query: string, food: Pick<FoodItem, "source" | "sourceId">): boolean {
  if (food.source !== "usda" || !SALTED_IDS.has(food.sourceId)) return false;
  const grain = plainGrain(query);
  return grain != null && !grain.salted;
}
