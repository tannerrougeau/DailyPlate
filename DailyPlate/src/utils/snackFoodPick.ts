/** F7: a food from search as a snack food in its usual unit. Weights and nutrition come from USDA or the label (P1). */
import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { shortName } from "@/utils/foodName";
import { fetchPortions, searchFoods } from "@/utils/foodSearch";
import { foodWords } from "@/utils/foodWords";
import { newLine, sizedLine, withPortions, type UnitOption } from "@/utils/mealBuilder";
import type { SnackFood } from "@/utils/snackFoods";

/** Lighter pieces are counted by the cup: a strawberry, a grape, an almond. */
const PIECE_GRAMS = 30;
/** A cup with more than this is measured in quarters: nuts. */
const DENSE_CUP_KCAL = 300;
const NOT_A_PIECE = /\b(slice|wedge|ring|package|container|serving|inch|cup|tbsp|tsp|oz|ml|cubic|bite|half|quarter|stalk|strip)\b/i;

/** "Kiwi fruit, raw" → "Kiwi"; "Strawberries, raw" → "Strawberries". */
export function snackFoodName(food: Pick<FoodItem, "name">): string {
  return shortName(food.name).replace(/,\s*raw\b/i, "").replace(/^kiwi ?fruit\b.*$/i, "Kiwi");
}

function usualUnit(units: UnitOption[]): { option: UnitOption; kind: "piece" | "cup" } | null {
  const pieces = units.filter((o) => o.unit !== "g" && (o.grams ?? 0) >= PIECE_GRAMS && !NOT_A_PIECE.test(o.unit));
  const piece = pieces.find((o) => /\b(medium|regular)\b/i.test(o.unit)) ?? pieces[0];
  if (piece) return { option: piece, kind: "piece" };
  const cup = units.find((o) => /^cup\b/i.test(o.unit) && o.grams);
  return cup ? { option: cup, kind: "cup" } : null;
}

export function snackFoodFrom(picked: FoodItem, portions: FoodPortion[], name = snackFoodName(picked)): SnackFood | null {
  const { last: _last, ...food } = picked;
  const line = withPortions(newLine("snack", food), portions);
  const id = `${food.source}:${food.sourceId}`;
  if (!line.food.generic) {
    // A label's serving: one bar, one stick.
    return line.food.calories > 0 ? { id, name: food.brand ? `${name} (${food.brand})` : name, unit: "serving", each: 1, step: 1, food: line.food } : null;
  }
  const usual = usualUnit(line.units);
  const sized = sizedLine({ ...line, loading: false, amount: usual ? "1" : "100", unit: usual?.option.unit ?? "g" });
  if (!sized || !(sized.food.calories > 0)) return null;
  const base = { id, name, food: sized.food };
  if (!usual) return { ...base, unit: "g", each: 100, step: 0.5 };
  if (usual.kind === "cup") return { ...base, unit: "cup", each: 1, step: sized.food.calories > DENSE_CUP_KCAL ? 0.25 : 0.5 };
  return { ...base, unit: /\bmedium\b/i.test(usual.option.unit) ? "medium" : "whole", each: 1, step: 1 };
}

/** What "berries" can mean, with the words USDA lists each under. */
export const BERRIES = [
  { label: "Strawberries", search: "strawberries" },
  { label: "Blueberries", search: "blueberries" },
  { label: "Raspberries", search: "raspberries" },
  { label: "Mixed berries", search: "berries" },
] as const;

/** "berries", "berry", "fresh berries": which ones has to be asked. */
export function saysBerries(query: string): boolean {
  const words = foodWords(query).filter((w) => !["fresh", "mixed", "some", "raw"].includes(w));
  return words.length === 1 && words[0] === "berry";
}

/** The plain berry from USDA. Null when search isn't available. */
export async function findBerry(berry: (typeof BERRIES)[number], deps: Partial<Parameters<typeof searchFoods>[1]> = {}): Promise<SnackFood | null> {
  const { remote } = await searchFoods(berry.search, { myFoods: [], ...deps });
  const wanted = foodWords(berry.search).join(" ");
  const food = remote.find((f) => f.generic && foodWords(f.name).filter((w) => w !== "raw").join(" ") === wanted);
  if (!food) return null;
  return withUnit(food, berry.label);
}

/** A picked food with USDA's portions for it. */
export async function withUnit(food: FoodItem, name?: string): Promise<SnackFood | null> {
  const portions = await fetchPortions(newLine("snack", food).food);
  return snackFoodFrom(food, portions, name);
}
