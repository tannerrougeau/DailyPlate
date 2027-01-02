/**
 * Sandwich-style names (L10): "smoked salmon bagel" is a bread plus its fillings. A combined USDA entry is used when
 * there is one; otherwise the bread, the filling and the usual spread are logged as parts, each marked to check.
 */
import type { DescribedFood } from "@/server/describe/types";
import { isMeasured, partKind, sizeParts } from "@/utils/dishParts";
import { sauceOf } from "@/utils/everydayForms";
import type { FoodSearchOutcome } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { dishName } from "@/utils/describedDish";
import { foodWords } from "@/utils/foodWords";
import { BUTTER_TBSP, SANDWICH_BREAD, SANDWICH_CHEESE, SANDWICH_DELI, SANDWICH_PROTEIN, sandwichPortion, THICK_SPREAD_TBSP } from "@/utils/sandwichPortions";

export type BuildPart = {
  /** The food to look up. */
  name: string;
  amount: number | null;
  unit: string | null;
  grams?: number;
  /** USDA's entry for it, when its name alone doesn't say so ("Turkey, prepackaged or deli, luncheon meat"). */
  entry?: string;
  /** Cooked meat or fish: the part a restaurant's oil or "greasy" belongs to (F6). */
  cooked?: boolean;
  /** The amount when the sandwich is a restaurant's (B3). */
  atRestaurant?: number;
};
export type Build = {
  parts: BuildPart[];
  /** Words a single entry must have to be the whole thing. The usual spread isn't one of them. */
  needs: string[];
  /** The kind of bread; null for foods that are only listed together ("rice and beans"). */
  bread: BreadKind | null;
};
type BreadKind = "bagel" | "sandwich" | "wrap" | "toast" | "panini";

// ---------- Fillings ----------

type Filling = BuildPart & { spread?: "cream cheese" | "mayonnaise"; isSpread?: boolean };
const oz = (name: string, amount: number, more: Partial<Filling> = {}): Filling => ({ name, amount, unit: "oz", ...more });
const spoons = (name: string, amount: number, more: Partial<Filling> = {}): Filling => ({ name, amount, unit: "tbsp", ...more });
const SMOKED_SALMON = oz("smoked salmon", 2, { spread: "cream cheese" });
const deli = (name: string, entry?: string): Filling => ({ name, ...SANDWICH_DELI, spread: "mayonnaise", entry });
const CREAM_CHEESE = spoons("cream cheese", THICK_SPREAD_TBSP, { isSpread: true });
const MAYO = spoons("mayonnaise", 1, { isSpread: true });
const meat = (name: string, more: Partial<Filling> = {}): Filling => ({ name, ...SANDWICH_PROTEIN, ...more });
/** "Veggies" with no detail (B3). */
const VEGGIES = /^((fresh|raw|mixed|sandwich|salad|some) )*(veggies|veg|vegetables?)$/;
const VEGGIE_FOODS = ["lettuce", "tomato", "onion"];

