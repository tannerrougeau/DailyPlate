/**
 * How much of each food goes in one sandwich (B3). These come before the general part sizes of a dish (L10), and an
 * amount the user wrote comes before both (P3).
 */
import { partKind } from "@/utils/dishParts";

/** atRestaurant: the amount when it's a restaurant's. grams: about the same, for foods USDA doesn't list in `unit`. */
export type Portion = { amount: number; unit: string | null; grams?: number; atRestaurant?: number };

/** Sliced deli meat: about 2 oz at home, 3 oz at a restaurant. */
export const SANDWICH_DELI = { amount: 2, unit: "oz", atRestaurant: 3 } satisfies Portion;
/** Tablespoons of a thick spread: peanut butter, hummus, cream cheese. Thin ones and sauces are 1. */
export const THICK_SPREAD_TBSP = 2;
/** Cooked meat, fish or tofu: about 3 oz at home, 4 oz at a restaurant. */
export const SANDWICH_PROTEIN = { amount: 3, unit: "oz", atRestaurant: 4 } satisfies Portion;
export const SANDWICH_CHEESE = { amount: 1, unit: "slice", grams: 21 } satisfies Portion;
export const SANDWICH_BREAD = { amount: 2, unit: "slice", grams: 56 } satisfies Portion;
/** Tablespoons of butter on "buttered" bread, then what's offered. */
export const BUTTER_TBSP = [1, 2];

/** First match wins; the last words of a name say what it is. */
const PORTIONS: [RegExp, Portion][] = [
  [/\b(bbq|barbecue|barbeque|teriyaki|buffalo) sauce$/i, { amount: 2, unit: "tbsp", grams: 34 }],
  [/\b((peanut|almond|cashew) butter|cream cheese|hummus)$/i, { amount: THICK_SPREAD_TBSP, unit: "tbsp", grams: 32 }],
  [/\b(butter|margarine)$/i, { amount: 1, unit: "tbsp", grams: 14 }],
  [/\b(guacamole|jelly|jam|relish|tapenade)$/i, { amount: 1, unit: "tbsp", grams: 16 }],
  [/\b(?<!cottage )(cheese|cheddar|swiss|provolone|mozzarella|gouda|brie|feta|(pepper|monterey) jack)$/i, SANDWICH_CHEESE],
  [/\bavocados?$/i, { amount: 3, unit: "slice", grams: 45 }],
  [/\b(lettuce|romaine|spinach|arugula|kale|greens|spring mix|sprouts)$/i, { amount: 0.5, unit: "cup", grams: 17 }],
  [/(?<!\b(cherry|grape|sun[- ]dried) )\btomato(es)?$/i, { amount: 2, unit: "slice", grams: 40 }],
  [/(?<!\b(green|spring) )\bonions?$/i, { amount: 2, unit: "ring", grams: 10 }],
];

/** One sandwich's amount of a food, or null for foods B3 doesn't name (then the general sizes are used). */
export function sandwichPortion(name: string): Portion | null {
  const n = name.trim();
  const known = PORTIONS.find(([re]) => re.test(n));
  if (known) return known[1];
  const kind = partKind(n);
  return kind === "protein" ? SANDWICH_PROTEIN : kind === "sauce" ? { amount: 1, unit: "tbsp", grams: 16 } : null;
}
