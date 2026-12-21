import { describe, expect, it } from "vitest";
import { addedMealEntry, eatenFromPot, linesTotal, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { estimate, estimateEntry, oilAllowance } from "@/utils/quickEstimate";
import { useAppStore } from "@/store/useAppStore";
import type { FoodItem } from "@/utils/foodTypes";

const food = (name: string, calories: number, protein: number, servingGrams: number | null = 100): FoodItem => ({
  id: `manual:${name}`,
  name,
  servingLabel: servingGrams ? `${servingGrams} g` : "1 serving",
  servingGrams,
  calories,
  protein,
  carbs: 10,
  fat: 5,
  source: "manual",
  sourceId: name,
});

const pot: AddedLine[] = [
  { food: food("Chicken breast", 165, 31), servings: 4 },
  { food: food("Rice", 130, 3), servings: 3 },
  { food: food("Teriyaki sauce", 90, 1, null), servings: 1 },
];

describe("L9: Add meal on Today", () => {
  it("adds up the ingredients, then logs total ÷ servings made × servings eaten", () => {
    const total = linesTotal(pot);
    expect(total.calories).toBe(165 * 4 + 130 * 3 + 90);
    expect(total.protein).toBe(31 * 4 + 3 * 3 + 1);
    expect(eatenFromPot(pot, 4, 1).calories).toBeCloseTo(total.calories / 4, 5);
    expect(eatenFromPot(pot, 4, 1.5).calories).toBeCloseTo((total.calories / 4) * 1.5, 5);
  });

  it("a chosen planned meal logs as 'something else' on that slot", () => {
    const e = addedMealEntry({ dateKey: "2026-12-14", slot: "dinner", name: "Teriyaki bowl", lines: pot, made: 4, ate: 1 });
    expect(e).toMatchObject({ status: "custom", slot: "dinner", source: "manual", note: "Teriyaki bowl" });
    expect(e.calories).toBe(Math.round(linesTotal(pot).calories / 4));
  });

  it("an extra meal lands in the day's added items", () => {
    const e = addedMealEntry({ dateKey: "2026-12-14", name: "", lines: pot, made: 2, ate: 1 });
    expect(e.slot).toBeUndefined();
    expect(e.note).toBe("Home-cooked meal");
    useAppStore.setState({ snackLogs: {} });
    useAppStore.getState().addSnackLog("2026-12-14", e);
    expect(useAppStore.getState().snackLogs["2026-12-14"]).toHaveLength(1);
  });

  it("Save as recipe: per-serving nutrition equals the ingredient total ÷ servings made", () => {
    const r = recipeFromAddedMeal({ name: "Teriyaki bowl", slot: "dinner", lines: pot, made: 4, nextNumber: 10001 });
    const total = linesTotal(pot);
    expect(r.calories).toBe(Math.round(total.calories / 4));
    expect(r.protein).toBe(Math.round(total.protein / 4));
    expect(r.servings).toBe(4);
    expect(r.isUserRecipe).toBe(true);
    expect(r.ingredients).toEqual([
      { name: "Chicken breast", quantity: 400, unit: "g", category: "Protein", role: "protein" },
      { name: "Rice", quantity: 300, unit: "g", category: "Grains", role: "carb" },
      { name: "Teriyaki sauce", quantity: 1, unit: "1 serving", category: "Pantry", role: "flavor" },
    ]);
  });

  it("quick estimate from home asks about oil or butter: none, 1 tsp or 1 tbsp, never the restaurant 1 tbsp on its own", () => {
    const input = { place: "home" as const, main: { id: "pad-thai", times: 2 }, size: "regular" as const, sides: [], sauces: [] };
    const none = estimate(input)!;
    expect(none.oil).toBe(0);
    expect(estimate({ ...input, homeOil: "none" })!.calories).toBeCloseTo(none.calories, 5);
    const tsp = estimate({ ...input, homeOil: "tsp" })!;
    const tbsp = estimate({ ...input, homeOil: "tbsp" })!;
    expect(tsp.calories - none.calories).toBeCloseTo(oilAllowance("tsp").calories, 5);
    expect(tbsp.calories - none.calories).toBeCloseTo(oilAllowance("tbsp").calories, 5);
    expect(tbsp.oil / tsp.oil).toBeCloseTo(3, 1);
    expect(none.fatIncluded).toBe(false);
    expect(estimateEntry("2026-12-14", undefined, tbsp).slot).toBeUndefined();
  });
});
