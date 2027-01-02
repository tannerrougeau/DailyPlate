/**
 * B1: meat, poultry and fish come in Small, Medium and Large. Medium is the dish's usual amount (B3, or L10's 4 oz),
 * the others F6's factors of it, all to the nearest ½ oz.
 */
import type { DescribedFood } from "@/server/describe/types";
import { partKind } from "@/utils/dishParts";
import { sizeFactor } from "@/utils/restaurant";
import { sandwichMeatOunces } from "@/utils/sandwich";

/** L10: a dish's protein. */
const DISH_OUNCES = 4;
const NOT_MEAT = /\b(tofu|tempeh|seitan)\b/i;
/** Meats and fish the general kinds of food don't name. Bacon and sausages are counted, not weighed. */
const MORE_MEAT =
  /\b(salami|bologna|pastrami|corned beef|mortadella|pepperoni|prosciutto|lox|nova|brisket|veal|venison|sirloin|ribeye|catfish|trout|haddock|mackerel|sardines?|snapper|mahi mahi|swordfish|clams?|mussels?)$/i;
export const isMeat = (name: string): boolean => !NOT_MEAT.test(name) && (partKind(name) === "protein" || MORE_MEAT.test(name.trim()));

/** The dish's usual ounces of a described meat; undefined for other foods and for a named brand, which has its label. */
export function usualOunces(item: DescribedFood & { typical?: boolean; dish?: string }, restaurant: boolean): number | undefined {
  if (item.brand || !isMeat(item.name)) return undefined;
  if (item.typical && item.unit === "oz" && item.amount) return item.amount;
  return (/^(sandwich|wrap|sub|hoagie|panini|bagel|toast|burger)$/i.test(item.dish ?? "") && sandwichMeatOunces(item.name, restaurant)) || DISH_OUNCES;
}

export type MeatSize = { id: "small" | "medium" | "large"; label: string; oz: number };
const toHalf = (oz: number) => Math.max(0.5, Math.round(oz * 2) / 2);

/** None when the amount is so small that two sizes round to the same. */
export function meatSizes(usual: number): MeatSize[] {
  const sizes: MeatSize[] = [
    { id: "small", label: "Small", oz: toHalf(usual * sizeFactor("small")) },
    { id: "medium", label: "Medium", oz: toHalf(usual) },
    { id: "large", label: "Large", oz: toHalf(usual * sizeFactor("large")) },
  ];
  return new Set(sizes.map((s) => s.oz)).size === 3 ? sizes : [];
}
