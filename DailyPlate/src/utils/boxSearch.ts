/**
 * Swap's one box (L10): it's the food search and Describe it. A single food shows matches to tap while it's typed;
 * a longer description ("2 eggs and toast") is left for "Add these foods".
 */
import type { FoodSearchOutcome } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords, nameTier } from "@/utils/foodWords";
import { proteinAsk } from "@/utils/proteinAsk";

/** Wait for a pause in typing before searching. */
export const BOX_SEARCH_DELAY_MS = 450;
const MIN_CHARS = 3;
const MAX_WORDS = 6;
const SHOWN = 8;

const ARTICLE = /^(a|an|some|the|my)\s+/i;
const AMOUNT = /(^|\s)\d+([./]\d+)?(?![\d.%])|[½¼¾⅓⅔]|\b(two|three|four|five|six|half|couple|few|glass|handful|splash|cups?|slices?|pieces?|bowls?|plates?)\b/i;
const SEVERAL = /\b(and|with|plus)\b|[&+]/i;

/** The search for what's in the box, or null when it's a description or too short. */
export function boxQuery(text: string): string | null {
  const q = text.trim().replace(/[.,]$/, "").replace(ARTICLE, "").replace(/\s+/g, " ");
  if (q.length < MIN_CHARS) return null;
  // "42 g protein shake" is a product, not an amount (L10).
  if (proteinAsk(q)) return q;
  return /[,;\n]|\.\s/.test(text.trim().replace(/[.,]$/, "")) || AMOUNT.test(q) || q.split(" ").length > MAX_WORDS ? null : q;
}

/**
 * The matches to show under the box. "Mac and cheese" may be one food or two, so only entries with all of its words
 * are shown; "eggs and toast" without one is a description.
 */
export function boxMatches(query: string, outcome: FoodSearchOutcome): FoodSearchOutcome {
  const words = foodWords(query).filter((w) => !["and", "with", "plus"].includes(w));
  const fits = (f: FoodItem) => !SEVERAL.test(query) || nameTier(words, foodWords(`${f.name} ${f.brand ?? ""}`)) <= 2;
  return { ...outcome, local: outcome.local.filter(fits).slice(0, SHOWN), remote: outcome.remote.filter(fits).slice(0, SHOWN) };
}
