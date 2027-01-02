/**
 * B6: a dish described with two or more parts is one meal, named from its main parts and the dish ("Deli Turkey + Bacon +
 * Avocado Sandwich"). Also the foods a description leaves out ("no cheese"), which aren't in the meal or its name.
 */
import { partKind } from "@/utils/dishParts";
import { foodWords } from "@/utils/foodWords";
import { isSandwichPart, sandwichBuild } from "@/utils/sandwich";

// ---------- Left out ----------

const FOOD = "(?!(?:and|with|on|in|but|plus|then|or|nor|for|to|a|an|the|please|added|extra|more|just|only|i|had|from|at|of|my)\\b)[a-z]+";
/** Two words only for a food that has two ("sour cream"), so "no cheese turkey sandwich" still has its turkey. */
const NAME = `(?:(?!(?:cheese|mayo|mayonnaise|butter|sauce|onions?|tomato(?:es)?|lettuce|bacon)\\b)${FOOD} (?:cheese|cream|butter|sauce|dressing|onions?|peppers?|bacon|lettuce|bread|oil|beans|tomato(?:es)?|pickles?|rice)\\b|${FOOD})`;
/** "No cheese", "without mayo", "no cheese, tomato or onion". */
const LEFT_OUT = new RegExp(`\\b(?:no|without|hold the|skip the|minus|leave out)\\s+(?:any |the )?(${NAME}(?:(?:,\\s*${NAME})*,?\\s+(?:or|nor)\\s+${NAME})?)`, "gi");
/** Read elsewhere, where "no" matters: the usual spread, the sauce, the fat and the salt. */
const READ_ELSEWHERE = /\b(mayo(nnaise)?|spread|sauce|butter|oil|fat|salt|cream cheese)\b/i;

/** foods: each food left out, as words. rest: the description without them. */
export type LeftOut = { foods: string[][]; rest: string };

const SAME: Record<string, string> = { mayo: "mayonnaise" };
const wordsOf = (s: string) => foodWords(s).map((w) => SAME[w] ?? w);

export function leftOut(text: string): LeftOut | null {
  const foods = [...text.matchAll(LEFT_OUT)].flatMap((m) =>
    m[1]!.split(/,|\b(?:or|nor)\b/i).map(wordsOf).filter((w) => w.length > 0),
  );
  return foods.length > 0 ? { foods, rest: text.replace(LEFT_OUT, " ") } : null;
}

/** The text without "no cheese"; "no mayo" stays, for the sandwich's usual spread. */
export const withoutLeftOut = (text: string): string =>
  text
    .replace(LEFT_OUT, (said) => (READ_ELSEWHERE.test(said) ? said : " "))
    .replace(/\s+([,.;])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/^[\s,.;]+|[\s,;]+$/g, "");

/** "Cheddar cheese" after "no cheese", but not the peanut butter of "peanut butter toast, no butter". */
export function isLeftOut(name: string, left: LeftOut): boolean {
  const words = wordsOf(name);
  if (words.length === 0) return false;
  if (left.foods.some((f) => f[0] === "spread") && /^(mayonnaise|cream cheese)$/i.test(name) && !words.every((w) => wordsOf(left.rest).includes(w))) return true;
  return left.foods.some((f) => f.at(-1) === words.at(-1) && f.every((w) => words.includes(w))) && !words.every((w) => wordsOf(left.rest).includes(w));
}

/** An entry made with a food that was left out: a "Turkey Club Sandwich With Cheddar Cheese" after "no cheese". */
export function hasLeftOut(entry: string, asked: string, left: LeftOut): boolean {
  const has = wordsOf(entry.replace(/\b(?:no|not|without)\b[^,]*/gi, " "));
  return left.foods.some((f) => f.every((w) => has.includes(w)) && !f.every((w) => wordsOf(asked).includes(w)));
}

// ---------- The meal's name ----------

/** The dish a part belongs to. id: the same for every part of one dish. whole: one food is the whole dish. */
export type Dish = { id: string; name: string; whole?: boolean };
/**
 * A food in the list. extra: a sauce or fat the app added for another food. group: its row, or the row it was added for.
 * batch: which description or tap it came with; a higher one came later. move: where the user put it.
 */
export type NamedFood = { name: string; group: string; batch: number; dish?: Dish; extra?: boolean; move?: "in" | "out" };

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const titled = (s: string) => s.replace(/\bbarbecue\b/gi, "BBQ").split(" ").map((w) => (/^bbq$/i.test(w) ? "BBQ" : /^(and|with|of|in)$/.test(w) ? w : capital(w))).join(" ");

