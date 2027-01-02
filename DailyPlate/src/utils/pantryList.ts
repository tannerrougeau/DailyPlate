/** G8: "rice, about 500 g; a dozen eggs; olive oil" as foods with simple amounts. No AI. */
import type { PantryAmount } from "@/types";
import { foodParts } from "@/utils/foodList";
import { grainOf, pantryName } from "@/utils/grains";

const PANTRY_LIST_MAX = 30;

const UNITS: [unit: string, words: string][] = [
  ["fl oz", "fl\\.? ?oz|fluid ounces?"],
  ["kg", "kgs?|kilos?|kilograms?"],
  ["g", "g|grams?"],
  ["oz", "oz|ounces?"],
  ["lb", "lbs?|pounds?"],
  ["ml", "ml|millilit(?:er|re)s?"],
  ["l", "l|lit(?:er|re)s?"],
  ["cup", "cups?"],
  ["tbsp", "tbsps?|tablespoons?"],
  ["tsp", "tsps?|teaspoons?"],
  ["pint", "pints?"],
  ["quart", "quarts?"],
  ["gallon", "gallons?"],
  ["loaf", "loaf|loaves"],
  ["bunch", "bunch|bunches"],
  ["box", "box|boxes"],
  ["pouch", "pouch|pouches"],
  ["pack", "packs?|packets?|packages?"],
  ...["slice", "can", "tin", "bag", "bottle", "jar", "carton", "clove", "stick", "head", "tub", "container", "block", "bar", "roll", "scoop"].map((u): [string, string] => [u, `${u}s?`]),
];
const UNIT = `(${UNITS.map(([, w]) => w).join("|")})(?![a-z])`;
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NUMBER = `(\\d+ \\d+/\\d+|\\d+/\\d+|\\d*\\.?\\d+|half(?: an?)?|(?:a )?quarter(?: of)?(?: an?)?|(?:a )?couple(?: of)?|${WORDS.join("|")}|an?)`;
const FRACTIONS: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3" };

const LEADING = new RegExp(`^${NUMBER}(?:\\s*${UNIT}\\.?|(?=\\s|$))\\s*(?:of\\s+)?(.*)$`, "i");
const TRAILING = new RegExp(`^(.*?[a-z)])[\\s:(x×-]+${NUMBER}(?:\\s*${UNIT})?\\.?\\)?$`, "i");
const FILLER = /\b(about|around|roughly|approximately|approx|maybe|i have|i've got|we have|there's|left|some|a few|a little|a bit of)\b\.?|~/gi;
/** Starts like an amount but is a food. */
const NOT_AMOUNT = /^(half and half)\b/i;

function numberOf(said: string): number {
  const s = said.toLowerCase();
  if (s.startsWith("half")) return 0.5;
  if (s.includes("quarter")) return 0.25;
  if (s.includes("couple")) return 2;
  if (s === "a" || s === "an") return 1;
  if (WORDS.includes(s)) return WORDS.indexOf(s) + 1;
  return s.split(" ").reduce((sum, part) => {
    const [top, bottom] = part.split("/").map(Number);
    return sum + (bottom === undefined ? top! : bottom > 0 ? top! / bottom : 0);
  }, 0);
}

function amountOf(number: string, unit: string | undefined): PantryAmount | null {
  const quantity = numberOf(number);
  if (!(quantity > 0)) return null;
  return { quantity, unit: unit ? UNITS.find(([, w]) => new RegExp(`^(?:${w})$`, "i").test(unit))![0] : "each" };
}

/** "a dozen" → "12", "½" → "1/2", "one and a half" → "1.5", so that amounts aren't split apart. */
function plainNumbers(text: string): string {
  return text
    .replace(/\bleft[- ]overs?\b/gi, "leftover")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/(\d)?([½¼¾⅓⅔])/g, (_, n: string | undefined, f: string) => `${n ? `${n} ` : ""}${FRACTIONS[f]}`)
    .replace(/\b(oz|lbs?|tbsp|tsp|fl)\.(?=\s|,|;|$)/gi, "$1")
    .replace(new RegExp(`\\b(\\d+|${WORDS.join("|")}) and a half\\b`, "gi"), (_, n: string) => String((Number(n) || numberOf(n)) + 0.5))
    .replace(new RegExp(`(?:\\b(half a|an?|\\d+|${WORDS.join("|")})\\s+)?\\bdozen\\b(?: of)?`, "gi"), (_, n?: string) => String(12 * (!n ? 1 : /^half/i.test(n) ? 0.5 : numberOf(n))));
}

/** One food and its amount; either can be missing. */
export function readAmount(part: string): { food: string; amount: PantryAmount | null } {
  if (NOT_AMOUNT.test(part)) return { food: part, amount: null };
  const text = part.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  const lead = LEADING.exec(text);
  if (lead) return { food: lead[3]!.trim(), amount: amountOf(lead[1]!, lead[2]) };
  const trail = TRAILING.exec(text);
  // "vitamin a" isn't one vitamin: a word for one needs a unit after the food.
  if (trail && (trail[3] || !/^an?$/i.test(trail[2]!))) return { food: trail[1]!.replace(/[(:,]+$/, "").trim(), amount: amountOf(trail[2]!, trail[3]) };
  return { food: text, amount: null };
}

export function splitPantryList(text: string): { said: string; amount: PantryAmount | null }[] {
  const out: { said: string; amount: PantryAmount | null }[] = [];
  let waiting: PantryAmount | null = null;
  for (const part of foodParts(plainNumbers(text))) {
    const { food, amount } = readAmount(part);
    const said = food.replace(/^(the|also|please|plus|and|or)\s+/i, "");
    // "rice, cooked, 300 g": how the food before it is kept.
    if (out.length > 0 && /^(cooked|left ?overs?|dry|dried|uncooked|canned)$/i.test(said)) {
      const last = out[out.length - 1]!;
      last.said = `${said} ${last.said}`;
      last.amount ??= amount;
      continue;
    }
    if (said.length < 2) {
      // Only an amount: it belongs to the food before it ("rice, about 500 g"), or to the next one.
      const last = out[out.length - 1];
      if (last && !last.amount) last.amount = amount;
      else if (!last) waiting = amount;
      continue;
    }
    if (!out.some((f) => f.said.toLowerCase() === said.toLowerCase())) out.push({ said, amount: amount ?? waiting });
    waiting = null;
  }
  // "leftover rice" is found as "cooked rice".
  return out.slice(0, PANTRY_LIST_MAX).map((f) => (grainOf(f.said) ? { ...f, said: pantryName(f.said) } : f));
}
