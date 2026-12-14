/**
 * S9: things the user adds to a planned meal. Extra vegetables, fruit, herbs, spices and
 * low-calorie sauces up to about 100 kcal per meal are "free": they don't re-size the meal or
 * change its fit note, but they're always counted. Oils, butter, creamy dressings and sugary
 * sauces are never free. Numbers come from ingredients.json (P1), so only foods with data are offered.
 */
import type { RecipeIngredient } from "@/types";
import { addNutrients, ZERO_NUTRIENTS, type NutrientVector } from "@/utils/ingredientNutrition";
import { scaleNutrients } from "@/utils/goalPortions";
import { sidesNutrition } from "@/utils/mealSides";

/** About this many kcal of free additions per meal don't re-size the meal. */
export const FREE_ADDITION_KCAL = 100;

/** Never free: fats and sweet or creamy sauces. */
const NOT_FREE = /\b(oil|butter|ghee|margarine|dressing|ranch|caesar|mayo|mayonnaise|aioli|cream|honey|syrup|sugar|jam|jelly|bbq|barbecue|teriyaki|ketchup|hoisin|sweet chili|glaze)\b/i;

export function isFreeAddition(name: string): boolean {
  return !NOT_FREE.test(name);
}

export type AdditionOption = { id: string; label: string; item: RecipeIngredient };

const opt = (id: string, label: string, name: string, quantity: number, unit: string, category: RecipeIngredient["category"]): AdditionOption => ({
  id,
  label,
  item: { name, quantity, unit, category },
});

/** What "Add to this meal" offers. */
export const ADDITION_OPTIONS: AdditionOption[] = [
  opt("pepper", "½ cup bell pepper", "Bell pepper", 0.5, "cup", "Produce"),
  opt("broccoli", "1 cup broccoli", "Broccoli", 1, "cup", "Produce"),
  opt("green-beans", "1 cup green beans", "Green beans or broccoli", 1, "cup", "Produce"),
  opt("cucumber", "½ cup cucumber", "Cucumber", 0.5, "cup", "Produce"),
  opt("berries", "½ cup berries", "Berries", 0.5, "cup", "Produce"),
  opt("apple", "1 apple", "Apple", 1, "medium", "Produce"),
  opt("banana", "1 banana", "Banana", 1, "medium", "Produce"),
  opt("spinach", "1 cup spinach", "Baby spinach", 1, "cup", "Produce"),
  opt("tomatoes", "½ cup cherry tomatoes", "Cherry tomatoes", 0.5, "cup", "Produce"),
  opt("parsley", "2 tbsp parsley", "Fresh parsley", 2, "tbsp", "Produce"),
  opt("oregano", "1 tsp dried oregano", "Dried oregano", 1, "tsp", "Pantry"),
  opt("salsa", "2 tbsp salsa", "Salsa", 2, "tbsp", "Pantry"),
  opt("hot-sauce", "1 tsp hot sauce (Tabasco)", "Hot sauce (Tabasco)", 1, "tsp", "Pantry"),
  opt("mustard", "1 tbsp mustard", "Mustard", 1, "tbsp", "Pantry"),
  opt("lime", "1 tbsp lemon or lime juice", "Lime juice", 1, "tbsp", "Produce"),
  opt("soy", "1 tbsp soy sauce", "Soy sauce", 1, "tbsp", "Pantry"),
  opt("olive-oil", "1 tbsp olive oil", "Olive oil", 1, "tbsp", "Pantry"),
  opt("butter", "1 tbsp butter", "Butter", 1, "tbsp", "Dairy"),
  opt("teriyaki", "2 tbsp teriyaki sauce", "Teriyaki sauce", 2, "tbsp", "Pantry"),
  opt("honey", "1 tbsp honey", "Honey", 1, "tbsp", "Pantry"),
];

export function additionLabel(item: RecipeIngredient): string {
  return ADDITION_OPTIONS.find((o) => o.item.name === item.name && o.item.unit === item.unit)?.label ?? `${item.quantity} ${item.unit} ${item.name}`;
}

/** Everything added, counted in the meal's totals. */
export function additionsNutrition(additions: RecipeIngredient[] | undefined): NutrientVector {
  return sidesNutrition(additions);
}

/**
 * The part of the additions that re-sizes the meal: everything not free, plus free calories past
 * about 100 kcal. Empty (all zero) when only free additions up to 100 kcal were added.
 */
export function additionsSizingExtra(additions: RecipeIngredient[] | undefined): NutrientVector {
  if (!additions?.length) return { ...ZERO_NUTRIENTS };
  const free = additions.filter((a) => isFreeAddition(a.name));
  const notFree = additions.filter((a) => !isFreeAddition(a.name));
  let extra = sidesNutrition(notFree);
  const freeN = sidesNutrition(free);
  if (freeN.calories > FREE_ADDITION_KCAL) {
    extra = addNutrients(extra, scaleNutrients(freeN, (freeN.calories - FREE_ADDITION_KCAL) / freeN.calories));
  }
  return extra;
}
