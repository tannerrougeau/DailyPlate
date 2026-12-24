/**
 * "Describe it": which search result a described food is. The AI only splits the text; foods come
 * from the normal food search (L3: a named brand's products first, otherwise generic foods first), and
 * anything doubtful is left for the user (L5).
 */
import commonForms from "@/data/commonForms.json";
import type { DescribedFood } from "@/server/describe/types";
import { brandProducts } from "@/utils/brandMatch";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords, queryKey } from "@/utils/foodWords";
import { isIngredientItself } from "@/utils/plainIngredients";
import { FOOD_ITEM_MIN_CONFIDENCE, itemQuery } from "@/utils/scan/scanFlow";

const FORMS = commonForms.queries as Record<string, number[]>;

/** Words for a plain food's state, not for another food. "fried", "salad" and "cake" are left out on purpose. */
const PLAIN_WORDS = new Set(
  foodWords(
    "whole cooked raw fresh fish nfs plain baked broiled or roasted dry heat boneless skinless atlantic pacific farmed wild mixed species",
  ),
);

/** Notes on how a food was prepared or eaten, not another food. ("Chicken skin" and "Steak sauce" are other foods.) */
const PLAIN_PHRASES =
  /\b(no added fat|fat not added|without added fat|skin (not )?eaten|peel (not )?eaten|without sauce|from (raw|fresh)|ns as to [a-z ]+|meat only|broilers? or fryers|retail parts|separable lean( and fat| only)?|commercially prepared)\b|\(includes [^)]*\)/gi;

/** How a food was cooked: "grilled cod" is satisfied by "Fish, cod, Atlantic, cooked, dry heat". */
const COOKED = new Set(foodWords("cooked grilled roasted baked broiled steamed boiled poached sauteed seared dry heat"));

/** How a food is cut or served, not which food: "salmon fillet" is plated salmon, cooked unless "raw" is written. */
const SERVED_AS = /\b(fillets?|filets?|portions?|pieces?)\b/gi;

/** The food's name to match: "salmon fillet" → "salmon"; "oil" is olive oil unless another is named (L10). */
function matchName(item: Pick<DescribedFood, "name" | "brand">): string {
  const name = item.name.replace(SERVED_AS, " ").replace(/\s+/g, " ").trim() || item.name;
  return !item.brand?.trim() && /^(cooking )?oil$/i.test(name) ? "olive oil" : name;
}

/** The search words for a described food: "salmon fillet" → "salmon". */
export function describedQuery(item: Pick<DescribedFood, "name" | "brand">): string {
  return itemQuery({ ...item, name: matchName(item) });
}

/** Cooking fat is counted once (L10): entries cooked with fat are never picked for the user. */
const FAT_ADDED = /\b(fat added|made with (oil|butter|margarine)|with (oil|butter))\b/i;
const NO_FAT_ADDED = /\b(no added fat|fat not added|without added fat|dry heat)\b/i;

/** Prepared from a mix is ready to eat; the mix isn't. "Trail mix" is a food. */
const FROM_MIX = /\b(from|made with|prepared (from|with))( an?)?( dry)? (mix|powder|concentrate)\b|\b(trail|snack|nut|party|fruit|salad|vegetable|cereal) mix\b|\bdry[- ](roasted|heat)\b/gi;
const UNREADY = /\b(mix|powder|powdered|dry|dough|batter|uncooked|unprepared|undiluted|unbaked|concentrate)\b/gi;
/** "Dry" here is a style, not an unprepared food. */
const DRY_STYLE = /\b(wine|sherry|vermouth|salami|sausage|cheese|ready-to-eat)\b/i;
/** Raw is how USDA names fresh fruit and salad vegetables; these are eaten cooked. */
const EATEN_COOKED =
  /\b(chicken|beef|steak|pork|turkey|lamb|veal|bison|ham|bacon|sausage|duck|fish|salmon|cod|tilapia|tuna|halibut|trout|haddock|catfish|shrimp|crustaceans|crab|lobster|scallops?|mollusks|eggs?|potato(es)?|yams?|rice|pasta|noodles?|oats?|quinoa|beans?|lentils?|chickpeas|squash|eggplant|asparagus|brussels|corn)\b/i;