/** In a sandwich, plain "turkey" and "roast beef" are the sliced deli kind. First match wins; each is the whole name. */
const FILLINGS: [RegExp, (name: string) => Filling][] = [
  [/^((cold|hot)[- ]smoked salmon|smoked salmon|nova( lox| salmon)?|lox|gravlax)$/, () => SMOKED_SALMON],
  [/^((deli|sliced|smoked|honey) )*turkey( breast)?$/, () => deli("deli turkey", "2706215")],
  [/^((deli|sliced) )*roast beef$/, () => deli("deli roast beef", "174570")],
  [/^((deli|sliced|smoked|honey|black forest) )*ham$/, () => deli("ham", "2705878")],
  [/^prosciutto$/, () => deli("prosciutto", "2705879")],
  [/^((deli|sliced|hard|genoa) )*salami$/, () => deli("salami", "2706195")],
  [/^(bologna|pastrami|corned beef|mortadella|pepperoni)$/, (n) => deli(n)],
  [/^((tuna|egg|chicken|ham|turkey) salad)$/, (n) => ({ name: n, amount: 0.5, unit: "cup", grams: 110 })],
  [/^(sliced )?chicken( breast)?$/, () => meat("grilled chicken", { cooked: true })],
  [/^(canned )?tuna$/, () => meat("canned tuna")],
  [
    /^((grilled|roast|roasted|baked|fried|crispy|shredded|pulled|sliced|cooked) )*(chicken|turkey|steak|beef|pork|fish|salmon|cod|shrimp|lamb|tuna)( breast| thigh| fillet)?$/,
    (n) => meat(n, { cooked: true }),
  ],
  [/^((fried|scrambled|boiled|hard[- ]boiled|poached) )?eggs?$/, (n) => ({ name: n, amount: 1, unit: null })],
  [/^turkey bacon$/, (n) => ({ name: n, amount: 3, unit: "slice", grams: 24, entry: "2706135" })],
  [/^bacon$/, () => ({ name: "cooked bacon", amount: 3, unit: "slice", grams: 24, entry: "2705889" })],
  [/^cream cheese$/, () => CREAM_CHEESE],
  [/^(american|cheddar|swiss|provolone|mozzarella|gouda|brie|feta|goat|pepper jack|monterey jack)( cheese)?$/, (n) => ({ name: /cheese$/.test(n) ? n : `${n} cheese`, ...SANDWICH_CHEESE })],
  // B4: plain "cheese" in a sandwich is a slice of cheddar; American is among its choices.
  [/^((sliced|melted) )?cheese$/, () => ({ name: "cheddar cheese", ...SANDWICH_CHEESE })],
  [/^grilled cheese$/, () => ({ name: "cheddar cheese", amount: 2, unit: "slice", grams: 42 })],
  [/^(peanut|almond|cashew) butter$/, (n) => spoons(n, THICK_SPREAD_TBSP, { isSpread: true })],
  [/^hummus$/, (n) => spoons(n, THICK_SPREAD_TBSP, { isSpread: true })],
  [/^(jelly|jam)$/, (n) => spoons(n, 1)],
  [/^mayo(nnaise)?$/, () => MAYO],
  [/^(butter|butterhead|bibb) lettuce$/, () => ({ name: "lettuce", amount: 0.5, unit: "cup", grams: 17 })],
  [/^(butter|mustard|pesto|aioli)$/, (n) => spoons(n, 1, { isSpread: true })],
];
/** One other food, sized as a dish's part (L10): "tomato", "red onion". */
const ONE_FOOD = /^((fresh|sliced|diced|raw|cooked|grilled|roasted|red|green|black|white|brown|baby|cherry|pickled|bell|sour|soy|hot) )?[a-zñ]+$/;

function filling(name: string, anyName = false): Filling | null {
  const known = FILLINGS.find(([re]) => re.test(name));
  if (known) return known[1](name);
  // "BBQ chicken": its sauce is added when the food is matched (B5).
  if (sauceOf(name) && (anyName || /^(grilled |pulled |shredded )?(bbq|barbecued?|barbeque|teriyaki|buffalo)( [a-z]+){1,2}$/.test(name))) return meat(name, { cooked: true });
  if ((!anyName && !ONE_FOOD.test(name)) || /^(garlic|ginger)$/.test(name)) return null;
  // B3's amounts, then the general sizes of a dish's parts (L10) for foods it doesn't name.
  const own = sandwichPortion(name);
  if (own) return { name, ...own, ...(own.atRestaurant ? { cooked: true } : {}) };
  if (!partKind(name)) return null;
  const share = sizeParts([{ name, amount: null, unit: null }])[0]!;
  return { name, amount: share.amount, unit: share.unit, grams: share.grams };
}

const JOIN = /\s*(?:,|&|\+|\b(?:and|with|plus)\b)\s*/;

