/**
 * B6: a dish described with two or more parts is one meal, named from its main parts and the dish ("Deli Turkey + Bacon +
 * Avocado Sandwich"). Also the foods a description leaves out ("no cheese"), which aren't in the meal or its name.
 */
import { partKind } from "@/utils/dishParts";
import { shortName } from "@/utils/foodName";
import { foodWords } from "@/utils/foodWords";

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

/** The dish a part belongs to. id: the same for every part of one dish. */
export type Dish = { id: string; name: string };
/** A food in the list. extra: a sauce or fat the app added for another food. */
export type NamedFood = { name: string; dish?: Dish; extra?: boolean };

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

/** At least two foods of one dish: shown as one meal. */
export function isDishMeal(foods: NamedFood[]): boolean {
  const own = foods.filter((f) => f.dish && !f.extra);
  return own.some((f) => own.filter((o) => o.dish!.id === f.dish!.id).length >= 2);
}

/** "Deli Turkey + Bacon + Avocado Sandwich"; foods that aren't in the dish follow it ("… Sandwich + Coffee"). */
export function dishMealName(foods: NamedFood[]): string {
  const own = foods.filter((f) => !f.extra);
  const seen = new Set<string>();
  return own
    .flatMap(({ name, dish }) => {
      if (!dish) return [titled(shortName(name))];
      if (seen.has(dish.id)) return [];
      seen.add(dish.id);
      const names = own.filter((f) => f.dish?.id === dish.id).map((f) => f.name.replace(/^cooked /i, ""));
      return [`${[...new Set(mainParts(names).map(titled))].join(" + ")} ${dish.name}`];
    })
    .join(" + ");
}
