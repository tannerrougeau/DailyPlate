/**
 * "Describe it": which search result a described food is. The AI only splits the text; foods come
 * from the normal food search (L3: a named brand's products first, otherwise generic foods first), and
 * anything doubtful is left for the user (L5).
 */
import type { DescribedFood } from "@/server/describe/types";
import { brandProducts } from "@/utils/brandMatch";
import { commonFormIds, isUnaskedSalt } from "@/utils/commonForms";
import { dishName, hasLeftOut, isLeftOut, isSideDish, leftOut, withoutLeftOut, type LeftOut } from "@/utils/describedDish";
import { sizeParts } from "@/utils/dishParts";
import { everydayForms, isSauceFor, SAUCE_TBSP, sauceOf, withoutSauce } from "@/utils/everydayForms";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords } from "@/utils/foodWords";
import { nearProtein } from "@/utils/proteinAsk";
import { dishWords, fitsDish, isChain, isRestaurantFood, plainDishName, restaurantFirst, restaurantName, saysRestaurant, type FatWord } from "@/utils/restaurant";
import { withCookingFats, withDishFat, withNamedFats } from "@/utils/namedFat";
import { isIngredientItself } from "@/utils/plainIngredients";
import { buildFoods, isCombined, joinSandwiches, namedFillings, SANDWICH_BREAD_NAME, SANDWICH_DISH, sandwichBuild, sandwichFoods, type Build } from "@/utils/sandwich";
import { FOOD_ITEM_MIN_CONFIDENCE, itemQuery } from "@/utils/scan/scanFlow";

/** Words for a plain food's state, not for another food. "fried", "salad" and "cake" are left out on purpose. */
const PLAIN_WORDS = new Set(
  foodWords(
    "whole cooked raw fresh fish fillet filet nfs plain regular baked broiled or roasted dry heat boneless skinless atlantic pacific farmed wild mixed species",
  ),
);

/** Notes on how a food was prepared or eaten, not another food. ("Chicken skin" and "Steak sauce" are other foods.) */
const PLAIN_PHRASES =
  /\b(no added fat|fat not added|without added fat|skin (not )?eaten|peel (not )?eaten|without sauce|from (raw|fresh)|ns as to [a-z ]+|meat only|(from )?fast foods?( ?\/ ?restaurant)?|(from )?restaurant( ?\/ ?fast food)?|broilers? or fryers|retail parts|separable lean( and fat| only)?|commercially prepared)\b|\(includes [^)]*\)/gi;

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
export function describedQuery(item: Asked): string {
  // The search reads "42 g protein shake" as the product (L10); a brand goes in front.
  if (item.proteinGrams) return `${item.brand?.trim() ?? ""} ${item.proteinGrams} g ${item.name}`.trim();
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
export function readyFirst(item: Pick<DescribedFood, "name"> & { brand?: string | null; restaurant?: boolean }, results: FoodItem[]): FoodItem[] {
  results = withoutDishes(item, item.restaurant ? restaurantFirst(item.name, results) : results);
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
export type CheckedFood = DescribedFood & {
  typical?: boolean;
  /** About the same amount by weight, when USDA doesn't list the food in `unit`. */
  grams?: number;
  /** "42 g protein shake": the label protein of the product meant, not an amount (L10). */
  proteinGrams?: number;
  /** From a restaurant (F6): its entries come first, and the row offers sizes. */
  restaurant?: boolean;
  size?: "small" | "large";
  /** The dish's usual ounces of a meat, for its sizes (B1). */
  usual?: number;
  /** "Greasy", "buttery" or "fried". */
  fat?: FatWord;
  /** The foods listed as parts of one dish: they share one allowance of added fat. */
  part?: boolean;
  /** USDA's entry for a sandwich's part, when its name alone doesn't say so. */
  entry?: string;
  /** A sandwich the AI returned as its parts: only a combined entry of USDA's own is used for it. */
  split?: boolean;
  /** Other amounts to tap, in `unit`: 1 or 2 tbsp of butter on buttered bread (B3). */
  offers?: number[];
  /** Tablespoons of sauce a sauced protein gets when its entry has none (B5); 0 when the sauce is listed itself. */
  sauce?: number;
  /** B6: the dish it's a part of ("Sandwich", "Burrito Bowl"). */
  dish?: string;
  /** The foods the description leaves out ("no cheese"), for the parts a sandwich is built from. */
  leftOut?: LeftOut;
  /** Butter or oil was named with its dish, so a restaurant's added fat isn't added (F6). */
  fatNamed?: boolean;
};
type Asked = Pick<CheckedFood, "name" | "brand" | "proteinGrams" | "restaurant" | "entry">;

/** "42 g protein shake", "two 30-gram protein bars": how many, the grams, and the product's word. */
const PROTEIN_PRODUCT = /(?:\b(\d+|a|an|one|two|three)\s+)?\b(\d+(?:\.\d+)?)\s*-?\s*(?:g|gr|grams?)\b\s*-?\s*(?:of\s+)?protein\s+([a-z]+)/gi;

/** The products a description names by their protein. The AI may read the number as the amount: "42 g" of shake. */
function withProtein(text: string, foods: CheckedFood[]): CheckedFood[] {
  const asks = [...text.matchAll(PROTEIN_PRODUCT)].map((m) => ({ times: m[1] ? (NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1])) : 1, grams: Number(m[2]), word: foodWords(m[3]!)[0] }));
  return foods.map((f) => {
    const at = asks.findIndex((a) => a.word != null && foodWords(f.name).includes(a.word));
    if (at < 0) return f;
    const { times, grams } = asks.splice(at, 1)[0]!;
    const plain = f.name.replace(/\b\d+(\.\d+)?\s*-?\s*(g|gr|grams?)\b\s*-?/gi, " ").replace(/\s+/g, " ").trim();
    const name = /\bprotein\b/i.test(plain) ? plain : `protein ${plain}`;
    return { ...f, name, amount: times, unit: null, proteinGrams: grams };
  });
}

