import { describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { gramsForIngredient, isSalt, matchIngredient, nutritionForGrams } from "@/utils/ingredientNutrition";
import { formatPortionLine } from "@/utils/goalPortions";
import { createPlannedMeal, resolveRecipeIngredients, resolveRecipeInstructions } from "@/utils/recipeDisplay";
import { mealPortionLines } from "@/utils/mealPortions";
import { mealFoodParts } from "@/utils/mealNutrients";
import { fdcIdOf, microsForFdc, partForGrams } from "@/utils/micros";
import { buildUserRecipe, type UserRecipeDraft } from "@/utils/userRecipe";
import { stepsUseSalt, withUnstatedSalt } from "@/utils/unstatedSalt";

describe("recipe servings", () => {
  it("treats the ingredient list ÷ servings as one serving", () => {
    const eggBites = recipeLibrary.find((r) => r.name === "High Protein Egg Bites")!;
    expect(eggBites.servings).toBe(3);
    const eggs = resolveRecipeIngredients(eggBites).find((i) => i.name === "Eggs")!;
    expect(eggs.quantity).toBeCloseTo(4 / 3, 6);
  });

  it("recipes without servings keep their list as one serving", () => {
    const teriyaki = recipeLibrary.find((r) => r.name === "Teriyaki Turkey Rice Bowls")!;
    expect(teriyaki.servings).toBeUndefined();
    expect(resolveRecipeIngredients(teriyaki)[0]!.quantity).toBe(teriyaki.ingredients[0]!.quantity);
  });
});

describe("ingredient entries", () => {
  it("bone-in thighs count only the edible part for nutrition", () => {
    const food = matchIngredient("Chicken thighs (bone-in, skin-on)")!;
    const fraction = food.edible!.fraction;
    expect(fraction).toBeGreaterThan(0.6);
    expect(fraction).toBeLessThan(1);
    const n = nutritionForGrams("Chicken thighs (bone-in, skin-on)", 100)!;
    expect(n.calories).toBeCloseTo(food.per100g.calories * fraction, 6);
  });

  it("cheeses and chives have their own entries", () => {
    expect(matchIngredient("Pepper Jack cheese, shredded")!.id).toBe("pepper-jack");
    expect(matchIngredient("Gruyère cheese, shredded")!.id).toBe("gruyere");
    expect(matchIngredient("Swiss cheese, shredded")!.id).toBe("swiss");
    expect(matchIngredient("Fresh chives, chopped")!.id).toBe("chives");
  });

  it("light cream cheese is low fat, not fat free", () => {
    expect(matchIngredient("Light cream cheese")!.per100g.fat).toBeGreaterThan(5);
  });

  it("hash browns carry no added fat (the recipe measures its own oil)", () => {
    expect(matchIngredient("Shredded hash browns (cooked)")!.per100g.fat).toBeLessThan(1);
  });
});

describe("amount state matches its values", () => {
  it.each([
    ["Broccoli florets", "broccoli-raw", "raw"],
    ["Broccoli", "broccoli-raw", "raw"],
    ["Steamed broccoli", "broccoli-cooked", "cooked"],
    ["Turkey bacon", "turkey-bacon", "as-sold"],
    ["Turkey burger patty", "turkey-patty-raw", "raw"],
    ["Cooked salmon or tuna", "salmon-cooked", "cooked"],
    ["Sliced turkey breast", "turkey-deli", "as-sold"],
    ["Roasted red peppers, diced", "peppers-roasted-jarred", "as-sold"],
    ["Dried oregano", "oregano", "as-sold"],
  ])("%s uses %s (%s)", (name, id, state) => {
    const food = matchIngredient(name)!;
    expect(food.id).toBe(id);
    expect(food.state).toBe(state);
  });

  it("raw broccoli weighs about 91 g per cup", () => {
    expect(matchIngredient("Broccoli florets")!.grams.cup).toBe(91);
  });

  it("turkey bacon uses as-packaged values", () => {
    expect(matchIngredient("Turkey bacon")!.per100g.calories).toBe(218);
  });
});

describe("recipe fixes", () => {
  const scoops = (recipeName: string, variationId: string) =>
    resolveRecipeIngredients(recipeLibrary.find((r) => r.name === recipeName)!, variationId)
      .filter((i) => /protein powder/i.test(i.name))
      .reduce((sum, i) => sum + i.quantity, 0);

  it("flavored overnight oats keep 1 scoop of protein powder in total", () => {
    expect(scoops("High Protein Overnight Oats", "chocolate-banana-nut")).toBeCloseTo(1, 6);
    expect(scoops("High Protein Overnight Oats", "strawberry")).toBeCloseTo(1, 6);
  });

  it("Breakfast Taco and Breakfast Sandwich are meals, not snacks", () => {
    for (const name of ["Breakfast Taco", "Breakfast Sandwich"]) {
      expect(recipeLibrary.find((r) => r.name === name)!.mealSlots).toEqual(["breakfast"]);
    }
  });

  it("flour Breakfast Tacos use two small tortillas", () => {
    const taco = recipeLibrary.find((r) => r.name === "Breakfast Taco")!;
    const tortilla = resolveRecipeIngredients(taco, "pork-bacon-flour").find((i) => /tortilla/i.test(i.name))!;
    expect(tortilla).toMatchObject({ quantity: 2, unit: "small" });
    expect(matchIngredient(tortilla.name)!.grams.small).toBe(32);
  });
});

describe("Item 78: salt without an amount, and real seasoning mixes (N1, P1)", () => {
  const find = (name: string) => recipeLibrary.find((r) => r.name === name)!;
  const variations = recipeLibrary.flatMap((r): [string, string | undefined][] => (r.variationDetails?.length ? r.variationDetails.map((v) => [r.name, v.id]) : [[r.name, undefined]]));
  const saltOf = (name: string, v?: string) => resolveRecipeIngredients(find(name), v).filter((i) => isSalt(i.name));
  const sodiumOf = (name: string, grams: number) => partForGrams(name, grams)!.micros.sodium!;

  it("every recipe whose steps use salt lists it once, with an amount", () => {
    for (const [name, v] of variations) {
      if (!stepsUseSalt(resolveRecipeInstructions(find(name), v))) continue;
      const salt = saltOf(name, v);
      expect(salt, `${name} ${v}`).toHaveLength(1);
      expect(gramsForIngredient(salt[0]!), `${name} ${v}`).toBeGreaterThan(0);
    }
  });

  it.each<[string, string | undefined]>([
    ...["mixed-veg", "greek-orzo", "mediterranean", "french-onion", "baked-crack", "greek-tzatziki"].map((v): [string, string] => ["Sheet Pan Chicken + Veggies", v]),
    ["Rotisserie Chicken + Veg + Rice Meal Prep", "broccoli-carrots"],
    ["Turkey & Black Bean Chili", undefined],
    ["Turkey Chili No Beans", "classic"],
    ["Turkey Chili No Beans", "extra-vegetables"],
  ])("%s %s: ⅛ tsp, about 290 mg, shown in the details and counted in the meal", (name, v) => {
    const meal = createPlannedMeal("dinner", find(name), { selectedVariationId: v });
    const line = mealPortionLines(meal).find((l) => isSalt(l.ingredient.name))!;
    expect(formatPortionLine(line)).toBe("Salt: ⅛ tsp");
    expect(Math.round(sodiumOf("Salt", line.nutritionGrams!) / 10) * 10).toBe(290);
    expect(mealFoodParts(meal).some((p) => Math.round((p.micros.sodium ?? 0) / 10) === 29)).toBe(true);
  });

  it("two people's batch has ¼ tsp; optional salt is a pinch", () => {
    const line = mealPortionLines(createPlannedMeal("dinner", find("Turkey & Black Bean Chili")), 2).find((l) => isSalt(l.ingredient.name))!;
    expect(formatPortionLine(line)).toBe("Salt: ¼ tsp");
    expect(saltOf("Caprese snack plate")).toMatchObject([{ name: "Salt (optional)", quantity: 1, unit: "pinch" }]);
  });

  it("ranch and chili seasoning are the dry packet mixes, with their sodium", () => {
    expect([fdcIdOf("Ranch seasoning mix"), fdcIdOf("Mild chili seasoning"), fdcIdOf("Chili powder")]).toEqual([2008819, 2544657, 171319]);
    for (const n of ["Ranch seasoning mix", "Mild chili seasoning"]) expect(matchIngredient(n)!.usda!.dataType).toBe("Branded");
    const sodium = (name: string, unit: string) => Math.round(microsForFdc(fdcIdOf(name), gramsForIngredient({ name, quantity: 1, unit })!).sodium!);
    expect(sodium("Ranch seasoning mix", "tsp")).toBe(260);
    expect(sodium("Mild chili seasoning", "tbsp")).toBe(340);
  });

  it("a recipe typed in by hand follows the same rule", () => {
    const chicken = { name: "Chicken breast (boneless)", quantity: 6, unit: "oz", category: "Protein" as const };
    const salt = { name: "Salt", quantity: 0.125, unit: "tsp", category: "Spices" };
    const draft: UserRecipeDraft = { name: "Mine", mealSlot: "dinner", ingredients: [chicken], instructions: ["Season with salt and roast."], tags: [], variations: [{ label: "Extra", ingredients: [], instructions: ["Salt to taste."] }] };
    const { recipe } = buildUserRecipe(draft, { targets: { calories: 2000, protein: 140, carbs: 200, fat: 70, fiber: 28 }, nextNumber: 99 });
    expect(recipe.ingredients[1]).toEqual(salt);
    expect(recipe.variationDetails![0]!.ingredients).toEqual([]); // already in the base list
    expect(withUnstatedSalt([{ ...salt, name: "Salt (to taste)", quantity: 1, unit: "serving", category: "Spices" }], [])).toMatchObject([{ quantity: 0.125, unit: "tsp" }]);
    expect(withUnstatedSalt([{ ...salt, quantity: 0.5, category: "Spices" }], ["Add salt."])).toMatchObject([{ quantity: 0.5 }]);
  });

  it.each([
    ["Cook pasta in salted boiling water.", true],
    ["Season with salt and pepper", true],
    ["Melt unsalted butter.", false],
    ["Spread the salted butter.", false],
    ["Use a salt-free blend; no salt needed.", false],
  ])("%s → %s", (step, uses) => expect(stepsUseSalt([step])).toBe(uses));
});
