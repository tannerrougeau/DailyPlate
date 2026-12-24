/**
 * Plain fats and other single ingredients in "Describe it" (L10): "oil", "butter", "cheese", "milk", "sugar" and
 * "salt" are the ingredient itself, never a dish that contains it or was cooked with it.
 */
import { foodWords } from "./foodWords";

const INGREDIENTS = new Set(["oil", "butter", "ghee", "margarine", "lard", "shortening", "cheese", "milk", "sugar", "salt"]);
/** Joining or cooking words: "macaroni and cheese", "grilled cheese" and "pork cooked with oil" are dishes. */
const DISH_WORDS = new Set(
  foodWords("and with in on no without grilled fried baked roasted broiled toasted breaded cooked mac macaroni ham bacon chicken pork beef turkey tuna egg broccoli cauliflower popcorn cracker pretzel cookie toast bread"),
);
/** Foods of their own, unless named: "butter" isn't peanut butter and "milk" isn't chocolate milk. Oils and cheeses may have any name. */
const OTHER_FOODS = new Set(
  foodWords("peanut almond cashew hazelnut nut seed sunflower pumpkin apple cocoa cookie honey garlic onion celery cinnamon oat soy rice hemp pea coconut chocolate strawberry vanilla banana caramel malted condensed evaporated"),
);
const DISH_ANYWHERE = /\b(breaded|fried|sandwich(es)?|dip|soup|sauce|pizza)\b/i;
/** USDA group names before the food: "Beverages, almond milk, unsweetened". */
const GROUP = /^(beverages|sweeteners|spices|fats and oils)\s*,\s*/i;

/** The words of a name's first part, before any comma or note: "Cheese, Brie" → cheese. */
const headWords = (name: string) => foodWords(name.replace(/\([^)]*\)/g, " ").replace(GROUP, "").split(",")[0]!);

/** "unsalted butter" → "butter"; null when the words name a dish or another food ("grilled cheese", "cheese dip"). */
export function plainIngredient(name: string): string | null {
  const head = headWords(name);
  const last = head.at(-1);
  return last && INGREDIENTS.has(last) && !head.some((w) => DISH_WORDS.has(w)) ? last : null;
}

/** Whether a food may be offered for a described one. Always true unless a plain ingredient was described. */
export function isIngredientItself(described: string, foodName: string): boolean {
  const kind = plainIngredient(described);
  if (!kind) return true;
  const said = foodWords(described);
  const head = headWords(foodName);
  const last = head.at(-1);
  // "soy milk" is also written "Soymilk".
  if (last !== kind && last !== said.join("")) return false;
  if (DISH_ANYWHERE.test(foodName)) return false;
  const anyKind = kind === "oil" || kind === "cheese";
  return head.every((w) => said.includes(w) || (!DISH_WORDS.has(w) && (anyKind || !OTHER_FOODS.has(w))));
}