const EGG = /\beggs?\b/i;

/** F6: where a food is from, and its size and "greasy" words, taken out of its name so the search finds the dish. */
function withDishWords(text: string, foods: DescribedFood[]): CheckedFood[] {
  const words = dishWords(text, foods.map((f) => f.name));
  const clauses = text.split(/[;\n]|\.(?!\d)|\bthen\b/i);
  return foods.map((f, i) => {
    const mine = clauses.filter((c) => foodWords(f.name).some((w) => foodWords(c).includes(w)));
    const restaurant = isChain(f.brand ?? "") || (mine.length > 0 ? mine : [text]).some(saysRestaurant);
    const { size, fat } = words[i]!;
    // Eggs and fruit have USDA sizes of their own; a dish's size scales its usual portion.
    const sized = size && (restaurant ? !EGG.test(f.name) : new RegExp(DISH.source, "i").test(f.name)) ? size : undefined;
    const own = restaurant || sized || fat === "greasy";
    return {
      ...f,
      ...(own ? { name: plainDishName(f.name) } : {}),
      // "Airport restaurant" isn't a brand; a chain is.
      ...(restaurant && f.brand && saysRestaurant(f.brand) && !isChain(f.brand) ? { brand: null } : {}),
      ...(restaurant && /^(extra )?(small|medium|regular|large|big)$/i.test((f.unit ?? "").trim()) && !EGG.test(f.name) ? { unit: null } : {}),
      ...(restaurant ? { restaurant } : {}),
      ...(sized ? { size: sized } : {}),
      ...(fat ? { fat } : {}),
    };
  });
}

/** What joins a dish to its parts: "with", "containing", "poke bowl: tuna, rice", "poke bowl (tuna, rice)", "bowl from a restaurant with rice". */
const PARTS_FOLLOW = new RegExp(`(?:${DISH.source}|\\bpaninis?\\b)(?:\\s+(?:from|at)(?:\\s+(?!with\\b)[\\w'’-]+){1,4})?(?:\\s+(?:with|w/|made with|topped with|containing|(?:that )?ha[ds])(?=\\s)|\\s+on(?= (?:an? )?(?:buttered|toasted))|\\s*[:(]|\\s+[-–—]\\s)`, "i");
/** Had with a sandwich, not in it. */
const DRINK_OR_SIDE = /\b(fries|chips|soup|coffee|tea|soda|coke|juice|milk|water)$/i;
/** After this it's no longer the dish: "poke bowl with tuna and rice, plus an apple". */
const PARTS_END = /[;\n)]|\.(?!\d)|\b(?:plus|then|also|on the side|a (?:side|glass|bottle) of)\b/i;

