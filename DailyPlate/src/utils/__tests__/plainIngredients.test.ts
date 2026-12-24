import { describe, expect, it } from "vitest";
import { commonFormItems } from "@/server/foodSources";
import { describedMatch, describedQueries, describedQuery, readyFirst } from "@/utils/describeMatch";
import { manualFood, searchLocal } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { isIngredientItself, plainIngredient } from "@/utils/plainIngredients";

const usda = (name: string, i = 0): FoodItem => ({
  id: `usda:${name}${i}`, source: "usda", sourceId: `${name}${i}`, name, servingLabel: "100 g", servingGrams: 100,
  calories: 100, protein: 1, generic: true, dataset: "Survey (FNDDS)",
});
const saved = (name: string) => manualFood({ name, servingLabel: "1 serving", calories: 200, protein: 20 });
const item = (name: string, brand: string | null = null) => ({ name, brand, confidence: 0.9 });
const offered = (name: string, foods: string[]) => readyFirst(item(name), foods.map((n) => usda(n))).map((f) => f.name);

describe("Item 72: plain fats and ingredients (L10)", () => {
  const pork = saved("Pork loin, broiled");

  it('"1 tbsp oil" is olive oil, and broiled pork loin is never offered', () => {
    expect(describedQuery(item("oil"))).toBe("olive oil");
    expect(describedQueries(item("Oil"))).toEqual(["olive oil"]);
    expect(searchLocal("oil", [pork])).toEqual([]);
    expect(searchLocal("olive oil", [pork, saved("Olive oil")]).map((f) => f.name)).toEqual(["Olive oil"]);
    const remote = [usda("Pork loin, cooked with oil"), usda("Mayonnaise, reduced fat, with olive oil"), usda("Olive oil")];
    expect(describedMatch(item("oil"), { local: [pork], remote })?.name).toBe("Olive oil");
    expect(readyFirst(item("oil"), [pork, ...remote]).map((f) => f.name)).toEqual(["Olive oil"]);
  });

  it("another oil that's named, or a brand's oil, is used as named", () => {
    for (const n of ["coconut oil", "canola oil", "avocado oil"]) expect(describedQuery(item(n))).toBe(n);
    expect(describedMatch(item("coconut oil"), { local: [], remote: [usda("Olive oil"), usda("Coconut oil")] })?.name).toBe("Coconut oil");
    expect(describedQuery(item("oil", "Wesson"))).toBe("Wesson oil");
    const wesson = { ...usda("Vegetable Oil"), brand: "Wesson", generic: false, dataset: "Branded" };
    expect(describedMatch(item("oil", "Wesson"), { local: [], remote: [wesson] })?.name).toBe("Vegetable Oil");
  });

  it.each([
    ["butter", ["Butter", "Butter, salted", "Kerrygold Butter"], ["Peanut butter", "Butter oil, anhydrous", "Honey butter", "Egg, whole, fried with butter", "Pretzels, soft, no butter", "Bread and butter"]],
    ["cheese", ["Cheese, Brie", "Feta cheese", "Cheese, Cheddar"], ["Cheese dip", "Cheese ball", "Grilled cheese", "Macaroni and cheese", "Cheese sandwich, cheddar cheese, on white bread", "Pizza, cheese"]],
    ["milk", ["Milk", "Milk, whole", "Milk, reduced fat (2%)"], ["Milk shake with malt", "Milk dessert, frozen", "Chocolate milk, whole", "Cereal, with milk"]],
    ["sugar", ["Sugar", "Sugar, brown", "Sugars, granulated"], ["Sugar cookie", "Sugar cane beverage", "Toaster pastries, brown-sugar-cinnamon"]],
    ["salt", ["Salt, table", "Sea salt"], ["Butter, without salt", "Pumpkin, canned, with salt", "Taro, cooked, with salt"]],
    ["olive oil", ["Olive oil", "Oil, olive, salad or cooking"], ["Anchovies, canned in olive oil, with salt, drained", "Vegetable oil-butter spread, reduced calorie"]],
  ])("%s: the ingredient, never a dish that contains it", (name, yes, no) => {
    expect(offered(name, [...no, ...yes])).toEqual(yes);
    expect(describedMatch(item(name), { local: [], remote: no.map((n) => usda(n)) })).toBeNull();
    expect(offered(name, no)).toEqual([]);
  });

  it("plain cheese and salt have a USDA entry of their own", () => {
    expect(commonFormItems("cheese").map((f) => f.name)).toEqual(["Cheese"]);
    expect(describedMatch(item("cheese"), { local: [], remote: commonFormItems("cheese") })?.name).toBe("Cheese");
    expect(describedMatch(item("salt"), { local: [], remote: commonFormItems("salt") })?.name).toBe("Salt, table");
  });

  it("dishes and foods of their own still match when they're what was described", () => {
    for (const n of ["grilled cheese", "mac and cheese", "cheese dip", "milkshake", "sugar cookie", "salmon", "bread and butter"]) {
      expect(plainIngredient(n), n).toBeNull();
      expect(isIngredientItself(n, "Cheese sandwich, grilled"), n).toBe(true);
    }
    expect(offered("peanut butter", ["Peanut butter", "Peanut butter sandwich"])).toEqual(["Peanut butter"]);
    expect(offered("almond milk", ["Beverages, almond milk, unsweetened", "Almond milk"])).toHaveLength(2);
    expect(offered("soy milk", ["Soymilk, original", "Soy milk"])).toHaveLength(2);
    expect(offered("chocolate milk", ["Chocolate milk, whole"])).toHaveLength(1);
  });

  it("other saved-food searches still find part of a word", () => {
    expect(searchLocal("burger", [saved("Cheeseburger")])).toHaveLength(1);
    expect(searchLocal("butter", [saved("Peanut butter")])).toHaveLength(1);
  });
});
