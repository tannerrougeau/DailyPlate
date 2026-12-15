import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { cookedWeightOfLines, type PortionLine } from "@/utils/goalPortions";
import { cookedPerMeasured, edibleFractionOf, isBoneIn, nutritionForGrams } from "@/utils/ingredientNutrition";
import { mealPortionLines, servingParts } from "@/utils/mealPortions";
import { createPlannedMeal } from "@/utils/recipeDisplay";

const BONE_IN = "Chicken thighs (bone-in, skin-on)";
const line = (name: string, grams: number): PortionLine =>
  ({ ingredient: { name, quantity: 1, unit: "g", category: "Protein" }, role: "protein", state: "raw", grams, nutritionGrams: grams }) as unknown as PortionLine;

describe("S7: plated weight includes bones only for bone-in recipes", () => {
  it("knows which foods are bone-in", () => {
    expect(isBoneIn(BONE_IN)).toBe(true);
    expect(edibleFractionOf(BONE_IN)).toBeCloseTo(0.79);
    expect(isBoneIn("Chicken breast")).toBe(false);
    expect(isBoneIn("Lean ground turkey")).toBe(false);
  });

  it("bone-in: cooked meat plus the bone, which keeps its weight", () => {
    const raw = 400;
    const e = edibleFractionOf(BONE_IN);
    const expected = raw * e * cookedPerMeasured(BONE_IN) + raw * (1 - e);
    expect(cookedWeightOfLines([line(BONE_IN, raw)], true)).toBeCloseTo(expected);
    // Heavier than the same cut would weigh with only its meat cooked down.
    expect(expected).toBeGreaterThan(raw * e * cookedPerMeasured(BONE_IN));
  });

  it("boneless foods are unchanged (no bone weight added)", () => {
    const name = "Lean ground turkey";
    expect(cookedWeightOfLines([line(name, 300)], true)).toBeCloseTo(300 * cookedPerMeasured(name));
  });

  it("nutrition still counts only the edible part", () => {
    const whole = nutritionForGrams(BONE_IN, 400)!;
    const ediblePart = nutritionForGrams(BONE_IN, 400 * edibleFractionOf(BONE_IN))!;
    // nutritionForGrams applies the edible share once: 400 g as bought = 316 g eaten.
    expect(whole.calories).toBeCloseTo(ediblePart.calories / edibleFractionOf(BONE_IN));
    expect(whole.calories).toBeLessThan(nutritionForGrams("Chicken breast", 400)!.calories * 2);
  });

  it("the serving says the weight includes bone", () => {
    const recipe = recipeLibrary.find((r) => r.ingredients.some((i) => i.name === BONE_IN))!;
    const meal = createPlannedMeal("dinner", recipe);
    expect(mealPortionLines(meal, 1).some((l) => l.ingredient.name === BONE_IN)).toBe(true);
    const parts = servingParts(meal);
    const chicken = parts.find((p) => /thigh/i.test(p));
    if (chicken) expect(chicken).toMatch(/cooked, with bone$/);
    expect(parts.filter((p) => /with bone/.test(p)).every((p) => /thigh/i.test(p))).toBe(true);
  });
});
