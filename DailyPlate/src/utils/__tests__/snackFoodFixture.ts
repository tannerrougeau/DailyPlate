import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { snackFoodFrom, snackFoodName } from "@/utils/snackFoodPick";
import type { SnackFood } from "@/utils/snackFoods";

/** USDA's entry (per 100 g) and its portions, as search returns them. */
function usda(id: string, name: string, calories: number, carbs: number, portions: [string, number][]): { food: FoodItem; portions: FoodPortion[] } {
  return {
    food: { id: `usda:${id}`, name, servingLabel: "100 g", servingGrams: 100, calories, protein: 0.8, carbs, fat: 0.4, fiber: 2.4, micros: { sodium: 1, potassium: 150 }, source: "usda", sourceId: id, generic: true },
    portions: portions.map(([label, grams]) => ({ label, grams })),
  };
}

export const KIWI = usda("2709239", "Kiwi fruit, raw", 64, 14, [["1 fruit", 75], ["1 cup", 180]]);
export const APPLE = usda("2709215", "Apple, raw", 61, 14.8, [["1 small", 165], ["1 medium", 200], ["1 large", 242], ["1 cup", 110]]);
export const STRAWBERRIES = usda("2709283", "Strawberries, raw", 36, 7.96, [["1 fruit", 18], ["1 cup", 150]]);
export const BERRIES_MIXED = usda("2709271", "Berries", 44, 10, [["1 cup", 150]]);

export const snackFood = (f: { food: FoodItem; portions: FoodPortion[] }): SnackFood => snackFoodFrom(f.food, f.portions, snackFoodName(f.food))!;
export const kiwi = snackFood(KIWI);
export const apple = snackFood(APPLE);
export const strawberries = snackFood(STRAWBERRIES);
export const fruit = [kiwi, apple, strawberries];