/** The foods in "ham and cheese" or "turkey avocado", with the words used; null when any word isn't one of them. */
function fillingsIn(text: string): { said: string; food: Filling }[] | null {
  const out: { said: string; food: Filling }[] = [];
  for (const chunk of text.split(JOIN).filter(Boolean)) {
    let rest = chunk.split(" ");
    while (rest.length > 0) {
      if (VEGGIES.test(rest.join(" "))) {
        out.push(...VEGGIE_FOODS.map((v) => ({ said: v, food: filling(v)! })));
        break;
      }
      let n = rest.length;
      let food: Filling | null = null;
      // The longest name first: "peanut butter" before "butter".
      while (n > 0 && !(food = filling(rest.slice(0, n).join(" ")))) n--;
      if (!food) return null;
      out.push({ said: rest.slice(0, n).join(" "), food });
      rest = rest.slice(n);
    }
  }
  return out;
}

// ---------- Names ----------

const BREAD = "bagels?|sandwich(?:es)?|wraps?|toasts?|paninis?|panini sandwich(?:es)?";
const GRAIN = "whole wheat|wheat|white|rye|sourdough|ciabatta|multigrain|pumpernickel";
/** Toppings of the bread itself, which USDA doesn't tell apart. */
const PLAIN_BREAD = "plain|everything|sesame(?: seed)?|poppy(?: seed)?|onion";
const NAME = new RegExp(`^(?:(.+?) )??(?:(${GRAIN}) |(?:${PLAIN_BREAD}) )?(${BREAD})(?: on (${GRAIN})(?: bread| toast)?)?(?: with (.+))?$`);
const NO_SPREAD = /\b(?:and |with )?(?:no|without) (?:mayo(?:nnaise)?|cream cheese|spread|butter|sauce)\b/g;

const tidy = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bw\/\s*/g, "with ")
    .replace(/\s*&\s*/g, " and ")
    .replace(/[()]/g, " ")
    .replace(/\b(toasted|homemade|open[- ]faced?|extra|small|medium|large|big|regular)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(a|an|one|my|the|half an?) /, "")
    // "Avocado on toast", "lox on a bagel".
    .replace(new RegExp(`^(.+) on (?:an? )?((?:(?:${GRAIN}|${PLAIN_BREAD}) )?(?:bagel|toast))$`), "$1 $2");

const kindOf = (word: string): BreadKind =>
  word.startsWith("panini") ? "panini" : word.startsWith("bagel") ? "bagel" : word.startsWith("wrap") ? "wrap" : word.startsWith("toast") ? "toast" : "sandwich";

/** B4: bread nobody named a kind for. */
export const SANDWICH_BREAD_NAME = "sandwich bread";
/** One whole bread: a bagel, a tortilla, a slice of toast, or a sandwich's two slices. */
function breadPart(kind: BreadKind, grain: string | undefined): BuildPart {
  const wheat = grain === "wheat" && kind !== "bagel" ? "whole wheat" : grain;
  if (kind === "bagel") return { name: wheat && wheat !== "white" ? `${wheat} bagel` : "bagel", amount: 1, unit: null };
  if (kind === "wrap") return { name: wheat === "whole wheat" ? "whole wheat tortilla" : "flour tortilla", amount: 1, unit: null };
  if (kind === "toast") return { name: wheat ? `toasted ${wheat} bread` : "toast", amount: 1, unit: "slice" };
  // B4: "bread" in a sandwich is sandwich bread, white first and wheat among its choices.
  return { name: wheat ? `${wheat} bread` : SANDWICH_BREAD_NAME, ...SANDWICH_BREAD };
}

