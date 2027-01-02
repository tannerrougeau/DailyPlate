import { describe, expect, it } from "vitest";
import type { MealTrackingEntry } from "@/types";
import { addedMealEntry, linesTotal, recipeFromAddedMeal } from "@/utils/addedMeal";
import { dishMealName, nameAfterPick, splitMeal } from "@/utils/describedDish";
import { isDescribedLog, loggedTitle, reopenMeal } from "@/utils/eatenMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { editedLine, newLine, scannedLine, sizedLine, withPortions, type WantedAmount } from "@/utils/mealBuilder";
import { linesOfMeal } from "@/utils/mealLines";
import { foodLogForServings } from "@/utils/mealTracking";
import { meatSizes, usualOunces } from "@/utils/meatSizes";
import { allRecipes } from "@/recipes/recipePool";
import { filterRecipesForLibrary, recipeMatchesSearch, RECIPE_CATEGORY_TABS } from "@/utils/recipeProteinSource";
import { savedMealEntry, savedMealsIn } from "@/utils/savedMeals";
import { asSandwichPart } from "@/utils/sandwich";

const usda = (sourceId: string, name: string, calories: number, protein: number): FoodItem => ({
  id: `usda:${sourceId}`, name, servingLabel: "100 g", servingGrams: 100, calories, protein, carbs: 3, fat: 2, fiber: 0, micros: { sodium: 900 }, source: "usda", sourceId, generic: true, kcalPer100g: calories,
});
const turkey = usda("2706215", "Turkey, prepackaged or deli, luncheon meat", 106, 15);
const ham = usda("2705878", "Ham, sliced, prepackaged or deli, luncheon meat", 120, 17);
const bread = usda("2707598", "Bread, white", 267, 9);
const coffee = usda("2710000", "Coffee, brewed", 1, 0.1);
const f = (name: string, more = {}) => ({ name, brand: null, amount: null, unit: null, confidence: 1, ...more });
const line = (food: FoodItem, wanted: WantedAmount) => withPortions(newLine("k", food, wanted), [{ label: "1 slice", grams: 28 }]);
const sizes = (usual: number) => meatSizes(usual).map((s) => s.oz);

describe("B1: meat sizes", () => {
  it("deli turkey in a home sandwich: 1 / 2 / 3 oz, 2 picked", () => {
    const [item] = asSandwichPart(f("turkey"), false);
    const usual = usualOunces(item!, false);
    expect(sizes(usual!)).toEqual([1, 2, 3]);
    expect(line(turkey, { ...item!, usual })).toMatchObject({ amount: "2", unit: "oz", meat: 2, typical: true });
  });

  it("restaurant BBQ chicken: 2.5 / 4 / 5.5 oz, 4 picked, without F6's second row of sizes", () => {
    const [item] = asSandwichPart(f("bbq chicken"), true);
    const usual = usualOunces(item!, true);
    expect(sizes(usual!)).toEqual([2.5, 4, 5.5]);
    const row = line(usda("1", "Barbecue chicken", 180, 25), { ...item!, restaurant: true, usual });
    expect(row).toMatchObject({ amount: "4", unit: "oz" });
    expect(row.sizing).toBeUndefined();
    expect(line(turkey, { ...item!, size: "large", usual }).amount).toBe("5.5");
  });

  it("other dishes use L10's 4 oz; an amount that was given stays", () => {
    expect(usualOunces(f("salmon"), false)).toBe(4);
    expect(line(turkey, { ...f("salmon"), usual: 4 })).toMatchObject({ amount: "4", unit: "oz" });
    expect(line(turkey, { ...f("salmon", { amount: 6, unit: "oz" }), usual: 4 })).toMatchObject({ amount: "6", unit: "oz", meat: 4, typical: false });
  });

  it("not for bacon, tofu, other foods or a named brand", () => {
    for (const n of ["bacon", "tofu", "tomato", "chicken soup", "chicken sandwich"]) expect(usualOunces(f(n), false), n).toBeUndefined();
    expect(usualOunces(f("chicken", { brand: "Tyson" }), false)).toBeUndefined();
  });

  it("a picked size is the user's amount", () => {
    expect(editedLine({ ...line(turkey, { ...f("turkey"), usual: 2 }), amount: "3" })).toMatchObject({ amount: "3", typical: false, edited: true, meat: 2 });
  });

  it("another choice renames the meal: turkey to ham, not one deli turkey to another", () => {
    expect(nameAfterPick("deli turkey", "Turkey, white, rotisserie, deli cut")).toBe("deli turkey");
    expect(nameAfterPick("deli turkey", ham.name)).toBe("Ham");
    expect(nameAfterPick("deli turkey", "Ham, turkey, sliced, extra lean")).toBe("turkey Ham");
    expect(nameAfterPick("bbq chicken", "Chicken breast, rotisserie", "Rotisserie chicken breast")).toBe("bbq chicken");
    expect(nameAfterPick("grilled chicken", "Chicken breast, rotisserie", "Rotisserie chicken breast")).toBe("Rotisserie chicken breast");
    expect(nameAfterPick("tuna", "Fish, salmon, Atlantic, cooked")).toBe("salmon");
    const dish = { id: "d", name: "Sandwich" };
    const foods = (meat: string) => ["sandwich bread", meat].map((name, i) => ({ name, group: `g${i}`, batch: 0, dish }));
    expect(dishMealName(foods(nameAfterPick("deli turkey", ham.name)), splitMeal(foods("Ham"))!.dish)).toBe("Ham Sandwich");
    const kcal = (food: FoodItem) => linesTotal([sizedLine(line(food, { ...f("x"), usual: 2 }))!]).calories;
    expect(kcal(ham)).toBeGreaterThan(kcal(turkey));
  });
});