/** "Burrito bowl", "Wrap": the dish as said, for one of them. */
export function dishName(said: string, before = ""): string {
  const kind = /\b(burrito|poke|taco|grain|breakfast|buddha|power)\s*$/i.exec(before)?.[1];
  const one = said.trim().toLowerCase().replace(/^(sandwich)es$/, "$1").replace(/(?<!s)s$/, "");
  return titled(kind && /^(bowl|salad|plate)$/.test(one) ? `${kind.toLowerCase()} ${one}` : one);
}

const BREAD = /\b(bread|toast|buns?|rolls?|bagels?|tortillas?|wraps?|baguettes?|ciabattas?|focaccia|croissants?|brioche|pitas?|naan|sourdough|rye)$/i;
const SPREAD = /\b(cream cheese|peanut butter|almond butter|cashew butter|hummus|jelly|jam|guacamole)$/i;
const FAT = /\b(butter|oil|margarine|ghee|salt|pepper|spray)$/i;
const GREENS = /\b(lettuce|romaine|spinach|arugula|greens|sprouts|tomato(es)?|pickles?)$/i;

/** More than this in a name is a list. */
const MOST_PARTS = 4;

/** What the dish is named after: not its bread, sauces or greens, unless there's nothing else. */
function mainParts(names: string[]): string[] {
  const filling = names.filter((n) => !BREAD.test(n) && (SPREAD.test(n) || !FAT.test(n)));
  const foods = filling.filter((n) => partKind(n) !== "sauce");
  const main = foods.filter((n) => partKind(n) !== "garnish" && !GREENS.test(n));
  const all = [main, foods, filling, names].find((l) => l.length > 0) ?? [];
  // A long list keeps its proteins first, in the order written.
  const kept = new Set([...all.filter((n) => partKind(n) === "protein"), ...all.filter((n) => partKind(n) !== "protein")].slice(0, MOST_PARTS));
  return all.filter((n) => kept.has(n));
}

/** Had with a dish, not in it, also when written as "with": "a turkey sandwich with chips and a coffee". */
export const isSideDish = (name: string, sandwich: boolean): boolean =>
  /\b(coffee|latte|cappuccino|espresso|tea|lemonade|soda|coke|cola|pop|juice|smoothie|beer|wine|sparkling water)$/i.test(name.trim()) ||
  (sandwich && /\b(chips|crisps|fries|soup|milk|water|cookies?|brownies?)$/i.test(name.trim()));

/** A dish named in one go and found as one food: "turkey sandwich", "beef burrito". */
export const isWholeDish = (name: string): boolean =>
  /\b(sandwich|wrap|sub|hoagie|panini|burger|burrito|bowl|quesadilla)(e?s)?$/i.test(name.trim()) || /\w+ (bagel|toast)s?$/i.test(name.trim()) && sandwichBuild(name) != null;

/** Goes on or in the food before it. */
const isCondiment = (name: string) => !SPREAD.test(name) && (FAT.test(name) || partKind(name) === "sauce");

const SANDWICH_KIND = /\b(sandwich|wrap|sub|hoagie|panini|bagel|toast|burger)(e?s)?$/i;
export const isSandwichDish = (dish: Dish): boolean => SANDWICH_KIND.test(dish.name);

/** "Tomatoes" of USDA's "Tomatoes, raw". */
const plainName = (name: string) => name.split(",")[0]!.trim();

/** A food added later that belongs in the dish: B3's list for a sandwich, anything a bowl or salad is made of for those. */
export function isUsualPart(name: string, dish: Dish): boolean {
  const food = plainName(name);
  if (isSideDish(food, isSandwichDish(dish))) return false;
  return isSandwichDish(dish) ? isSandwichPart(food) : partKind(food) != null || isCondiment(food);
}

/**
 * B6: the list as the dish, then every other food on a line of its own, as positions in the list. Null when it isn't a
 * dish with two or more parts, or a whole dish with other foods. A sauce or fat the app added goes with its food, a food
 * added after the description joins the dish when it's a usual part of it, and what the user moved stays where they put it.
 */