/** The parts of a sandwich-style name; null when it isn't one or has a word that isn't a known filling. */
export function sandwichBuild(name: string): Build | null {
  const all = tidy(name);
  const text = all.replace(NO_SPREAD, " ").replace(/\s+/g, " ").trim();
  const m = NAME.exec(text);
  if (!m) return null;
  const [, before, grain, bread, on, after] = m;
  // "Toast and eggs" and "eggs and toast" aren't named as one food.
  if (before && /\b(and|with|plus)$|,$/.test(before)) return null;
  const kind = kindOf(bread!);
  // USDA has egg bagels: the bread, not an egg on it.
  if (kind === "bagel" && !after && /^eggs?$/.test(before ?? "")) return null;
  const found = fillingsIn([before, after].filter(Boolean).join(", "));
  if (!found || found.length === 0) return null;
  // Salmon on a bagel is the smoked kind.
  const foods = found.map((f) => (kind === "bagel" && f.said === "salmon" ? SMOKED_SALMON : f.food));
  const usual = foods.find((f) => f.spread)?.spread;
  const addSpread = usual && text === all && !foods.some((f) => f.isSpread);
  const parts = [breadPart(kind, grain ?? on), ...foods, ...(addSpread ? [usual === "cream cheese" ? CREAM_CHEESE : MAYO] : [])];
  return { parts: shareMeat(unique(parts)), needs: [...foodWords(bread!), ...found.flatMap((f) => needed(f.said))], bread: kind };
}

/** The parts of a typed search that names more than one food: a sandwich-style name, or "rice and beans". */
export function searchBuild(query: string): Build | null {
  const sandwich = sandwichBuild(query);
  if (sandwich) return sandwich;
  const text = tidy(query);
  if (!JOIN.test(text)) return null;
  const chunks = text.split(JOIN).filter(Boolean);
  const foods = chunks.map((c): { said: string; food: BuildPart }[] | null => {
    const bread = new RegExp(`^(?:(${GRAIN}) |(?:${PLAIN_BREAD}) )?(bagel|toast)$`).exec(c);
    return bread ? [{ said: c, food: breadPart(kindOf(bread[2]!), bread[1]) }] : fillingsIn(c);
  });
  if (foods.length < 2 || foods.some((f) => !f || f.length === 0)) return null;
  const found = foods.flatMap((f) => f!);
  const parts = unique(found.map((f) => f.food));
  return parts.length < 2 ? null : { parts, needs: found.flatMap((f) => foodWords(f.said)), bread: null };
}

const unique = (parts: BuildPart[]): BuildPart[] =>
  parts
    .filter((p, i) => parts.findIndex((x) => x.name === p.name) === i)
    .map(({ name, amount, unit, grams, entry, cooked, atRestaurant }) => ({
      name,
      amount,
      unit,
      ...(grams ? { grams } : {}),
      ...(entry ? { entry } : {}),
      ...(cooked ? { cooked } : {}),
      ...(atRestaurant ? { atRestaurant } : {}),
    }));

/** Two cooked meats share one sandwich's amount, and so do two deli meats (B3). */
function shareMeat(parts: BuildPart[]): BuildPart[] {
  const part = (n: number, of: number) => Math.round((n / of) * 100) / 100;
  return parts.map((p) => {
    const n = parts.filter((o) => o.atRestaurant && o.atRestaurant === p.atRestaurant).length;
    return n < 2 ? p : { ...p, amount: part(p.amount!, n), atRestaurant: part(p.atRestaurant!, n) };
  });
}

/** "Bagel + Smoked salmon + Cream cheese". */
export const buildLabel = (build: Build) => build.parts.map((p) => p.name.charAt(0).toUpperCase() + p.name.slice(1)).join(" + ");

// ---------- A single entry that is the whole thing ----------

/** Lox and nova are smoked salmon; mayo is mayonnaise. */
const sameWords = (words: string[]) =>
  words.flatMap((w) => (/^(lox|nova|gravlax)$/.test(w) ? ["salmon"] : w === "mayo" ? ["mayonnaise"] : w === "jam" ? ["jelly"] : w === "smoked" ? [] : [w]));