/** L10: a dry mix, a powder or a raw form that's eaten cooked, unless the description says so ("muffin mix", "raw"). */
export function isUnready(described: string, name: string): boolean {
  const said = foodWords(described);
  const words = name.replace(FROM_MIX, " ").match(UNREADY) ?? [];
  const prepared = /\b(prepared|reconstituted)\b/i.test(name.replace(/commercially prepared/gi, " "));
  // Any of these words said covers the entry: "muffin mix" is "Muffins, blueberry, dry mix"; whey is a powder.
  const saidDry = foodWords("mix powder powdered dry dough batter uncooked concentrate whey").some((w) => said.includes(w));
  const dry = words.filter((w) => !(w.toLowerCase() === "dry" && DRY_STYLE.test(name)));
  if (dry.length > 0 && !prepared && !saidDry) return true;
  const saidRaw = foodWords("raw uncooked sashimi tartare carpaccio poke ceviche").some((w) => said.includes(w));
  return /\braw\b/i.test(name.replace(/\bfrom raw\b/gi, " ")) && EATEN_COOKED.test(name) && !saidRaw;
}

/** L10: a plain ingredient's results without the dishes that contain it. A named brand's products are matched by brand. */
function withoutDishes(item: Pick<DescribedFood, "name"> & { brand?: string | null }, results: FoodItem[]): FoodItem[] {
  if (item.brand?.trim()) return results;
  return results.filter((f) => isIngredientItself(item.name, f.name));
}

/** The results to offer: ready-to-eat ones, or everything when there are none. Never a dish for a plain ingredient. */
export function readyFirst(item: Pick<DescribedFood, "name"> & { brand?: string | null }, results: FoodItem[]): FoodItem[] {
  results = withoutDishes(item, results);
  const ready = results.filter((f) => !isUnready(item.name, f.name));
  return ready.length > 0 ? ready : results;
}

/** A dish whose parts can be listed: "chicken burrito bowl with rice, beans and guacamole". */
const DISH = /\b(bowls?|burritos?|sandwich(es)?|wraps?|plates?|platters?|tacos?|salads?|stir[- ]?fry|quesadillas?|subs?|hoagies?|pitas?|poke)\b/gi;

/** Amount words with a typical size (L10): a handful of nuts ≈ 1 oz, a splash of milk ≈ 2 tbsp, a glass = 8 fl oz (wine 5, beer 12: see pour). */
export const VAGUE_AMOUNTS: Record<string, { amount: number; unit: string }> = {
  handful: { amount: 1, unit: "oz" },
  splash: { amount: 2, unit: "tbsp" },
  drizzle: { amount: 1, unit: "tsp" },
  pat: { amount: 1, unit: "tsp" },
  glass: { amount: 1, unit: "cup" },
};
const VAGUE = new RegExp(`\\b(?:(\\d+(?:\\.\\d+)?|a|an|one|two|three)\\s+)?(${Object.keys(VAGUE_AMOUNTS).join("|")})(?:e?s)?\\s+of\\s+((?:[a-z0-9%'-]+\\s*){1,4})`, "gi");
const WINE = /\b(wine|champagne|prosecco|ros[eé]|chardonnay|merlot|cabernet|sauvignon|sauvignon blanc|pinot (noir|grigio|gris)|riesling|malbec|zinfandel|syrah|shiraz)$/i;
const BEER = /\b(beer|lager|ale|ipa|stout|pilsner)$/i;
const SOFT_BEER = /\b(root|ginger|birch|butter)[\s-]*(beer|ale)$/i;
/** One wine or beer: 5 and 12 fl oz (L10). Null for other foods and drinks. */
function pour(name: string): number | null {
  const n = name.trim();
  if (WINE.test(n) && !/\bcooking\b/i.test(n)) return 5;
  return BEER.test(n) && !SOFT_BEER.test(n) ? 12 : null;
}
/** The food after "of", up to the next one: "milk and a kodiak" → milk. */
const ofFood = (s: string) => foodWords(s.split(/\b(?:and|with|plus|a|an|\d+(?:\.\d+)?(?![\d.%]))\b/)[0]!);
/** "large glass", "glasses" → "glass". */
const vagueUnit = (unit: string | null) =>
  (unit ?? "").toLowerCase().split(/\s+/).flatMap((w) => [w, w.replace(/s$/, ""), w.replace(/es$/, "")]).find((w) => w in VAGUE_AMOUNTS);
