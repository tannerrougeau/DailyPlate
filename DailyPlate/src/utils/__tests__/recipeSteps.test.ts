import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { recipeExcludedByDislikeChips, textHasFood } from "@/utils/chipMatching";
import { resolveRecipeIngredients, resolveRecipeInstructions, resolveRecipeMacros } from "@/utils/recipeDisplay";
import before from "./recipeNutrition.json";

const builds = recipeLibrary.flatMap((recipe) => (recipe.variationDetails?.map((v) => v.id) ?? [undefined]).map((id) => ({ key: id ? `${recipe.id}/${id}` : recipe.id, recipe, id })));
const g = (n: number) => String(Number(n.toPrecision(6)));

describe("R4: short steps", () => {
  it("every recipe, in every build and with any rice or fat swap, has 1 to 6 steps of one sentence and at most 15 words", () => {
    const wrong: string[] = [];
    for (const { key, recipe, id } of builds)
      for (const carb of ["white-rice", "riced-cauliflower", "riced-broccoli"] as const)
        for (const fat of ["olive-oil", "butter"] as const) {
          const steps = resolveRecipeInstructions(recipe, id, carb, fat);
          if (steps.length < 1 || steps.length > 6) wrong.push(`${key}: ${steps.length} steps`);
          for (const s of steps) if (s.split(/\s+/).length > 15 || /[.!?;]\s/.test(s) || !s.endsWith(".")) wrong.push(`${key}: ${s}`);
        }
    expect([...new Set(wrong)]).toEqual([]);
  });

  it("no step repeats an amount from the ingredient list", () => {
    for (const { key, recipe, id } of builds)
      for (const s of resolveRecipeInstructions(recipe, id)) expect(`${key}: ${s}`).not.toMatch(/\d\s*(g|oz|cups?|tbsp|tsp|scoops?|slices?|cloves?)\b/i);
  });

  it("every recipe's ingredients and nutrition are as they were before its steps were shortened", () => {
    const now = Object.fromEntries(
      builds.map(({ key, recipe, id }) => {
        const m = resolveRecipeMacros(recipe, id);
        return [key, `${g(m.calories)} kcal P${g(m.protein)} C${g(m.carbs)} F${g(m.fat)} | ${resolveRecipeIngredients(recipe, id).map((i) => `${g(i.quantity)} ${i.unit} ${i.name}`).join("; ")}`];
      }),
    );
    expect(now).toEqual(before);
  });

  it("the breakfast taco reads from bacon to fold, and rice vinegar stays rice vinegar when the rice is swapped", () => {
    const taco = recipeLibrary.find((r) => r.id === "breakfast-taco-59")!;
    expect(resolveRecipeInstructions(taco, "pork-bacon-flour", undefined, "butter")).toEqual([
      "Cook the bacon in a skillet over medium until crisp, then set aside.",
      "Whisk the eggs with the salt and pepper.",
      "Melt butter over medium-low and gently scramble the eggs until just set.",
      "Warm the tortillas in a dry skillet, 30 seconds per side, until soft.",
      "Fill the tortillas with the eggs and bacon, then fold.",
    ]);
    const orange = resolveRecipeInstructions(recipeLibrary.find((r) => r.name === "Orange Chicken Rice Bowl")!, undefined, "riced-broccoli").join(" ");
    expect(orange).toContain("rice vinegar");
    expect(orange).toContain("Serve over the riced broccoli");
  });
});

describe("foods to avoid still work with the shorter steps", () => {
  const avoided = (chip: string) => recipeLibrary.filter((r) => recipeExcludedByDislikeChips(r, [chip])).map((r) => r.name);
  it("gluten covers the breakfast sandwich, biscuits included, and not an unwrapped cheese stick", () => {
    expect(avoided("gluten")).toContain("Breakfast Sandwich");
    expect(avoided("gluten")).not.toContain("String cheese");
  });
  it("a plural finds the single food, and olives aren't olive oil", () => {
    expect(textHasFood("apple with peanut butter", "apples")).toBe(true);
    expect(textHasFood("toss with olive oil", "olives")).toBe(false);
    expect(textHasFood("kalamata olives", "olives")).toBe(true);
    expect(textHasFood("walnut", "nuts")).toBe(true);
  });
});
