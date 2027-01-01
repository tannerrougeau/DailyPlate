/**
 * The choices for a described food (B1): its best match and distinct alternatives in other forms or preparations. Common
 * sandwich foods have a list of their own, everyday form first (B4); other foods use the search, without near-repeats.
 * Also the sauce that "BBQ chicken" comes with when the entry used for it has none (B5).
 */
import everyday from "@/data/everydayForms.json";
import type { DescribedFood } from "@/server/describe/types";
import { unsureChoices } from "@/utils/brandMatch";
import { partKind } from "@/utils/dishParts";
import { shortName } from "@/utils/foodName";
import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { foodWords, queryKey } from "@/utils/foodWords";

/** usual: from the list of everyday forms, not the search. */
export type FoodChoice = { food: FoodItem; label: string; usual?: boolean };

const FORMS = everyday.forms as Record<string, { id: string; label: string }[]>;
const FOODS = everyday.foods as unknown as Record<string, FoodItem>;
const PORTIONS = everyday.portions as Record<string, FoodPortion[]>;

// ---------- Sauced proteins (B5) ----------

const SAUCES = { barbecue: /\b(bbq|barbecued?|barbeque)\b/i, teriyaki: /\bteriyaki\b/i, buffalo: /\bbuffalo\b/i };
type Sauce = keyof typeof SAUCES;
/** What the meat in "BBQ chicken" gets, in tablespoons. */
export const SAUCE_TBSP = 2;
/** About the weight of a tablespoon. */
const TBSP_GRAMS = 17;

const sauceIn = (name: string) => (Object.keys(SAUCES) as Sauce[]).find((s) => SAUCES[s].test(name)) ?? null;
/** "BBQ chicken" → barbecue, "teriyaki salmon" → teriyaki; null for the sauce itself, a dry rub and other foods. */
export function sauceOf(name: string): Sauce | null {
  return partKind(name) === "protein" && !/\b(rub|rubbed|seasoned|no sauce|without sauce)\b/i.test(name) ? sauceIn(name) : null;
}
/** "BBQ chicken" → "chicken": what to look for when USDA has no sauced entry. */
export const withoutSauce = (name: string) =>
  Object.values(SAUCES).reduce((n, re) => n.replace(re, " "), name).replace(/\s+/g, " ").trim();
/** The sauce said for one food is also listed on its own. */
export const isSauceFor = (meat: string, other: string) => {
  const sauce = sauceOf(meat);
  return sauce != null && /\bsauce$/i.test(other.trim()) && SAUCES[sauce].test(other);
};

/** USDA's "rotisserie, BBQ" is the seasoning; "Barbecue chicken" and "with sauce" have the sauce in them. */
const hasSauce = (name: string) => /\b(bbq|barbecued?|barbeque|teriyaki|buffalo|glazed|(with|in) ([a-z]+ )?sauce)\b/i.test(name) && !/\b(rotisserie|no sauce|without sauce|seasoned|rub)\b/i.test(name);

/** The sauce to add to a described food, unless the entry already includes it or the user listed it (`sauce: 0`). */
export function addedSauce(said: { name: string; sauce?: number }, entry: Pick<FoodItem, "name">): { food: FoodItem; tbsp: number; grams: number } | null {
  const sauce = sauceOf(said.name);
  const tbsp = said.sauce ?? SAUCE_TBSP;
  if (!sauce || tbsp <= 0 || hasSauce(entry.name)) return null;
  return { food: FOODS[FORMS[`${sauce} sauce`]![0]!.id]!, tbsp, grams: tbsp * TBSP_GRAMS };
}

// ---------- Choices (B1) ----------