/** "2 rolls" of sushi: the unit is part of the food's name. */
const ROLLED = /\b(sushi|maki|california|tuna|salmon)$/i;
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
/** "a medium serving of noodles", "a normal portion of rice": the usual portion, marked to check (L10). */
const SIZED_SERVING = /\b(?:small|medium|regular|normal|average|typical|standard|large|big)\s+(?:serving|portion|helping|plate|bowl)s?\s+of\s+((?:[a-z'-]+\s*){1,4})/gi;

/** A described food with a typical amount filled in, marked so the row says "typical amount, check it". */
export type CheckedFood = DescribedFood & { typical?: boolean };

/**
 * After the AI's split, before matching (L10):
 * - a dish with its parts listed is logged as the parts: the dish row becomes its own food ("chicken"), or goes;
 * - "a handful of almonds", "a splash of milk": the AI drops these words, so they're read from the text.
 */
export function refineDescribed(text: string, foods: DescribedFood[]): CheckedFood[] {
  let out: CheckedFood[] = foods.map((f) => ({ ...f }));
  const listsParts = new RegExp(`${DISH.source}\\s+(with|w/|made with|containing)\\b`, "i").test(text);
  if (listsParts && out.length > 1) {
    out = out.flatMap((f, i) => {
      if (!new RegExp(DISH.source, "i").test(f.name)) return [f];
      const own = f.name.replace(DISH, " ").replace(/\b(burrito|taco|sandwich)\b/gi, " ").replace(/\s+/g, " ").trim();
      const others = out.filter((_, j) => j !== i).flatMap((o) => foodWords(o.name));
      const ownWords = foodWords(own);
      if (ownWords.length === 0 || ownWords.every((w) => others.includes(w))) return [];
      return [{ ...f, name: own, amount: null, unit: null }];
    });
  }
  const said = [...text.toLowerCase().matchAll(VAGUE)].map((m) => ({
    times: m[1] ? (NUMBER_WORDS[m[1]] ?? Number(m[1])) : 1,
    word: m[2]!,
    of: ofFood(m[3]!),
  }));
  const sized = [...text.toLowerCase().matchAll(SIZED_SERVING)].map((m) => ofFood(m[1]!));
  return out.map((f) => {
    const name0 = foodWords(f.name);
    if (sized.some((of) => of.some((w) => name0.includes(w)))) return { ...f, amount: null, unit: null, typical: true };
    if (/^rolls?$/i.test(f.unit ?? "") && ROLLED.test(f.name)) return { ...f, name: `${f.name} roll`, unit: null };
    const unitWord = vagueUnit(f.unit);
    // "A beer" and "a glass of wine" have their own sizes; "a can of beer" keeps USDA's.
    const oz = pour(f.name);
    if (oz && (unitWord === "glass" || /^(small|medium|large|regular|serving)?$/i.test((f.unit ?? "").trim()))) {
      const word = said.find((s) => s.word === "glass" && s.of.some((w) => name0.includes(w)));
      return { ...f, amount: (f.amount ?? word?.times ?? 1) * oz, unit: "fl oz", typical: true };
    }
    if (unitWord) {
      const v = VAGUE_AMOUNTS[unitWord]!;
      return { ...f, amount: (f.amount ?? 1) * v.amount, unit: v.unit, typical: true };
    }
    if (f.amount != null && f.unit) return f;
    const name = foodWords(f.name);
    const at = said.findIndex((s) => s.of.some((w) => name.includes(w)));
    if (at < 0) return f;
    // Each amount word is for one food: "a glass of milk and 2 milk chocolates".
    const hit = said.splice(at, 1)[0]!;
    const v = VAGUE_AMOUNTS[hit.word]!;
    return { ...f, amount: hit.times * v.amount, unit: v.unit, typical: true };
  });
}

/**
 * The searches for a described food. "Steamed broccoli": USDA names no food "steamed", so "cooked broccoli" is
 * searched too, which finds "Broccoli, fresh, cooked, no added fat".
 */
export function describedQueries(item: Pick<DescribedFood, "name" | "brand">): string[] {
  const q = describedQuery(item);
  if (item.brand?.trim() || FORMS[queryKey(q)]) return [q];
  const words = foodWords(q);
  if (!words.some((w) => COOKED.has(w))) return [q];
  const rest = q.replace(COOKED_WORDS, " ").replace(/\s+/g, " ").trim();
  return rest ? [q, `cooked ${rest}`] : [q];
}
const COOKED_WORDS = /\b(cooked|grilled|roasted|baked|broiled|steamed|boiled|poached|saut[eé]ed|seared|pan[- ]seared)\b/gi;

/** One food's results from several searches, without repeats. */
export function mergeResults(all: { local: FoodItem[]; remote: FoodItem[] }[]): { local: FoodItem[]; remote: FoodItem[] } {
  const seen = new Set<string>();
  const remote = all.flatMap((r) => r.remote).filter((f) => !seen.has(f.id) && Boolean(seen.add(f.id)));
  return { local: all[0]?.local ?? [], remote };
}

/** The name has every word typed and adds no other food: "Salmon salad" isn't plain "salmon". */
export function isPlainMatch(query: string, name: string): boolean {
  const q = foodWords(query);
  const n = foodWords(name.replace(PLAIN_PHRASES, " "));
  const cooked = n.some((w) => COOKED.has(w));
  const has = (w: string) => n.includes(w) || (COOKED.has(w) && cooked);
  return q.length > 0 && q.every(has) && n.every((w) => q.includes(w) || PLAIN_WORDS.has(w) || COOKED.has(w));
}

/** The food to use, or null for "Not sure: pick one". */
export function describedMatch(
  item: Pick<DescribedFood, "name" | "brand" | "confidence">,
  results: { local: FoodItem[]; remote: FoodItem[] },
): FoodItem | null {
  if (item.confidence < FOOD_ITEM_MIN_CONFIDENCE) return null;
  const ready = (f: FoodItem) => !isUnready(item.name, f.name);
  const usable = (foods: FoodItem[]) => withoutDishes(item, foods.filter(ready));
  results = { local: usable(results.local), remote: usable(results.remote) };
  item = { ...item, name: matchName(item) };
  if (item.brand?.trim()) {
    // The user's own saved product first, then the closest one found.
    const own = brandProducts(item.name, item.brand, results.local);
    return own[0] ?? brandProducts(item.name, item.brand, results.remote)[0] ?? null;
  }
  const saved = results.local.find((f) => isPlainMatch(item.name, f.name));
  if (saved) return saved;
  const forms = (FORMS[queryKey(item.name)] ?? []).map(String);
  const form = results.remote.find((f) => f.source === "usda" && forms.includes(f.sourceId));
  if (form) return form;
  const plain = results.remote.filter((f) => f.generic && isPlainMatch(item.name, f.name) && !FAT_ADDED.test(f.name));
  // Cooking fat counted once (L10): an entry that says it has none, then a cooked SR Legacy or Foundation entry
  // (USDA's survey entries for cooked meat and fish include fat), then the search's first.
  const cookedAsked = foodWords(item.name).some((w) => COOKED.has(w));
  return (
    plain.find((f) => NO_FAT_ADDED.test(f.name)) ??
    (cookedAsked ? plain.find((f) => /SR Legacy|Foundation/.test(f.dataset ?? "") && !/\braw\b/i.test(f.name)) : undefined) ??
    plain[0] ??
    null
  );
}