describe("R3: All on the Recipes screen", () => {
  const library = allRecipes([]);
  const found = (tab: "all" | "breakfast") => filterRecipesForLibrary(library, tab, "all", "chicken");

  it("is the first tab", () => expect(RECIPE_CATEGORY_TABS.map((t) => t.label)).toEqual(["All", "Breakfast", "Lunch", "Dinner", "Snacks"]));

  it("search looks in the highlighted one only; All looks in every recipe", () => {
    expect(found("breakfast").every((r) => r.mealSlots.includes("breakfast"))).toBe(true);
    expect(found("all").length).toBeGreaterThan(found("breakfast").length);
    expect(new Set(found("all").map((r) => r.id))).toEqual(new Set(library.filter((r) => !r.tags.includes("beverage") && !r.id.startsWith("bev-") && recipeMatchesSearch(r, "chicken")).map((r) => r.id)));
  });

  it("my saved meals follow the highlighted one too", () => {
    const meals = ["breakfast", "dinner"].map((slot) => ({ id: slot, name: slot, meal: { lines: [], slot, savedAt: "" } })) as never;
    expect(savedMealsIn(meals, "all")).toHaveLength(2);
    expect(savedMealsIn(meals, "dinner").map((m) => m.id)).toEqual(["dinner"]);
  });
});

const KEY = "2027-01-01";
const eat = (name: string, parts: [FoodItem, number][], slot: "dinner" | undefined = "dinner") =>
  addedMealEntry({ dateKey: KEY, slot, name, made: 1, ate: 1, lines: parts.map(([food, oz]) => sizedLine(line(food, { amount: oz, unit: "oz" }))!) });
const today = async () => {
  const { loadStore } = await import("@/store/__tests__/storeHelpers");
  const { useAppStore: s } = await loadStore();
  s.setState({ todayDateKey: KEY, autoPlannedDateKey: null, savedSnacks: [] });
  s.getState().planTodayIfEmpty();
  return s;
};