/** How it was cut or cooked doesn't have to be in the entry's name. */
const needed = (said: string) => foodWords(said).filter((w) => !/^(deli|sliced|honey|cooked|breast|fillet|canned|cold|hot|fresh|diced|cheese)$/.test(w) || said === "cheese" || said === "cream cheese");
/** Made with or flavored like the food: crackers, a seasoning, a dip. */
const NOT_A_MEAL = /\b(crackers?|seasoning|blend|dip|spread|chips?|crisps?|croutons?|cand(y|ies)|gum|sauce|dressing|soup|bites?|herring|french toast|flavou?r(ed)?)\b/i;
/** Another main filling than the ones asked for: "turkey and ham" isn't a ham sandwich. */
const MAINS = foodWords("turkey ham chicken beef pork bacon salami pastrami sausage tuna salmon fish egg peanut almond cashew jelly hot dog steak salad");
/** A packaged one has at least its bread's calories. */
const FLOOR: Record<BreadKind, number> = { bagel: 200, sandwich: 200, wrap: 200, panini: 200, toast: 120 };

/** Whether one entry is everything asked for, so nothing has to be built. */
export function isCombined(build: Build, food: Pick<FoodItem, "name" | "sourceName" | "source" | "generic" | "servingLabel" | "calories">): boolean {
  const name = `${food.name} ${food.sourceName ?? ""}`;
  const has = sameWords(foodWords(name));
  const needs = sameWords(build.needs);
  if (!needs.every((w) => has.includes(w))) return false;
  // The user's own saved food is what they called it.
  if (food.source === "manual") return true;
  if (build.bread === "sandwich" && has.includes("wrap")) return false;
  if (NOT_A_MEAL.test(name) || has.some((w) => MAINS.includes(w) && !needs.includes(w))) return false;
  return Boolean(food.generic) || !build.bread || food.servingLabel === "100 g" || food.calories >= FLOOR[build.bread];
}

/** What to offer as "Build it" for a search: its foods, when no single entry found is all of them (L10). */
export function offeredBuild(query: string, outcome: FoodSearchOutcome): Build | null {
  // The parts are looked up too, so there's nothing to build from while search isn't working.
  if (outcome.offline || outcome.failed) return null;
  const build = searchBuild(query);
  return build && ![...outcome.local, ...outcome.remote].some((f) => isCombined(build, f)) ? build : null;
}

/** The parts as foods for the list, for `amount` of it ("2 turkey sandwiches"), each marked to check. */
export function buildFoods(build: Build, whole: Partial<Whole> = {}) {
  const times = whole.amount && /^(|whole|each|slices?|pieces?|servings?|small|medium|large|regular|bagels?|sandwich(es)?|wraps?|paninis?|toasts?)$/i.test((whole.unit ?? "").trim()) ? whole.amount : 1;
  const round = (n: number) => Math.round(n * 100) / 100;
  // A restaurant's oil and "greasy" are for what was cooked, once.
  const cooked = build.parts.find((p) => p.cooked);
  return build.parts.map((p) => ({
    name: p.name,
    brand: null,
    amount: p.amount == null ? null : round((whole.restaurant && p.atRestaurant ? p.atRestaurant : p.amount) * times),
    unit: p.unit,
    confidence: 1,
    typical: true,
    ...(build.bread ? { dish: dishName(build.bread) } : {}),
    ...(p.grams ? { grams: round(p.grams * times) } : {}),
    ...(p.entry ? { entry: p.entry } : {}),
    ...(whole.size ? { size: whole.size } : {}),
    ...(p === cooked && whole.restaurant ? { restaurant: true, part: true } : {}),
    ...(p === cooked && whole.fat ? { fat: whole.fat } : {}),
  }));
}
type Whole = { amount: number | null; unit: string | null; size?: "small" | "large"; restaurant?: boolean; fat?: "greasy" | "fried" };

// ---------- A sandwich described with its parts ----------

