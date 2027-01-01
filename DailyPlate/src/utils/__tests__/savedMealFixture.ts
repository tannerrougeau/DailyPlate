import type { AddedLine } from "@/utils/addedMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { newLine, sizedLine, withPortions } from "@/utils/mealBuilder";

const usda = (sourceId: string, name: string, n: [number, number, number, number, number], sodium: number): FoodItem => ({
  id: `usda:${sourceId}`, source: "usda", sourceId, name, servingLabel: "100 g", servingGrams: 100, generic: true,
  calories: n[0], protein: n[1], carbs: n[2], fat: n[3], fiber: n[4], kcalPer100g: n[0], micros: { sodium },
});
const row = (food: FoodItem, portion: string, grams: number, amount: number, unit: string): AddedLine =>
  sizedLine(withPortions(newLine(food.id, food, { amount, unit, name: food.name }), [{ label: portion, grams }]))!;

/** A smoked salmon bagel with cream cheese, as the list holds it (values near USDA's). */
export const usdaRows: AddedLine[] = [
  row(usda("2707684", "Bagel", [264, 10.6, 52.4, 1.3, 1.6], 422), "1 regular", 105, 1, "regular"),
  row(usda("2706292", "Salmon, smoked", [117, 18.3, 0, 4.3, 0], 672), "1 slice", 20, 2, "oz"),
  row(usda("2705760", "Cream cheese", [350, 6.2, 5.5, 34.4, 0], 314), "1 tbsp", 14.5, 2, "tbsp"),
];