/** The words listed as a dish's parts, and the rest of the description; null when no dish lists any of `foods`. */
function dishParts(text: string, foods: DescribedFood[]): { dish: string; kind: string; sandwich: string | null; words: string; parts: string[]; rest: string[] } | null {
  const m = PARTS_FOLLOW.exec(text);
  if (!m) return null;
  const after = text.slice(m.index + m[0].length);
  const end = after.search(PARTS_END);
  const list = end < 0 ? after : after.slice(0, end);
  const parts = foodWords(list);
  // "Chicken sandwich (large) and fries" and "a sandwich with a side of fries" list no parts.
  if (!foods.some((f) => foodWords(f.name).some((w) => parts.includes(w)))) return null;
  const dish = text.slice(0, m.index).split(/[;.\n]|\b(?:and|plus|then)\b/i).at(-1)!;
  return {
    dish,
    kind: new RegExp(`${DISH.source}|\\bpaninis?\\b`, "i").exec(m[0])![0],
    sandwich: SANDWICH_DISH.exec(m[0])?.[0] ?? null,
    words: `${dish} ${m[0]} ${list}`,
    parts,
    rest: foodWords(`${text.slice(0, m.index)} ${end < 0 ? "" : after.slice(end)}`),
  };
}

/**
 * After the AI's split, before matching (L10):
 * - a sandwich the AI took apart is one food again, to be built with its bread and spread (see describedOutcome);
 * - a dish with its parts listed is logged as the parts: the dish row becomes its own food ("chicken"), or goes, and
 *   each part is its share of one serving;
 * - "42 g protein shake" is one shake with that much protein;
 * - "a handful of almonds", "a splash of milk": the AI drops these words, so they're read from the text.
 */
export function refineDescribed(text: string, split: DescribedFood[]): CheckedFood[] {
  const left = leftOut(text);
  if (!left) return refine(text, split);
  const named = split
    .map((f) => ({ ...f, name: withoutLeftOut(f.name) }))
    .filter((f) => f.name !== "" && !/^(no|without) [^,]+$/i.test(f.name) && !isLeftOut(f.name, left));
  return refine(withoutLeftOut(text), named)
    .filter((f) => f.split || !isLeftOut(f.name, left))
    .map((f) => ({ ...f, leftOut: left }));
}