/** The dish whose listed parts get a sandwich's portions (B2, B3). */
export const SANDWICH_DISH = /\b(sandwich(?:es)?|wraps?|subs?|hoagies?|paninis?)\b/i;
export const BREAD_FOOD = /\b(bread|toast|buns?|rolls?|baguettes?|ciabattas?|focaccia|croissants?|brioche|pitas?|naan|bagels?|tortillas?|wraps?|sourdough|rye)$/i;
/** "Buttered bread", "bread that was buttered", "toasted with butter"; not buttered noodles or peanut butter. */
const BUTTERED =
  /(?<!\b(?:not|no) )\bbuttered\b(?! (?:noodles?|corn|pasta|popcorn|rice|peas|potato(?:es)?|veg\w*))|\b(?:toasted|grilled) (?:with|in) butter\b|\bbuttery (?:\w+ )?(?:bread|toast|buns?|rolls?)\b|\b(?:bread|toast|bun|roll)s? (?:with|and) butter\b/i;

export type SandwichFood = DescribedFood & { typical?: true; grams?: number; entry?: string; restaurant?: boolean; part?: boolean; fat?: "greasy" | "fried"; offers?: number[]; sauce?: number };

/** One sandwich's bread as named, or its usual one: 2 slices, or 1 roll, bun or wrap (B3, B4). */
function breadOf(named: string | null, dish: string): Pick<SandwichFood, "name" | "amount" | "unit" | "grams" | "entry"> {
  const name = (named ?? "").toLowerCase().replace(/\b(un)?butter(ed|y)\b|\b(toasted|grilled|sliced|slices? of|plain|regular|white sandwich)\b/g, " ").replace(/\s+/g, " ").trim();
  const one = { amount: 1, unit: null };
  if (/^wraps?/i.test(dish) ? /^((flour )?(tortillas?|wraps?))?$/.test(name) : /^(tortillas?|wraps?)$/.test(name)) return { name: "flour tortilla", ...one };
  if (/^(hoagie|sub) (roll|bun|bread)s?$/.test(name) || (/^(sub|hoagie)/i.test(dish) && /^(rolls?|buns?|bread)?$/.test(name))) return { name: "hoagie roll", entry: "2707663", grams: 80, ...one };
  if (/^(hamburger )?buns?$/.test(name)) return { name: "hamburger bun", entry: "2707657", grams: 50, ...one };
  if (/^(white )?rolls?$/.test(name)) return { name: "white roll", entry: "2707654", grams: 50, ...one };
  if (/^(sandwich )?(bread|toast)?$/.test(name)) return { name: SANDWICH_BREAD_NAME, ...SANDWICH_BREAD };
  if (/\b(bread|toast|sourdough|rye|ciabatta|pumpernickel)$/.test(name)) return { name: `${name.replace(/ ?(bread|toast)$/, "").replace(/^wheat$/, "whole wheat")} bread`, ...SANDWICH_BREAD };
  return { name, ...one };
}

/**
 * "BBQ chicken sandwich with avocado, veggies and buttered bread", split by the AI: each part with a sandwich's amount
 * (B2, B3), "veggies" as greens, tomato and onion, the bread it needs, and the butter on it. Amounts the user wrote are
 * kept (P3). Foods it doesn't know stay as they were. times: "2 sandwiches".
 */
