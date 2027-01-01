/**
 * Sandwich-style names (L10): "smoked salmon bagel" is a bread plus its fillings. A combined USDA entry is used when
 * there is one; otherwise the bread, the filling and the usual spread are logged as parts, each marked to check.
 */
import type { DescribedFood } from "@/server/describe/types";
import { partKind, sizeParts } from "@/utils/dishParts";
import type { FoodSearchOutcome } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords } from "@/utils/foodWords";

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
const deli = (name: string, entry?: string) => oz(name, 2, { spread: "mayonnaise", entry });
const CREAM_CHEESE = spoons("cream cheese", 2, { isSpread: true });
const MAYO = spoons("mayonnaise", 1, { isSpread: true });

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
  [/^(sliced )?chicken( breast)?$/, () => oz("grilled chicken", 4, { cooked: true })],
  [/^(canned )?tuna$/, () => oz("canned tuna", 4)],
  [
    /^((grilled|roast|roasted|baked|fried|crispy|shredded|pulled|sliced|cooked) )*(chicken|turkey|steak|beef|pork|fish|salmon|cod|shrimp|lamb|tuna)( breast| thigh| fillet)?$/,
    (n) => oz(n, 4, { cooked: true }),
  ],
  [/^((fried|scrambled|boiled|hard[- ]boiled|poached) )?eggs?$/, (n) => ({ name: n, amount: 1, unit: null })],
  [/^turkey bacon$/, (n) => ({ name: n, amount: 3, unit: "slice", grams: 24, entry: "2706135" })],
  [/^bacon$/, () => ({ name: "cooked bacon", amount: 3, unit: "slice", grams: 24, entry: "2705889" })],
  [/^cream cheese$/, () => CREAM_CHEESE],
  [/^(american|cheddar|swiss|provolone|mozzarella|gouda|brie|feta|goat|pepper jack|monterey jack)( cheese)?$/, (n) => oz(/cheese$/.test(n) ? n : `${n} cheese`, 1)],
  [/^cheese$/, () => oz("cheese", 1)],
  [/^grilled cheese$/, () => oz("cheese", 2)],
  [/^(peanut|almond|cashew) butter$/, (n) => spoons(n, 2, { isSpread: true })],
  [/^hummus$/, (n) => spoons(n, 2, { isSpread: true })],
  [/^(jelly|jam)$/, (n) => spoons(n, 1)],
  [/^mayo(nnaise)?$/, () => MAYO],
  [/^(butter|mustard|pesto|aioli)$/, (n) => spoons(n, 1, { isSpread: true })],
];
/** One other food, sized as a dish's part (L10): "tomato", "red onion". */
const ONE_FOOD = /^((fresh|sliced|diced|raw|cooked|grilled|roasted|red|green|black|white|brown|baby|cherry|pickled|bell|sour|soy|hot) )?[a-zñ]+$/;

function filling(name: string): Filling | null {
  const known = FILLINGS.find(([re]) => re.test(name));
  if (known) return known[1](name);
  if (!ONE_FOOD.test(name) || !partKind(name) || /^(garlic|ginger)$/.test(name)) return null;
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
const GRAIN = "whole wheat|wheat|white|rye|sourdough|multigrain|pumpernickel";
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

/** One whole bread: a bagel, a tortilla, a slice of toast, or a sandwich's two slices. */
function breadPart(kind: BreadKind, grain: string | undefined): BuildPart {
  const wheat = grain === "wheat" && kind !== "bagel" ? "whole wheat" : grain;
  if (kind === "bagel") return { name: wheat && wheat !== "white" ? `${wheat} bagel` : "bagel", amount: 1, unit: null };
  if (kind === "wrap") return { name: wheat === "whole wheat" ? "whole wheat tortilla" : "flour tortilla", amount: 1, unit: null };
  if (kind === "toast") return { name: wheat ? `toasted ${wheat} bread` : "toast", amount: 1, unit: "slice" };
  return { name: `${wheat ?? "white"} bread`, amount: 2, unit: "slice" };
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
  return { parts: unique(parts), needs: [...foodWords(bread!), ...found.flatMap((f) => needed(f.said))], bread: kind };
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
    .map(({ name, amount, unit, grams, entry, cooked }) => ({ name, amount, unit, ...(grams ? { grams } : {}), ...(entry ? { entry } : {}), ...(cooked ? { cooked } : {}) }));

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
    amount: p.amount == null ? null : round(p.amount * times),
    unit: p.unit,
    confidence: 1,
    typical: true,
    ...(p.grams ? { grams: round(p.grams * times) } : {}),
    ...(p.entry ? { entry: p.entry } : {}),
    ...(whole.size ? { size: whole.size } : {}),
    ...(p === cooked && whole.restaurant ? { restaurant: true, part: true } : {}),
    ...(p === cooked && whole.fat ? { fat: whole.fat } : {}),
  }));
}
type Whole = { amount: number | null; unit: string | null; size?: "small" | "large"; restaurant?: boolean; fat?: "greasy" | "fried" };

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
    const isBread = (f: T) => new RegExp(`\\b(${BREAD}|bread|tortilla)$`, "i").test(f.name.trim());
    const mine = out.filter((f) => !f.brand && !f.split && foodWords(f.name).length > 0 && foodWords(f.name).every((w) => words.includes(w)));
    const bread = mine.find(isBread);
    if (!bread || mine.length < 2 || mine.some((f) => f !== bread && (f.unit || (f.amount ?? 1) > 1))) continue;
    const whole = { ...bread, name, confidence: Math.min(...mine.map((f) => f.confidence)), split: true };
    out = out.flatMap((f) => (f === mine[0] ? [whole] : mine.includes(f) ? [] : [f]));
  }
  return out;
}
