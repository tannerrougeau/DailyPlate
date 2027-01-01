/**
 * Restaurant food and dish sizes in "Describe it" (F6, L10), shared with the server's search: which descriptions
 * mean a restaurant, which USDA entries are restaurant food, size and "greasy" words, and what a dish can't be.
 */
import type { FoodItem } from "./foodTypes";
import { foodWords } from "./foodWords";

const CHAINS =
  "mc ?donald['’]?s|burger king|wendy['’]?s|chick[- ]?fil[- ]?a|taco bell|subway|kfc|popeye['’]?s|chipotle|panera|starbucks|dunkin['’]?|arby['’]?s|domino['’]?s|pizza hut|papa john['’]?s|little caesars?|five guys|shake shack|in[- ]n[- ]out|sonic drive[- ]in|dairy queen|jack in the box|panda express|jimmy john['’]?s|jersey mike['’]?s|applebee['’]?s|chili['’]s|olive garden|denny['’]?s|ihop|cracker barrel|outback|t\\.?g\\.?i\\.? friday['’]?s|whataburger|culver['’]?s|raising cane['’]?s|zaxby['’]?s|wingstop|buffalo wild wings|cheesecake factory|red lobster|texas roadhouse|qdoba|carl['’]?s jr|hardee['’]?s|white castle|bojangles['’]?|pret a manger|quizno['’]?s|firehouse subs|waffle house";
const CHAIN = new RegExp(`\\b(${CHAINS})(?![a-z])`, "i");
const PLACE = /\b(restaurants?|airports?|take[- ]?(out|away)|fast[- ]food|food courts?|drive[- ]?(thru|through)|diners?)\b/i;

/** The text says the food is from a restaurant: "restaurant", "airport", "takeout" or a chain's name. */
export const saysRestaurant = (text: string) => PLACE.test(text) || CHAIN.test(text);
export const isChain = (name: string) => CHAIN.test(name);

/** USDA's restaurant and fast-food entries: "Fast foods, …", "…, restaurant", a chain's name. */
export function isRestaurantFood(food: Pick<FoodItem, "name" | "sourceName" | "generic">): boolean {
  if (!food.generic) return false;
  const name = food.sourceName ?? food.name;
  return /\b(fast ?foods?|restaurant|pizza chain)\b/i.test(name) || CHAIN.test(name);
}

/** Pressed and hot sandwiches USDA has no restaurant entry for are looked up as sandwiches. */
const SANDWICH = /\b(paninis?|paninos?|hoagies?|heros?|grinders?|ciabattas?|baguettes?)\b/gi;
/** The dish's words for USDA's restaurant entries: "grilled chicken panini sandwich" → "grilled chicken sandwich". */
export function restaurantName(name: string): string {
  const words = name.replace(SANDWICH, "sandwich").replace(/\s+/g, " ").trim().split(" ");
  return words.filter((w, i) => !/^sandwich(es)?$/i.test(w) || !words.slice(0, i).some((x) => /^sandwich(es)?$/i.test(x))).join(" ");
}

/** Forms of a dish that are another food unless said. */
const OTHER_FORM = foodWords("wrap salad slider miniature biscuit fried breaded crispy bacon club double triple kid child");
/** A restaurant entry with all of the dish's words. */
export function fitsDish(name: string, food: Pick<FoodItem, "name" | "sourceName" | "generic">): boolean {
  const asked = foodWords(restaurantName(name));
  const has = foodWords(food.sourceName ?? food.name);
  return isRestaurantFood(food) && asked.length > 0 && asked.every((w) => has.includes(w));
}

/** The restaurant entries for a dish, closest first, then the other results in their order. */
export function restaurantFirst(name: string, results: FoodItem[]): FoodItem[] {
  const asked = foodWords(restaurantName(name));
  const fits = results.flatMap((f, i) => {
    if (!fitsDish(name, f)) return [];
    const extra = foodWords(f.sourceName ?? f.name).filter((w) => !asked.includes(w));
    return [{ f, i, off: extra.length + 20 * extra.filter((w) => OTHER_FORM.includes(w)).length }];
  });
  const first = fits.sort((a, b) => a.off - b.off || a.i - b.i).map((x) => x.f);
  return [...first, ...results.filter((f) => !first.includes(f))];
}