describe("L11: eaten meals stay open", () => {
  it("a described dinner opens its parts with what was logged", () => {
    const entry = eat("Deli Turkey Sandwich", [[bread, 2], [turkey, 2]]);
    const { name, foods } = reopenMeal(entry, loggedTitle(entry), [{ ...eat("Coffee, brewed", [[coffee, 8]]), loggedAt: "x" }]);
    // Named from its foods, so it follows them.
    expect(name).toBe("");
    expect(foods.map((x) => x.called ?? x.line.food.name)).toEqual(["Bread, white", "Deli Turkey", "Coffee, brewed"]);
    const rows = foods.map((x, i) => scannedLine(`k${i}`, x.line));
    expect(rows.map((r) => [r.amount, r.unit])).toEqual([["2", "oz"], ["2", "oz"], ["8", "oz"]]);
    const again = addedMealEntry({ dateKey: KEY, slot: "dinner", name: "x", made: 1, ate: 1, lines: rows.slice(0, 2).map((r) => sizedLine(r)!) });
    expect(again.calories).toBe(entry.calories);
    expect(again.protein).toBe(entry.protein);
    expect(again.micros!.sodium).toBeCloseTo(entry.micros!.sodium!, -1);
    expect(again.foods!.map((x) => x.sourceId)).toEqual(entry.foods!.map((x) => x.sourceId));
    const named = foods.map((x) => ({ name: x.called ?? x.line.food.name, group: x.group, batch: 0, dish: x.dish }));
    expect(splitMeal(named)).toMatchObject({ meal: [0, 1], others: [[2]] });
  });

  it("keeps a name the user typed, and opens logs without saved foods as one food", () => {
    const entry = eat("My usual", [[bread, 2], [turkey, 2]]);
    expect(reopenMeal(entry, "My usual").name).toBe("My usual");
    const { foods: _f, ...old } = entry;
    const [only] = reopenMeal(old, "My usual").foods;
    expect(linesTotal([only!.line]).calories).toBe(entry.calories);
  });

  it("an edit updates the log, and undo puts it back with its lines", async () => {
    const s = await today();
    const entry = eat("Deli Turkey Sandwich", [[bread, 2], [turkey, 2]]);
    const line = { ...eat("Coffee, brewed", [[coffee, 8]]), loggedAt: "2027-01-01T23:00:00.000Z" };
    s.getState().ateSomethingElse(KEY, "dinner", entry);
    s.getState().logMealLines(KEY, "dinner", [line]);
    const before = structuredClone({ t: s.getState().mealTracking, p: s.getState().dailyPlans, l: s.getState().snackLogs });
    const undo = s.getState().editEatenMeal(KEY, "dinner", () => eat("Ham Sandwich", [[bread, 2], [ham, 3]]), [])!;
    const now = s.getState().mealTracking[KEY]!.dinner!;
    expect(now).toMatchObject({ note: "Ham Sandwich", loggedAt: entry.loggedAt });
    expect(now.calories).toBeGreaterThan(entry.calories!);
    const meal = s.getState().dailyPlans[KEY]!.find((m) => m.slot === "dinner")!;
    expect(meal.recipe.name).toBe("Ham Sandwich");
    expect(meal.original).toBeDefined();
    expect(linesOfMeal(s.getState().snackLogs[KEY], "dinner")).toEqual([]);
    undo();
    expect({ t: s.getState().mealTracking, p: s.getState().dailyPlans, l: s.getState().snackLogs }).toEqual(before);
    // Past days never change (D8).
    expect(s.getState().editEatenMeal("2026-12-31", "dinner", () => entry)).toBeNull();
  });

  it("its parts can be saved as Restaurant (for tracking) or as a recipe", async () => {
    const s = await today();
    const entry = eat("Deli Turkey Sandwich", [[bread, 2], [turkey, 2]]);
    const lines = reopenMeal(entry, "Deli Turkey Sandwich").foods.map((x, i) => sizedLine(scannedLine(`k${i}`, x.line))!);
    const saved = s.getState().saveTrackingMeal({ name: "Deli Turkey Sandwich", slot: "dinner", lines });
    expect(s.getState().savedSnacks).toHaveLength(1);
    expect(savedMealEntry(KEY, "dinner", saved).calories).toBe(entry.calories);
    expect(recipeFromAddedMeal({ name: "x", slot: "dinner", lines, made: 1, nextNumber: 1 }).ingredients).toHaveLength(2);
  });

  it("a planned recipe's amount changes its log with an undo, and it isn't a described meal", async () => {
    const s = await today();
    const meal = s.getState().dailyPlans[KEY]!.find((m) => m.slot === "dinner")!;
    const one = foodLogForServings(KEY, meal, 1);
    s.getState().setMealTracking(KEY, "dinner", one);
    expect(isDescribedLog(one, meal)).toBe(false);
    const undo = s.getState().editEatenMeal(KEY, "dinner", () => foodLogForServings(KEY, meal, 2))!;
    expect(s.getState().mealTracking[KEY]!.dinner).toMatchObject({ portionMultiplier: 2, loggedAt: one.loggedAt });
    expect(s.getState().dailyPlans[KEY]!.find((m) => m.slot === "dinner")!.recipe.id).toBe(meal.recipe.id);
    undo();
    expect(s.getState().mealTracking[KEY]!.dinner).toEqual(one);
  });

  it("an extra meal can be changed too", async () => {
    const s = await today();
    const entry: MealTrackingEntry = eat("Deli Turkey Sandwich", [[bread, 2], [turkey, 2]], undefined);
    delete entry.slot;
    s.getState().addSnackLog(KEY, entry);
    const undo = s.getState().editExtraMeal(KEY, entry.loggedAt, eat("Ham", [[ham, 2]], undefined))!;
    expect(s.getState().snackLogs[KEY]!.map((e) => e.note)).toEqual(["Ham"]);
    undo();
    expect(s.getState().snackLogs[KEY]).toEqual([entry]);
  });
});
