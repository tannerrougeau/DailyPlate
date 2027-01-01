/**
 * Parts listed for a named dish (L10): "poke bowl with tuna, rice, cucumber and onion" is one bowl, so each part is
 * its share of one serving. A count for a chopped ingredient ("1 onion") doesn't make it whole inside a dish.
 */
import type { DescribedFood } from "@/server/describe/types";
import { foodWords } from "@/utils/foodWords";

export type PartKind = "protein" | "base" | "topping" | "garnish" | "sauce";

/** One serving's share. grams: about the same amount, for foods USDA doesn't list by volume. */
const SHARE: Record<PartKind, { amount: number; unit: string; grams: number }> = {
  protein: { amount: 4, unit: "oz", grams: 113 },
  base: { amount: 1, unit: "cup", grams: 160 },
  topping: { amount: 0.25, unit: "cup", grams: 35 },
  garnish: { amount: 2, unit: "tbsp", grams: 20 },
  sauce: { amount: 1, unit: "tbsp", grams: 16 },
};

/** The last words of a name say what it is: "teriyaki chicken" is chicken, "soy sauce" is a sauce. First match wins. */
const KINDS: [PartKind, RegExp][] = [
  ["sauce", /\b(sauce|mayo|mayonnaise|dressing|aioli|sriracha|ponzu|vinaigrette|mustard|ketchup|tahini|pesto|salsa|sour cream|crema)$/i],
  [
    "garnish",
    /\b(onions?|scallions?|shallots?|chives?|cilantro|parsley|basil|mint|dill|garlic|ginger|jalape[nñ]o(e?s)?|serranos?|sesame seeds?|furikake|masago|tobiko|roe|nori|herbs?|wasabi|capers?)$/i,
  ],
  ["base", /\b(rice|noodles?|quinoa|pasta|couscous|farro|bulgur|soba|udon|spaghetti|grains?)$/i],
  [
    "protein",
    /\b(chicken|beef|steak|pork|turkey|lamb|bison|duck|ham|salmon|tuna|ahi|shrimp|prawns?|cod|tilapia|halibut|fish|crab|crab meat|lobster|scallops?|octopus|squid|yellowtail|hamachi|tofu|tempeh|seitan|carnitas|barbacoa|carne asada)( (breasts?|thighs?|fillets?|filets?|belly|loin|strips?|cubes?))?$/i,
  ],
  [
    "topping",
    /\b(cucumbers?|carrots?|cabbage|edamame|corn|tomato(es)?|avocados?|bell peppers?|(red|green|yellow|orange|sweet) peppers?|peppers|radish(es)?|lettuce|spinach|kale|arugula|greens|sprouts|mushrooms?|broccoli|cauliflower|zucchini|squash|eggplant|asparagus|celery|beets?|beans?|chickpeas|lentils|peas|seaweed|seaweed salad|kimchi|slaw|coleslaw|mango(es)?|pineapple|cheese|feta|olives?|pickles?|guacamole|hummus|croutons|vegetables?|veggies)$/i,
  ],
];

export function partKind(name: string): PartKind | null {
  const n = name.trim();
  return KINDS.find(([, re]) => re.test(n))?.[0] ?? null;
}

/** Eaten whole, so a count of two or more is what it says: "8 olives", "5 cherry tomatoes". */
const SMALL_WHOLE = /\b(olives?|(cherry|grape) tomato(es)?)$/i;
/** A bare count or size, not a measured amount. */
const COUNT_UNIT = /^(whole|each|pieces?|small|medium|large|big|regular|servings?|portions?)?$/i;

/** Whether the amount says how much of the part there was: "4 oz", "½ cup", "2 slices", "5 shrimp". */
export function isMeasured(food: Pick<DescribedFood, "name" | "amount" | "unit">, kind: PartKind | null): boolean {
  if (food.amount == null) return false;
  const unit = (food.unit ?? "").trim();
  const itself = foodWords(unit).length > 0 && foodWords(unit).every((w) => foodWords(food.name).includes(w));
  if (!COUNT_UNIT.test(unit) && !itself) return true;
  return food.amount >= 2 && (kind === "protein" || SMALL_WHOLE.test(food.name));
}

export type SizedPart = { amount: number; unit: string; grams: number; typical: true };

/**
 * The share of one serving for each part, or null for a part whose amount is written and for foods that have a
 * natural size of their own (an egg, a tortilla). Two proteins or two bases share one serving's amount.
 */
export function sizeParts(parts: Pick<DescribedFood, "name" | "amount" | "unit">[]): (SizedPart | null)[] {
  const kinds = parts.map((p) => partKind(p.name));
  return parts.map((p, i) => {
    const kind = kinds[i];
    if (!kind || isMeasured(p, kind)) return null;
    const share = SHARE[kind];
    const sharing = kind === "protein" || kind === "base" ? kinds.filter((k) => k === kind).length : 1;
    return { amount: Math.round((share.amount / sharing) * 100) / 100, unit: share.unit, grams: Math.round(share.grams / sharing), typical: true };
  });
}