export function sandwichFoods<T extends DescribedFood>(parts: T[], said: { dish: string; words: string; restaurant: boolean; times: number }): (T & SandwichFood)[] {
  const round = (n: number) => Math.round(n * 100) / 100;
  const buttered = BUTTERED.test(said.words);
  const plain = (f: T): T & SandwichFood => {
    // A restaurant's oil is for what was cooked (F6), and butter on the bread isn't "greasy".
    const { restaurant: _r, part: _p, ...rest } = f as T & SandwichFood;
    return rest as T & SandwichFood;
  };
  const listed = (name: string) => parts.some((p) => foodWords(p.name).some((w) => foodWords(name).includes(w)));
  const split = parts.flatMap((f): { f: T; food: Filling | null }[] => {
    const name = f.name.toLowerCase().trim();
    if (VEGGIES.test(name)) return VEGGIE_FOODS.filter((v) => !listed(v)).map((v) => ({ f: { ...f, name: v, amount: null, unit: null }, food: filling(v) }));
    return [{ f, food: BREAD_FOOD.test(name) ? null : filling(name, true) }];
  });
  // Two cooked meats share one sandwich's amount, and so do two deli meats.
  const sharing = (food: Filling) => split.filter((s) => s.food?.atRestaurant === food.atRestaurant && !isMeasured(s.f, "protein")).length;
  let hasBread = false;
  const out = split.flatMap(({ f, food }): (T & SandwichFood)[] => {
    if (BREAD_FOOD.test(f.name.trim())) {
      hasBread = true;
      const usual = breadOf(f.name, said.dish);
      const { fat: _fat, ...own } = plain(f);
      const bread = { ...own, ...usual, typical: true as const, ...(usual.amount ? { amount: usual.amount * said.times } : {}), ...(usual.grams ? { grams: usual.grams * said.times } : {}) } as unknown as T & SandwichFood;
      if (f.amount != null && (f.unit || f.amount >= 2)) {
        const { typical: _t, grams: _g, ...stated } = bread;
        return [{ ...stated, amount: f.amount, unit: f.unit ?? usual.unit } as T & SandwichFood];
      }
      return [bread];
    }
    if (!food) return [f];
    const cooked = Boolean(food.cooked && said.restaurant);
    const own = cooked ? { ...f, restaurant: true, part: true } : plain(f);
    const named = { ...own, name: food.name, ...(food.entry ? { entry: food.entry } : {}) };
    if (isMeasured(f, partKind(f.name))) return [named];
    const one = (said.restaurant && food.atRestaurant) || food.amount;
    const share = food.atRestaurant ? said.times / sharing(food) : said.times;
    return [
      {
        ...named,
        amount: one == null ? null : round(one * share),
        unit: food.unit,
        typical: true,
        ...(food.grams ? { grams: round(food.grams * share) } : {}),
        ...(food.name === "butter" ? { offers: BUTTER_TBSP.map((t) => t * said.times) } : {}),
      },
    ];
  });
  const add = (food: Omit<SandwichFood, "brand" | "confidence">) => ({ brand: null, confidence: 1, typical: true, ...food }) as unknown as T & SandwichFood;
  if (!hasBread) {
    const bread = breadOf(null, said.dish);
    out.push(add({ ...bread, amount: bread.amount! * said.times, ...(bread.grams ? { grams: bread.grams * said.times } : {}) }));
  }
  if (buttered && !out.some((f) => /^butter$/i.test(f.name))) {
    out.push(add({ name: "butter", amount: BUTTER_TBSP[0]! * said.times, unit: "tbsp", grams: 14 * said.times, offers: BUTTER_TBSP.map((t) => t * said.times) }));
  }
  return out;
}

/** B3: a sandwich's ounces of a meat; null for what it counts otherwise. */
export function sandwichMeatOunces(name: string, restaurant: boolean): number | null {
  const food = filling(name.toLowerCase().trim(), true);
  return food?.unit === "oz" ? ((restaurant && food.atRestaurant) || food.amount) : null;
}

/** Meats B3 covers that the general kinds of food don't name. */
const SANDWICH_MEAT = /\b(bacon|sausages?|salami|bologna|pastrami|corned beef|mortadella|pepperoni|prosciutto|lox|nova|meatballs?)$/i;
/** B3's list, for a food added to a sandwich afterwards: a meat, cheese, avocado, greens, tomato, onion, a spread or a sauce. */
export function isSandwichPart(name: string): boolean {
  const n = name.toLowerCase().trim();
  if (/\b(and|with|n|mac|grilled) /.test(n) && /\bcheese$/.test(n)) return false;
  return sandwichPortion(n) != null || SANDWICH_MEAT.test(n) || VEGGIES.test(n);
}

