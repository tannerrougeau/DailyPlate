import "@/test/pinnedClock";
/** Item 83: a bread named by its kind (B1), and a described dish as one meal that can be saved (B6). */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MealParts } from "@/components/MealParts";
import { SliceSizes } from "@/components/MealBuilder";
import { addedMealEntry, linesTotal } from "@/utils/addedMeal";
import { dishMealName, isDishMeal, isLeftOut, leftOut, withoutLeftOut } from "@/utils/describedDish";
import { describedMatch, describedOutcome, refineDescribed, type CheckedFood } from "@/utils/describeMatch";
import { everydayForms, isNamedBread, knownPortions } from "@/utils/everydayForms";
import { newLine, sizedLine, sliceSizes, withPortions } from "@/utils/mealBuilder";
import { matchingSavedMeals } from "@/utils/savedMeals";
import type { FoodItem } from "@/utils/foodTypes";

const TEXT = "deli turkey and bacon avocado sourdough sandwich. no cheese";
const f = (name: string, amount: number | null = null, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
/** The ways the AI can split it, with "no cheese" kept, listed or dropped. */
const SPLITS = {
  "one food": [f("deli turkey and bacon avocado sourdough sandwich")],
  "one food, no cheese in its name": [f("deli turkey and bacon avocado sourdough sandwich no cheese")],
  "its parts": [f("deli turkey"), f("bacon"), f("avocado"), f("sourdough bread")],
  "its parts and cheese": [f("deli turkey"), f("bacon"), f("avocado"), f("sourdough"), f("cheese")],
  "its parts and no cheese": [f("deli turkey"), f("bacon"), f("avocado"), f("sourdough sandwich"), f("no cheese")],
};
const made = (text: string, foods: ReturnType<typeof f>[]): CheckedFood[] =>
  refineDescribed(text, foods).flatMap((x) => {
    const out = describedOutcome(x, { local: [], remote: [] });
    return out.kind === "build" ? out.foods : [x];
  });
const named = (foods: CheckedFood[]) => foods.map((x) => ({ name: x.name, dish: x.dish ? { id: "d", name: x.dish } : undefined }));
const nameOf = (text: string, foods: ReturnType<typeof f>[]) => dishMealName(named(made(text, foods)));

const usda = (id: string, name: string, n: [number, number, number, number]): FoodItem => ({
  id: `usda:${id}`, source: "usda", sourceId: id, name, servingLabel: "100 g", servingGrams: 100, generic: true, calories: n[0], protein: n[1], carbs: n[2], fat: n[3], kcalPer100g: n[0],
});
/** USDA's entries without an everyday form of their own (values near USDA's). */
const ENTRIES: Record<string, [FoodItem, { label: string; grams: number }[]]> = {
  "deli turkey": [usda("2706215", "Turkey, prepackaged or deli, luncheon meat", [106, 15, 2.2, 3.8]), []],
  "cooked bacon": [usda("2705889", "Pork bacon, NS as to fresh, smoked or cured, cooked", [500, 36, 1.4, 38]), [{ label: "1 medium slice", grams: 8 }]],
  mayonnaise: [usda("2710204", "Mayonnaise, regular", [680, 1, 0.6, 75]), [{ label: "1 tablespoon", grams: 13.8 }]],
};
const rowOf = (x: CheckedFood) => {
  const [food, portions] = ENTRIES[x.name] ?? (() => {
    const own = describedMatch(x, { local: [], remote: everydayForms(x.name).map((c) => c.food) })!;
    return [own, knownPortions(own)!] as const;
  })();
  return withPortions(newLine(x.name, food, { ...x }), [...portions]);
};
const rows = () => made(TEXT, SPLITS["one food"]).map(rowOf);
const lines = () => rows().map((r) => sizedLine(r)!);

describe("B1: a bread named by its kind", () => {
  it.each(Object.entries(SPLITS))("my sandwich has sourdough and no cheese row, when the AI gives %s", (_, split) => {
    const foods = made(TEXT, split);
    expect(foods.map((x) => x.name)).toEqual(["sourdough bread", "deli turkey", "cooked bacon", "avocado", "mayonnaise"]);
  });

  it("sourdough only, smallest to largest, with the sandwich's usual size picked", () => {
    const bread = rows()[0]!;
    expect(isNamedBread("sourdough bread")).toBe(true);
    expect(everydayForms("sourdough bread").map((c) => c.label)).toEqual(["Sourdough"]);
    expect(bread.food.name).toMatch(/sourdough/);
    expect(sliceSizes(bread.units).map((s) => s.label)).toEqual(["Small slices", "Medium slices", "Large slices"]);
    const html = renderToStaticMarkup(createElement(SliceSizes, { line: bread, onChange: () => {} }));
    expect([...html.matchAll(/aria-pressed="(\w+)"[^>]*>(\w+) slices.*? · (\d+) kcal/g)].map((m) => [m[2], m[1], Number(m[3])])).toEqual([["Small", "true", 174], ["Medium", "false", 348], ["Large", "false", 522]]);
    expect(bread).toMatchObject({ amount: "2", typical: true });
  });

  it.each(["ciabatta", "rye", "pumpernickel", "whole wheat", "multigrain", "white"])("%s is that bread in three sizes, medium first", (kind) => {
    const bread = rowOf(made(`turkey ${kind} sandwich`, [f(`turkey ${kind} sandwich`)])[0]!);
    expect(sliceSizes(bread.units)).toHaveLength(3);
    expect([bread.amount, bread.unit]).toEqual(["2", "medium or regular slice"]);
  });

  it("bread nobody named keeps its different kinds", () => {
    expect(isNamedBread("sandwich bread")).toBe(false);
    expect(everydayForms("sandwich bread").length).toBeGreaterThan(3);
    expect(isNamedBread("avocado")).toBe(false);
  });
});

describe("B6: left-out foods", () => {
  it("are read from the words, and only those foods go", () => {
    const out = (text: string, name: string) => isLeftOut(name, leftOut(text)!);
    expect(["cheese", "cheddar cheese"].map((n) => out(TEXT, n))).toEqual([true, true]);
    expect(["tomato", "onion", "ham"].map((n) => out("ham sandwich without cheese, tomato or onion", n))).toEqual([true, true, false]);
    expect(out("no cheese turkey sandwich", "turkey")).toBe(false);
    expect(out("peanut butter toast, no butter", "peanut butter")).toBe(false);
    expect(leftOut("applesauce with no added sugar")).toBeNull();
    expect(leftOut("2 eggs and toast")).toBeNull();
    expect(withoutLeftOut("no cheese turkey sandwich, no mayo")).toBe("turkey sandwich, no mayo");
  });

  it("a packaged sandwich with the left-out food isn't offered", () => {
    const club = (name: string): FoodItem => ({ id: name, source: "usda", sourceId: name, name, servingLabel: "1 sandwich", servingGrams: 218, calories: 541, protein: 30 });
    const withCheese = club("Turkey Avocado Club Sandwich With Turkey, Cheddar Cheese & Bacon On Sourdough Bread");
    const plain = club("Turkey, Bacon & Avocado Sandwich On Sourdough Bread");
    const offered = (text: string) => describedOutcome(refineDescribed(text, SPLITS["one food"])[0]!, { local: [], remote: [withCheese, plain] });
    expect(offered(TEXT)).toMatchObject({ kind: "choices", results: [plain] });
    expect(offered(TEXT.replace(". no cheese", ""))).toMatchObject({ kind: "choices", results: [withCheese, plain] });
  });

  it("the usual spread too", () => {
    for (const text of ["deli turkey sandwich. No mayo", "deli turkey sandwich, no spread"]) {
      expect(made(text, [f("deli turkey sandwich")]).map((x) => x.name), text).toEqual(["sandwich bread", "deli turkey"]);
    }
  });
});

describe("B6: one meal, named from its main parts and the dish", () => {
  it.each(Object.entries(SPLITS))("my sandwich's name, when the AI gives %s", (_, split) => {
    expect(isDishMeal(named(made(TEXT, split)))).toBe(true);
    expect(nameOf(TEXT, split)).toBe("Deli Turkey + Bacon + Avocado Sandwich");
  });

  it("other dishes", () => {
    expect(nameOf("chicken burrito bowl with rice, beans and salsa", [f("chicken burrito bowl"), f("rice"), f("beans"), f("salsa")])).toBe("Chicken + Rice + Beans Burrito Bowl");
    expect(nameOf("bbq chicken sandwich with avocado, lettuce and tomato", [f("bbq chicken sandwich"), f("avocado"), f("lettuce"), f("tomato")])).toBe("BBQ Chicken + Avocado Sandwich");
    expect(nameOf("smoked salmon bagel", [f("smoked salmon bagel")])).toBe("Smoked Salmon + Cream Cheese Bagel");
    expect(nameOf("peanut butter jelly sandwich", [f("peanut butter jelly sandwich")])).toBe("Peanut Butter + Jelly Sandwich");
    expect(nameOf("turkey sandwich with avocado and a coffee", [f("turkey sandwich"), f("avocado"), f("coffee", 1)])).toMatch(/Turkey \+ Avocado Sandwich/);
  });

  it("a single food, or foods that aren't one dish, has no meal card", () => {
    for (const [text, foods] of [["2 eggs", [f("eggs", 2)]], ["2 eggs and toast", [f("eggs", 2), f("toast", 1)]], ["chicken and rice", [f("chicken"), f("rice")]]] as const) {
      expect(isDishMeal(named(made(text, [...foods]))), text).toBe(false);
    }
  });

  it("its total is the sum of its parts, logged under the name with the parts listed", () => {
    const parts = lines();
    const entry = addedMealEntry({ dateKey: "2027-01-01", slot: "dinner", name: nameOf(TEXT, SPLITS["one food"]), lines: parts, made: 1, ate: 1 });
    const sum = (k: "calories" | "protein") => parts.reduce((a, l) => a + l.food[k] * l.servings, 0);
    expect(entry.note).toBe("Deli Turkey + Bacon + Avocado Sandwich");
    expect([entry.calories, entry.protein]).toEqual([Math.round(sum("calories")), Math.round(sum("protein"))]);
    expect(entry.foods).toHaveLength(5);
    const html = renderToStaticMarkup(createElement(MealParts, { foods: entry.foods }));
    expect(html).toMatch(/Turkey.* · .*bacon.* · Avocado.* · Mayonnaise/);
    expect(html).not.toMatch(/cheese/i);
    expect(renderToStaticMarkup(createElement(MealParts, { foods: entry.foods!.slice(0, 1) }))).toBe("");
  });

  it("no extra AI call: the name comes from the one reply", () => {
    const builder = readFileSync(new URL("../../components/MealBuilder.tsx", import.meta.url), "utf8");
    expect(builder.match(/describeMeal\(/g)).toHaveLength(1);
    expect(readFileSync(new URL("../describedDish.ts", import.meta.url), "utf8")).not.toMatch(/fetch|describeClient/);
  });
});

describe("B6: saved", () => {
  const name = "Deli Turkey + Bacon + Avocado Sandwich";
  const store = async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore();
    useAppStore.setState({ savedSnacks: [], userRecipes: [] });
    return useAppStore;
  };
  const dinners = (s: Awaited<ReturnType<typeof store>>) => {
    s.getState().generateMonth(new Date());
    return Object.values(s.getState().dailyPlans).flat();
  };

  it("as Restaurant: never in a generated plan, and first when describing deli turkey", async () => {
    const s = await store();
    s.getState().saveTrackingMeal({ name, slot: "dinner", lines: lines() });
    expect(matchingSavedMeals("deli turkey", s.getState().savedSnacks as never)[0]!.name).toBe(name);
    const meals = dinners(s);
    expect(meals.length).toBeGreaterThan(20);
    expect(meals.filter((m) => m.recipe.name === name)).toEqual([]);
  });

  it("as My recipe: in the recipes for its meal, and can be a generated dinner", async () => {
    const { recipeFromAddedMeal } = await import("@/utils/addedMeal");
    const s = await store();
    const recipe = recipeFromAddedMeal({ name, slot: "dinner", lines: lines(), made: 1, nextNumber: 10_001 });
    expect(recipe).toMatchObject({ name, mealSlots: ["dinner"], calories: Math.round(linesTotal(lines()).calories) });
    expect(recipe.ingredients).toHaveLength(5);
    s.getState().addUserRecipe(recipe);
    s.getState().toggleFavorite(recipe.id);
    // Picks are weighted and random, about 1 in 30 dinners: several months, so it can't be missed by chance.
    const planned = Array.from({ length: 30 }, () => dinners(s)).flat().filter((m) => m.recipe.name === name);
    expect(planned.length).toBeGreaterThan(0);
    expect(new Set(planned.map((m) => m.slot))).toEqual(new Set(["dinner"]));
  });
});