function refine(text: string, split: DescribedFood[]): CheckedFood[] {
  const foods: CheckedFood[] = joinSandwiches(text, withCookingFats(text, split));
  let out: CheckedFood[] = withProtein(text, withDishWords(text, foods));
  // A sandwich joined again already has the foods listed with it.
  const listed = foods.some((f) => f.split) ? null : dishParts(text, foods);
  /** The dish's own food: "chicken" of a chicken burrito bowl. */
  const ownFood = new Set<CheckedFood>();
  /** "2 BBQ chicken sandwiches with avocado". */
  let times = 1;
  if (listed && out.length > 1) {
    out = out.flatMap((f, i) => {
      if (!new RegExp(`${DISH.source}|\\bpaninis?\\b`, "i").test(f.name)) return [f];
      if (listed.sandwich && SANDWICH_DISH.test(f.name) && (f.amount ?? 1) >= 2) times = f.amount!;
      const own = f.name.replace(DISH, " ").replace(/\b(burrito|taco|sandwich|paninis?)\b/gi, " ").replace(/\s+/g, " ").trim();
      const others = out.filter((_, j) => j !== i).flatMap((o) => foodWords(o.name));
      const ownWords = foodWords(own);
      if (ownWords.length === 0 || ownWords.every((w) => others.includes(w))) return [];
      const names = (listed.sandwich && namedFillings(own)) || [own];
      const fillings = names.map((name): CheckedFood => ({ ...f, name, amount: null, unit: null }));
      fillings.forEach((part) => ownFood.add(part));
      return fillings;
    });
  }
  const isPart = (f: CheckedFood) => {
    if (!listed || foods.length < 2) return false;
    const words = foodWords(f.name);
    // "BBQ chicken" the AI took out of "a BBQ chicken sandwich with avocado".
    const inName = listed.sandwich && !DRINK_OR_SIDE.test(f.name) && words.every((w) => foodWords(listed.dish.split(",").at(-1)!).includes(w));
    return ownFood.has(f) || inName || words.some((w) => listed.parts.includes(w)) || !words.some((w) => listed.rest.includes(w));
  };
  let parts = out.filter(isPart);
  const size = listed ? dishWords(listed.dish, ["dish"])[0]!.size : undefined;
  let shares = new Map(sizeParts(parts).map((share, i) => [parts[i]!, share] as const));
  if (listed?.sandwich && parts.length > 0) {
    // A sandwich's own portions come before the general ones (B3).
    const made: CheckedFood[] = sandwichFoods(parts, { dish: listed.sandwich, words: listed.words, restaurant: parts.some((p) => p.restaurant), times });
    const at = out.indexOf(parts[0]!);
    const others = (foods: CheckedFood[]) => foods.filter((f) => !parts.includes(f));
    out = [...others(out.slice(0, at)), ...made, ...others(out.slice(at))];
    parts = made;
    shares = new Map();
  }
  const said = [...text.toLowerCase().matchAll(VAGUE)].map((m) => ({
    times: m[1] ? (NUMBER_WORDS[m[1]] ?? Number(m[1])) : 1,
    word: m[2]!,
    of: ofFood(m[3]!),
  }));
  const sized = [...text.toLowerCase().matchAll(SIZED_SERVING)].map((m) => ofFood(m[1]!));
  const sizedFoods = out.map((f): CheckedFood => {
    const share = shares.get(f);
    // "A large burrito bowl with chicken and rice": every part is larger.
    const dishSize = parts.includes(f) ? size : undefined;
    const withShare: CheckedFood = { ...f, ...share, ...(dishSize && !f.size ? { size: dishSize } : {}), ...(parts.includes(f) && f.restaurant ? { part: true } : {}) };
    if (f.typical) return withShare;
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
    if (f.amount != null && f.unit) return withShare;
    const name = foodWords(f.name);
    const at = said.findIndex((s) => s.of.some((w) => name.includes(w)));
    if (at < 0) return withShare;
    // Each amount word is for one food: "a glass of milk and 2 milk chocolates".
    const hit = said.splice(at, 1)[0]!;
    const v = VAGUE_AMOUNTS[hit.word]!;
    return { ...f, amount: hit.times * v.amount, unit: v.unit, typical: true };
  });
  // B6: two or more parts are one meal, named after the dish.
  const inMeal = (f: CheckedFood) => parts.includes(f) && !isSideDish(f.name, Boolean(listed?.sandwich));
  const ofDish = listed && parts.filter(inMeal).length > 1 ? dishName(listed.kind, listed.dish) : null;
  const dish = withSauces(sizedFoods, times).map((f, i) => (ofDish && inMeal(out[i]!) ? { ...f, dish: ofDish } : f));
  return withNamedFats(text, dish, dish.filter((_, i) => parts.includes(out[i]!)));
}

/** B5: how much sauce "BBQ chicken" gets; none when the sauce is listed as a food of its own. */
function withSauces(foods: CheckedFood[], times = 1): CheckedFood[] {
  return foods.map((f) => {
    if (!sauceOf(f.name) || f.brand?.trim()) return f;
    if (foods.some((o) => isSauceFor(f.name, o.name))) return { ...f, sauce: 0 };
    return times > 1 ? { ...f, sauce: SAUCE_TBSP * times } : f;
  });
}

/**
 * The searches for a described food. "Steamed broccoli": USDA names no food "steamed", so "cooked broccoli" is
 * searched too, which finds "Broccoli, fresh, cooked, no added fat".
 */