export function splitMeal(foods: NamedFood[]): { dish: Dish; meal: number[]; others: number[][] } | null {
  const owned = foods.flatMap((f, i) => (f.extra ? [] : [i]));
  const inDish = (id: string) => owned.filter((i) => foods[i]!.dish?.id === id);
  const first = owned.find((i) => {
    const { dish } = foods[i]!;
    return dish && (inDish(dish.id).length >= 2 || (dish.whole && owned.length > 1));
  });
  if (first == null) return null;
  const dish = foods[first]!.dish!;
  const { batch } = foods[first]!;
  /** Where each food goes: "" is the dish. */
  const place = new Map<string, string>();
  const groups = new Map<string, number[]>([["", []]]);
  const put = (i: number, to: string) => {
    place.set(foods[i]!.group, to);
    groups.set(to, [...(groups.get(to) ?? []), i]);
  };
  let before: number | null = null;
  for (const i of owned) {
    const f = foods[i]!;
    const beside = before != null && foods[before]!.batch === f.batch ? foods[before]! : null;
    if (f.move) put(i, f.move === "in" ? "" : f.group);
    else if (f.dish) put(i, f.dish.id === dish.id ? "" : f.dish.id);
    else if (isCondiment(f.name) && beside && !beside.dish && place.get(beside.group) !== "" && (BREAD.test(beside.name) || /^(protein|base)$/.test(partKind(beside.name) ?? ""))) {
      // "… and buttered toast": the butter is the toast's, not the dish's.
      put(i, place.get(beside.group)!);
    } else put(i, f.batch > batch ? (isUsualPart(f.name, dish) ? "" : f.group) : isCondiment(f.name) ? "" : f.group);
    if (!isCondiment(f.name)) before = i;
  }
  foods.forEach((f, i) => {
    if (f.extra) put(i, place.get(f.group) ?? "");
  });
  const inOrder = (g: number[]) => [...g].sort((a, b) => a - b);
  return { dish, meal: inOrder(groups.get("")!), others: [...groups].flatMap(([to, g]) => (to === "" ? [] : [inOrder(g)])) };
}

/** "Deli Turkey + Bacon + Avocado Sandwich", from the foods in one dish. */
export function dishMealName(foods: NamedFood[], dish: Dish): string {
  const own = foods.filter((f) => !f.extra);
  const whole = own.find((f) => f.dish?.whole && f.dish.id === dish.id);
  if (whole) return titled(whole.name);
  const names = mainParts(own.map((f) => plainName(f.name).replace(/^cooked /i, "")));
  return `${[...new Set(names.map(titled))].join(" + ")} ${dish.whole ? titled(dish.name.split(" ").at(-1)!) : dish.name}`.trim();
}

/** The kind of food comes second in some of USDA's names: "Fish, salmon, Atlantic", "Pork, cured, ham", "Ham, turkey, sliced". */
function foodOf(entry: string): string {
  const [first = "", second = "", third = ""] = entry.split(",").map((s) => s.trim());
  if (/^(fish|crustaceans|mollusks)$/i.test(first) && second) return second;
  if (/^pork$/i.test(first) && /^cured$/i.test(second) && /^(ham|bacon)\b/i.test(third)) return third.split(" ")[0]!;
  if (/^(ham|bacon|sausage|pastrami)$/i.test(first) && /^(turkey|chicken|beef)$/i.test(second)) return `${second} ${first}`;
  return first;
}
const PREPARED = /\b(rotisserie|grilled|roasted|fried|smoked|breaded|ground|pulled|canned)\b/i;
const CUT = /\b(deli|sliced|cooked|breasts?|thighs?|fillets?|filets?|boneless|skinless|meat)\b/gi;
const SAUCED = /\b(bbq|barbecued?|barbeque|teriyaki|buffalo)\b/gi;

/**
 * B1: what a food is called after another choice was picked for it. "Deli turkey" stays for another deli turkey and
 * becomes "Turkey ham" for that. label: the choice's own, for an everyday form.
 */
export function nameAfterPick(said: string, entry: string, label?: string): string {
  const food = foodOf(entry);
  if (isWholeDish(said)) return isWholeDish(food) ? food : said;
  const plain = (s: string) => foodWords(s.replace(CUT, " ").replace(SAUCED, " "));
  const asked = plain(said);
  const all = foodWords(entry);
  if (plain(food).every((w) => asked.includes(w)) && asked.every((w) => all.includes(w))) return said;
  const prepared = PREPARED.exec(entry)?.[1]?.toLowerCase();
  const name = label ?? (prepared && !new RegExp(prepared, "i").test(food) ? `${prepared} ${food}` : food);
  // Its sauce is a row of its own (B5), so it's still BBQ.
  const sauce = said.match(SAUCED)?.[0];
  return sauce && partKind(name) === "protein" && !name.match(SAUCED) ? `${sauce} ${name}` : name;
}