// ---------- Size and fat words ----------

export type DishSize = "small" | "regular" | "large";
export const DISH_SIZES: { id: DishSize; label: string; factor: number }[] = [
  { id: "small", label: "Small", factor: 0.6 },
  { id: "regular", label: "Regular", factor: 1 },
  { id: "large", label: "Large", factor: 1.4 },
];
export const sizeFactor = (size: DishSize) => DISH_SIZES.find((s) => s.id === size)!.factor;

/** Size words that are part of a name ("Big Mac") or of an amount ("a large handful"). */
const NOT_A_SIZE = "(?!\\s+(?:mac|gulp|king|fish|breakfast|boy|n['’]?|handful|splash|drizzle|pat|glass(?:es)?|spoon\\w*|cups?|bites?|eggs?)\\b)";
const SIZE_WORD = `(?:extra[- ])?(large|big|huge|small)\\b${NOT_A_SIZE}`;
const FAT_WORD = "(?<!(?:stir|air)[- ]?)\\b(greasy|buttery|fried)\\b";
export type FatWord = "greasy" | "fried";
/** What a description says about one of its foods. */
export type DishWords = { size?: "small" | "large"; fat?: FatWord };

/** Between two foods: "a burger with large fries". */
const NEXT_FOOD = /[;.\n]|\b(and|with|plus|then)\b/i;

/**
 * Size and fat words, each for the food it's written with: the next food named, unless another begins before it,
 * else the one just before ("panini (large, greasy) and fries").
 */
export function dishWords(text: string, names: string[]): DishWords[] {
  const t = text.toLowerCase();
  const out: DishWords[] = names.map(() => ({}));
  if (names.length === 0) return out;
  const spans = names.map((name) => {
    const ws = foodWords(name);
    const at = [...t.matchAll(/[a-z0-9]+/g)].filter((m) => ws.includes(foodWords(m[0])[0] ?? "")).map((m) => m.index);
    return { from: at.length ? Math.min(...at) : -1, to: at.length ? Math.max(...at) : -1 };
  });
  const owner = (pos: number, word: string): number => {
    if (names.length === 1) return 0;
    const named = names.findIndex((n) => foodWords(n).includes(foodWords(word)[0]!));
    if (named >= 0) return named;
    const next = spans.map((s, i) => ({ i, at: s.from })).filter((s) => s.at > pos).sort((a, b) => a.at - b.at)[0];
    const before = spans.map((s, i) => ({ i, at: s.to })).filter((s) => s.at >= 0 && s.at < pos).sort((a, b) => b.at - a.at)[0];
    if (next && (!before || !NEXT_FOOD.test(t.slice(pos + word.length, next.at)))) return next.i;
    return (before ?? next)?.i ?? -1;
  };
  for (const m of t.matchAll(new RegExp(`\\b${SIZE_WORD}`, "g"))) {
    const i = owner(m.index, m[1]!);
    if (i >= 0) out[i]!.size ??= m[1] === "small" ? "small" : "large";
  }
  for (const m of t.matchAll(new RegExp(FAT_WORD, "g"))) {
    const i = owner(m.index, m[1]!);
    if (i >= 0 && out[i]!.fat !== "greasy") out[i]!.fat = m[1] === "fried" ? "fried" : "greasy";
  }
  return out;
}