/** The list a food's choices come from: "bbq chicken breast" → "barbecue chicken". */
function formsKey(name: string): string {
  const bread = /^(?:toasted )?(sourdough|ciabatta|pumpernickel|rye)(?: bread)?$/i.exec(name.trim());
  if (bread) return `${bread[1]!.toLowerCase()} bread`;
  const sauce = sauceOf(name);
  return sauce && /^chicken( breast)?$/i.test(withoutSauce(name)) ? `${sauce} chicken` : queryKey(name);
}
/** The everyday forms of a food, most usual first; none for foods without a list. */
export const everydayForms = (name: string): FoodChoice[] => (FORMS[formsKey(name)] ?? []).map(({ id, label }) => ({ food: FOODS[id]!, label, usual: true }));
/** B1: a bread named by its kind ("sourdough"): the choices are its slice sizes, not other breads. */
export const isNamedBread = (name: string): boolean => {
  const key = formsKey(name);
  return key.endsWith(" bread") && key !== "sandwich bread" && key in FORMS;
};
/** USDA's portions for a listed food, known without a lookup. */
export const knownPortions = (food: Pick<FoodItem, "source" | "sourceId">): FoodPortion[] | null => (food.source === "usda" ? (PORTIONS[food.sourceId] ?? null) : null);

/** Words that don't make it another form: the cut, the skin, the grade, how the sample was taken. */
const SAME_FORM = new Set(
  foodWords(
    "and or with without from to as of in on not no only eaten skin meat bone boneless skinless broilers fryers broiler back breast drumstick thigh wing leg neck quarter light dark fillet filet piece portion cooked prepared commercially commercial nfs ns regular plain added fat sodium salt reduced low trimmed separable lean all grades choice select prime toasted classic original natural premium fresh style hass peeled stick heated microwave conventional oven",
  ),
);
/** What sets a food apart from another: "rotisserie chicken" whichever the part. */
function form(food: FoodItem): string {
  const words = foodWords(food.name.replace(/\([^)]*\)/g, " ").replace(/\bdry heat\b/gi, " "));
  const own = words.filter((w) => !SAME_FORM.has(w) && !/^\d/.test(w));
  return [...new Set(own.length > 0 ? own : words)].sort().join(" ");
}

/** Dishes and snacks made with a food: not choices for "BBQ chicken" in a sandwich. */
const MADE_WITH = /\b(sandwich(es)?|wraps?|subs?|burgers?|pizza|soup|salad|bowl|burritos?|tacos?|chips|crisps|snacks?|dinner|entree|meal|sushi|dressing|pie|dip|spread)\b/i;

/** "Chicken barbecue sauce" is a sauce; "chicken in BBQ sauce" is chicken. */
const onlySauce = (name: string) => /\b(sauce|seasoning|rub|marinade)$/i.test(name) && !/\b(in|with)\b/i.test(name);

/** The food itself before other foods with its name in them: "Eggs, scrambled" before "Egg roll" for "eggs". */
function isItself(asked: string[], name: string): boolean {
  const head = foodWords(name.split(",")[0]!);
  const all = foodWords(name);
  return asked.every((w) => all.includes(w)) && head.every((w) => asked.includes(w) || SAME_FORM.has(w));
}

/**
 * A described food's choices, closest first, each a different form or preparation. `results` are the ones that can be
 * offered (see readyFirst). A named brand's products are all different foods, and a restaurant's keep their order (F6).
 */
export function distinctChoices(item: Pick<DescribedFood, "name" | "brand"> & { restaurant?: boolean }, results: FoodItem[]): FoodChoice[] {
  const branded = Boolean(item.brand?.trim());
  const listed = branded ? [] : everydayForms(item.name);
  const asked = foodWords(item.name);
  const ordered =
    branded || item.restaurant
      ? [...unsureChoices(item, results), ...results]
      : [...results.filter((f) => isItself(asked, f.name)), ...results.filter((f) => !isItself(asked, f.name))];
  // A plain food or ingredient, as opposed to a dish of its own ("turkey sandwich").
  const part = !branded && !MADE_WITH.test(item.name) && (listed.length > 0 || partKind(item.name) != null);
  const offered = part ? ordered.filter((f) => !MADE_WITH.test(f.name) && (onlySauce(item.name) || !onlySauce(f.name))) : ordered;
  const seen = new Set<string>();
  const ids = new Set<string>();
  return [...listed, ...(offered.length + listed.length > 0 ? offered : ordered).map((food): FoodChoice => ({ food, label: shortName(food.name) }))].filter(({ food }, i) => {
    const key = `${form(food)}${branded ? ` ${food.brand ?? ""} ${food.sourceId}` : ""}`;
    if (ids.has(food.id) || (i >= listed.length && seen.has(key))) return false;
    seen.add(key);
    ids.add(food.id);
    return true;
  });
}
