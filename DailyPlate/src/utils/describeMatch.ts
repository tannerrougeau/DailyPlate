/**
 * "Describe it": which search result a described food is. The AI only splits the text; foods come
 * from the normal generic-first search (L3), and anything doubtful is left for the user (L5).
 */
import commonForms from "@/data/commonForms.json";
import type { DescribedFood } from "@/server/describe/types";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords, queryKey } from "@/utils/foodWords";
import { FOOD_ITEM_MIN_CONFIDENCE, itemQuery } from "@/utils/scan/scanFlow";

const FORMS = commonForms.queries as Record<string, number[]>;

/** Words for a plain food's state, not for another food. "fried", "salad" and "cake" are left out on purpose. */
const PLAIN_WORDS = new Set(
  foodWords(
    "whole cooked raw fresh fish nfs plain baked broiled or roasted dry heat no not added fat skin eaten from boneless skinless without sauce ns as to",
  ),
);

/** How a food is cut or served, not which food: "salmon fillet" is plated salmon, cooked unless "raw" is written. */
const SERVED_AS = /\b(fillets?|filets?|portions?|pieces?)\b/gi;

/** The search words for a described food: "salmon fillet" → "salmon". */
export function describedQuery(item: Pick<DescribedFood, "name" | "brand">): string {
  const name = item.name.replace(SERVED_AS, " ").replace(/\s+/g, " ").trim() || item.name;
  return itemQuery({ ...item, name });
}

/** The name has every word typed and adds no other food: "Salmon salad" isn't plain "salmon". */
export function isPlainMatch(query: string, name: string): boolean {
  const q = foodWords(query);
  const n = foodWords(name);
  return q.length > 0 && q.every((w) => n.includes(w)) && n.every((w) => q.includes(w) || PLAIN_WORDS.has(w));
}

/** The food to use, or null for "Not sure: pick one". */
export function describedMatch(
  item: Pick<DescribedFood, "name" | "brand" | "confidence">,
  results: { local: FoodItem[]; remote: FoodItem[] },
): FoodItem | null {
  if (item.confidence < FOOD_ITEM_MIN_CONFIDENCE) return null;
  item = { ...item, name: describedQuery({ name: item.name, brand: null }) };
  if (item.brand?.trim()) {
    const brand = foodWords(item.brand);
    const wanted = [...brand, ...foodWords(item.name)];
    const hit = [...results.local, ...results.remote].find((f) => {
      const all = foodWords(`${f.brand ?? ""} ${f.name}`);
      return brand.length > 0 && wanted.every((w) => all.includes(w));
    });
    return hit ?? null;
  }
  const saved = results.local.find((f) => isPlainMatch(item.name, f.name));
  if (saved) return saved;
  const forms = (FORMS[queryKey(item.name)] ?? []).map(String);
  const form = results.remote.find((f) => f.source === "usda" && forms.includes(f.sourceId));
  if (form) return form;
  return results.remote.find((f) => f.generic && isPlainMatch(item.name, f.name)) ?? null;
}