/** The food's name without the words read above and where it's from: "large greasy panini from an airport" → "panini". */
export function plainDishName(name: string): string {
  const plain = name
    .replace(/\b(from|at|in)\s+(an?|the)?\s*.*$/i, (s) => (saysRestaurant(s) ? " " : s))
    .replace(new RegExp(PLACE.source, "gi"), " ")
    .replace(new RegExp(`\\b${SIZE_WORD}`, "gi"), " ")
    .replace(/\b(greasy|buttery)\b/gi, " ")
    .replace(/[(),]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain || name;
}

// ---------- What a dish can't be ----------

/** A whole one never has fewer calories than this; "far below its usual size" (L10). */
const FLOORS: [RegExp, number][] = [
  [/\b(sandwich(es)?|paninis?|hoagies?|cheeseburgers?|hamburgers?)\b/i, 250],
  [/\b(burritos?|wraps?)\b/i, 200],
];
/** Small on purpose, or only a part of the dish. */
const SMALL_DISH =
  /\b(mini\w*|sliders?|half|kids?|child\w*|breakfast|tea|finger|thins?|ice cream|cookies?|crackers?|buns?|bread|rolls?|spread|sauce|seasoning|mix|meats?|slices?|patt(y|ies)|wrappers?|tortillas?|paper|pickles?|shells?|bowls?|lettuce)\b/i;

/** The fewest calories one of the dish named can have; 0 when it isn't a dish with a usual size. */
export function dishFloor(asked: string): number {
  if (SMALL_DISH.test(asked)) return 0;
  return FLOORS.find(([dish]) => dish.test(asked))?.[1] ?? 0;
}

/** L10: a packaged food too small to be the dish named. USDA's per-100 g entries are checked once they have a portion. */
export const belowUsualSize = (asked: string, food: Pick<FoodItem, "generic" | "servingLabel" | "calories">) =>
  !food.generic && food.servingLabel !== "100 g" && food.calories < dishFloor(asked);

// ---------- Added fat (F6) ----------

/** Dishes cooked in oil or butter. Sides, drinks, bread, fruit and desserts aren't. */
const COOKED_DISH =
  /\b(sandwich|panini|hoagie|burger|hamburger|cheeseburger|burrito|taco|fajita|quesadilla|enchilada|pizza|calzone|pasta|spaghetti|lasagna|fettuccine|alfredo|noodle|ramen|lo mein|chow mein|pad thai|curry|stir fry|fried rice|risotto|paella|chicken|turkey|beef|steak|pork|lamb|duck|fish|salmon|cod|tilapia|trout|shrimp|scallop|crab cake|meatball|meatloaf|rib|wing|egg|omelet|omelette|frittata|hash)s?\b/i;
/** Dressing or sauce instead of cooking oil. */
const UNCOOKED_DISH = /\b(salads?|wraps?|sushi|sashimi|poke|soup|broth|deli)\b/i;
const HAS_FAT = /\b(fried|breaded|coated|fat added|(with|in) (vegetable )?(oil|butter)|scrambled|tempura|crispy)\b/i;
/** Foods that are made with their fat: "buttery crackers". */
const RICH_ALREADY = /\b(croissants?|crackers?|biscuits?|popcorn|pastry|cookies?|cakes?|shortbread|brioche|butter|oil|chips|spread)\b/i;

/**
 * Tablespoons of fat to add to a described food (F6): one for a restaurant dish logged from a home-style entry, and
 * one for "greasy", "buttery" or "fried" unless the entry already includes it. A fat the user named ("buttered", "with
 * oil") is in the list itself and replaces the restaurant's (fatNamed).
 */
export function addedFat(
  said: { name: string; restaurant?: boolean; fat?: FatWord; fatNamed?: boolean },
  entry: Pick<FoodItem, "name" | "sourceName" | "generic">,
): { tbsp: number; why: "restaurant" | FatWord } | null {
  const both = `${said.name} ${entry.name}`;
  const home = Boolean(said.restaurant && !said.fatNamed && entry.generic) && !isRestaurantFood(entry) && COOKED_DISH.test(both) && !UNCOOKED_DISH.test(both);
  const fried = said.fat === "fried" && !home && !said.fatNamed && !HAS_FAT.test(entry.name);
  const greasy = said.fat === "greasy" && !RICH_ALREADY.test(said.name) && !/\b(greasy|buttery|fat added)\b/i.test(entry.name);
  const tbsp = Number(home) + Number(fried || greasy);
  return tbsp > 0 ? { tbsp, why: home ? "restaurant" : said.fat! } : null;
}