/** A food added to a sandwich afterwards, at a sandwich's amount (B2, B3). */
export const asSandwichPart = <T extends DescribedFood>(food: T, restaurant: boolean): (T & SandwichFood)[] =>
  // Without a bread among them, the sandwich's own is added last.
  sandwichFoods([food], { dish: "sandwich", words: "", restaurant, times: 1 }).slice(0, -1);

/** The foods named in a sandwich's own name: "bbq chicken and cheddar" → both. */
export const namedFillings = (name: string): string[] | null => fillingsIn(name.toLowerCase().trim())?.map((f) => f.food.name) ?? null;

// ---------- A description the AI split ----------

/** Every sandwich-style name written in a description: "smoked salmon bagel", "turkey sandwich with mayo". */
function namesIn(text: string): string[] {
  const out: string[] = [];
  for (const clause of text.toLowerCase().replace(/\bw\/\s*/g, "with ").split(/[;\n]|\.(?!\d)|\b(?:then|plus|also)\b/)) {
    for (const m of clause.matchAll(new RegExp(`\\b(?:${BREAD})(?: on (?:${GRAIN})(?: bread)?)?(?![a-z])`, "g"))) {
      const before = clause.slice(0, m.index).split(",").at(-1)!.trim().split(/\s+/).filter(Boolean).slice(-8);
      const list = /^\s+with\s+(.+)$/.exec(clause.slice(m.index + m[0].length))?.[1]?.trim() ?? "";
      // The list as written, then without its last foods, then none: "with lox and cream cheese and a coffee".
      const lists: string[] = [];
      for (let l = list; l; l = l.replace(/(^|\s*,\s*(and\s+)?|\s+and\s+)(?:(?!,|\band\b).)*$/, "")) lists.push(l);
      const names = [...lists.map((l) => ` with ${l}`), ""].flatMap((end) => [...before.keys(), before.length].map((i) => [...before.slice(i), m[0]].join(" ") + end));
      const name = names.find((n) => sandwichBuild(n));
      if (name) out.push(name);
    }
  }
  return out;
}

/**
 * One sandwich the AI returned as several foods ("bagel", "smoked salmon") as one food again, marked `split`, so it
 * gets its usual amounts and spread. Foods with amounts of their own are left as the user wrote them.
 */
export function joinSandwiches<T extends DescribedFood>(text: string, foods: T[]): (T & { split?: boolean })[] {
  let out: (T & { split?: boolean })[] = foods;
  for (const name of namesIn(text)) {
    const words = foodWords(name);
    const isBread = (f: T) => new RegExp(`\\b(${BREAD}|bread|tortilla|${GRAIN})$`, "i").test(f.name.trim());
    // "Sourdough bread" is the sourdough of "turkey sourdough sandwich".
    const own = (f: T) => foodWords(f.name.trim().replace(new RegExp(`^(${GRAIN}) bread$`, "i"), "$1"));
    const mine = out.filter((f) => !f.brand && !f.split && own(f).length > 0 && own(f).every((w) => words.includes(w)));
    const bread = mine.find(isBread);
    if (!bread || mine.length < 2 || mine.some((f) => f !== bread && (f.unit || (f.amount ?? 1) > 1))) continue;
    // Foods it would leave out ("… and bread that was buttered") are its parts too: see sandwichFoods.
    const left = out.filter((f) => !mine.includes(f));
    const more = BUTTERED.test(text) || left.some((f) => partKind(f.name) || BREAD_FOOD.test(f.name.trim()) || /\bbutter$/i.test(f.name.trim()) || VEGGIES.test(f.name.toLowerCase().trim()));
    if (more && new RegExp(`${SANDWICH_DISH.source}[^,;.]*? with\\b`, "i").test(text)) continue;
    const whole = { ...bread, name, confidence: Math.min(...mine.map((f) => f.confidence)), split: true };
    out = out.flatMap((f) => (f === mine[0] ? [whole] : mine.includes(f) ? [] : [f]));
  }
  return out;
}