export function describedQueries(item: Asked): string[] {
  const q = describedQuery(item);
  if (item.restaurant && !item.proteinGrams) {
    const dish = restaurantName(q);
    return [q, `fast foods ${dish}`, `restaurant ${dish}`];
  }
  if (item.brand?.trim() || item.proteinGrams || commonFormIds(q).length > 0) return [q];
  // USDA has few sauced meats: the plain one is found too, and its sauce added (B5).
  if (sauceOf(q)) return [q, withoutSauce(q)];
  if (q === SANDWICH_BREAD_NAME) return ["bread"];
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
  item: Asked & Pick<DescribedFood, "confidence"> & { typical?: boolean },
  results: { local: FoodItem[]; remote: FoodItem[] },
): FoodItem | null {
  if (item.confidence < FOOD_ITEM_MIN_CONFIDENCE) return null;
  // Both lists are only products with that name, closest protein first.
  const { proteinGrams } = item;
  if (proteinGrams) return [...results.local, ...results.remote].find((f) => nearProtein(f, proteinGrams)) ?? null;
  const ready = (f: FoodItem) => !isUnready(item.name, f.name);
  const usable = (foods: FoodItem[]) => withoutDishes(item, foods.filter(ready));
  results = { local: usable(results.local), remote: usable(results.remote) };
  item = { ...item, name: matchName(item) };
  if (item.brand?.trim()) {
    // The user's own saved product first, then the closest one found.
    const own = brandProducts(item.name, item.brand, results.local);
    return own[0] ?? brandProducts(item.name, item.brand, results.remote)[0] ?? null;
  }
  const saved = results.local.find((f) => isPlainMatch(item.name, f.name) && !isUnaskedSalt(item.name, f));
  if (saved) return saved;
  const entry = item.entry && results.remote.find((f) => f.source === "usda" && f.sourceId === item.entry);
  if (entry) return entry;
  if (item.restaurant) {
    // F6: restaurant entries first. A dish without an exact one is offered as choices, not logged as home-style.
    const entries = restaurantFirst(item.name, results.remote).filter(isRestaurantFood);
    const exact = entries.find((f) => isPlainMatch(item.name, f.name));
    if (exact) return exact;
    if (entries.some((f) => fitsDish(item.name, f)) && new RegExp(`${DISH.source}|\\b(burgers?|paninis?)\\b`, "i").test(item.name)) return null;
  }
  // B4: the everyday form of a food that has a list of them. A sandwich's parts are sure to be those; the search has
  // no "sandwich bread", and few sauced meats.
  const everyday = everydayForms(item.name)[0]?.food;
  if (everyday && (item.typical || item.name === SANDWICH_BREAD_NAME || sauceOf(item.name) || results.remote.some((f) => f.id === everyday.id))) return everyday;
  const forms = commonFormIds(item.name);
  const form = results.remote.find((f) => f.source === "usda" && forms.includes(f.sourceId));
  if (form) return form;
  const plain = results.remote.filter((f) => f.generic && isPlainMatch(item.name, f.name) && !FAT_ADDED.test(f.name));
  // Cooking fat counted once (L10): an entry that says it has none, then a cooked SR Legacy or Foundation entry
  // (USDA's survey entries for cooked meat and fish include fat), then the search's first.
  const cookedAsked = foodWords(item.name).some((w) => COOKED.has(w));
  const sauced = sauceOf(item.name);
  return (
    plain.find((f) => NO_FAT_ADDED.test(f.name)) ??
    (cookedAsked ? plain.find((f) => /SR Legacy|Foundation/.test(f.dataset ?? "") && !/\braw\b/i.test(f.name)) : undefined) ??
    plain[0] ??
    (sauced ? describedMatch({ ...item, name: withoutSauce(item.name) }, results) : null)
  );
}

/** What a described food's search comes to: the entry, the parts to log instead (L10), or choices for the user. */
export type DescribedOutcome =
  | { kind: "match"; food: FoodItem }
  | { kind: "build"; foods: CheckedFood[] }
  | { kind: "choices"; results: FoodItem[]; build: Build | null };

export function describedOutcome(item: CheckedFood, results: { local: FoodItem[]; remote: FoodItem[] }): DescribedOutcome {
  const build = item.brand?.trim() ? null : sandwichBuild(item.name);
  const { leftOut: left } = item;
  if (left) {
    const fits = (f: FoodItem) => !hasLeftOut(f.name, item.name, left);
    results = { local: results.local.filter(fits), remote: results.remote.filter(fits) };
  }
  const match = item.split ? null : describedMatch(item, results);
  if (match) return { kind: "match", food: match };
  const offered = readyFirst(item, [...results.local, ...results.remote]);
  if (!build) return { kind: "choices", results: offered, build };
  // A sandwich-style name: entries with everything in it, or its parts. Never just the bread.
  const whole = offered.filter((f) => isCombined(build, f) || (item.restaurant && fitsDish(item.name, f)));
  const own = item.split ? whole.filter((f) => f.generic) : whole;
  return own.length > 0 ? { kind: "choices", results: own, build } : { kind: "build", foods: withDishFat(withSauces(buildFoods(build, item), item.amount ?? 1)).filter((f) => !item.leftOut || !isLeftOut(f.name, item.leftOut)).map((f) => (item.fatNamed && f.restaurant ? { ...f, fatNamed: true } : f)) };
}
