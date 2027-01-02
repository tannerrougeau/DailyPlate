import "@/test/pinnedClock";
/** Item 83: a bread named by its kind (B1), and a described dish as one meal that can be saved (B6). */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MealParts } from "@/components/MealParts";
import { SliceSizes } from "@/components/MealBuilder";
import { addedMealEntry, linesTotal, ownLineEntries } from "@/utils/addedMeal";
import { dishMealName, isLeftOut, isWholeDish, splitMeal, leftOut, withoutLeftOut } from "@/utils/describedDish";
import { describedMatch, describedOutcome, refineDescribed, type CheckedFood } from "@/utils/describeMatch";
import { everydayForms, isNamedBread, knownPortions } from "@/utils/everydayForms";
import { newLine, sizedLine, sliceSizes, withPortions } from "@/utils/mealBuilder";
import { openMeals } from "@/utils/dayOffers";
import { linesOfMeal, logsOutsideMeals } from "@/utils/mealLines";
import { sumTrackedMacros } from "@/utils/mealTracking";
import { asSandwichPart } from "@/utils/sandwich";
import { recentSnacks } from "@/utils/snackItems";
import type { MealTrackingEntry } from "@/types";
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
const named = (foods: CheckedFood[]) =>
  foods.map((x, i) => ({ name: x.name, group: `r${i}`, batch: 0, dish: x.dish ? { id: "d", name: x.dish } : isWholeDish(x.name) ? { id: `r${i}`, name: x.name, whole: true } : undefined }));
/** The meal's name and its foods, and the names of the foods on lines of their own. */
const mealOf = (foods: CheckedFood[]) => {
  const all = named(foods);
  const split = splitMeal(all);
  return split && { name: dishMealName(split.meal.map((i) => all[i]!), split.dish), foods: split.meal.map((i) => foods[i]!.name), others: split.others.map((g) => g.map((i) => foods[i]!.name)) };
};
const nameOf = (text: string, foods: ReturnType<typeof f>[]) => mealOf(made(text, foods))?.name ?? null;

const usda = (id: string, name: string, n: [number, number, number, number]): FoodItem => ({
  id: `usda:${id}`, source: "usda", sourceId: id, name, servingLabel: "100 g", servingGrams: 100, generic: true, calories: n[0], protein: n[1], carbs: n[2], fat: n[3], kcalPer100g: n[0],
});
/** USDA's entries without an everyday form of their own (values near USDA's). */
const ENTRIES: Record<string, [FoodItem, { label: string; grams: number }[]]> = {
  "deli turkey": [usda("2706215", "Turkey, prepackaged or deli, luncheon meat", [106, 15, 2.2, 3.8]), []],
  "cooked bacon": [usda("2705889", "Pork bacon, NS as to fresh, smoked or cured, cooked", [500, 36, 1.4, 38]), [{ label: "1 thick slice (yield after cooking)", grams: 12 }, { label: "1 oz, raw (yield after cooking)", grams: 8 }, { label: "1 medium slice (yield after cooking)", grams: 8 }]],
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

  it("sourdough only, smallest to largest, with the middle size picked", () => {
    const bread = rows()[0]!;
    expect(isNamedBread("sourdough bread")).toBe(true);
    expect(everydayForms("sourdough bread").map((c) => c.label)).toEqual(["Sourdough"]);
    expect(bread.food.name).toMatch(/sourdough/);
    expect(sliceSizes(bread.units).map((s) => s.label)).toEqual(["Small slices", "Medium slices", "Large slices"]);
    const html = renderToStaticMarkup(createElement(SliceSizes, { line: bread, onChange: () => {} }));
    expect([...html.matchAll(/aria-pressed="(\w+)"[^>]*>(\w+) slices.*? · (\d+) kcal/g)].map((m) => [m[2], m[1], Number(m[3])])).toEqual([["Small", "false", 174], ["Medium", "true", 348], ["Large", "false", 522]]);
    expect(bread).toMatchObject({ amount: "2", typical: true });
  });

  it.each(["sourdough", "ciabatta", "rye", "pumpernickel", "whole wheat", "multigrain", "white"])("%s is that bread in three sizes, starting on 2 medium slices", (kind) => {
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
    expect(mealOf(made(TEXT, split))!.others).toEqual([]);
    expect(nameOf(TEXT, split)).toBe("Deli Turkey + Bacon + Avocado Sandwich");
  });

  it("other dishes", () => {
    expect(nameOf("chicken burrito bowl with rice, beans and salsa", [f("chicken burrito bowl"), f("rice"), f("beans"), f("salsa")])).toBe("Chicken + Rice + Beans Burrito Bowl");
    expect(nameOf("bbq chicken sandwich with avocado, lettuce and tomato", [f("bbq chicken sandwich"), f("avocado"), f("lettuce"), f("tomato")])).toBe("BBQ Chicken + Avocado Sandwich");
    expect(nameOf("smoked salmon bagel", [f("smoked salmon bagel")])).toBe("Smoked Salmon + Cream Cheese Bagel");
    expect(nameOf("peanut butter jelly sandwich", [f("peanut butter jelly sandwich")])).toBe("Peanut Butter + Jelly Sandwich");
  });

  it("a single food, or foods that aren't one dish, has no meal card", () => {
    for (const [text, foods] of [["2 eggs", [f("eggs", 2)]], ["2 eggs and toast", [f("eggs", 2), f("toast", 1)]], ["chicken and rice", [f("chicken"), f("rice")]]] as const) {
      expect(mealOf(made(text, [...foods])), text).toBeNull();
    }
  });

  it("its total is the sum of its parts, logged under the name with the parts listed", () => {
    const parts = lines();
    const entry = addedMealEntry({ dateKey: "2027-01-01", slot: "dinner", name: nameOf(TEXT, SPLITS["one food"])!, lines: parts, made: 1, ate: 1 });
    const sum = (k: "calories" | "protein") => parts.reduce((a, l) => a + l.food[k] * l.servings, 0);
    expect(entry.note).toBe("Deli Turkey + Bacon + Avocado Sandwich");
    expect([entry.calories, entry.protein]).toEqual([Math.round(sum("calories")), Math.round(sum("protein"))]);
    expect(entry.foods).toHaveLength(5);
    const html = renderToStaticMarkup(createElement(MealParts, { foods: entry.foods }));
    expect(html).toMatch(/Turkey.* · .*bacon.* · Avocado.* · Mayonnaise/);
    expect(html).not.toMatch(/cheese/i);
    expect(renderToStaticMarkup(createElement(MealParts, { foods: entry.foods!.slice(0, 1) }))).toBe("");
  });

  it("bacon in a sandwich is 3 slices, about 24 g", () => {
    const bacon = rows().find((r) => /bacon/.test(r.food.name))!;
    expect([bacon.amount, bacon.unit]).toEqual(["3", "medium slice"]);
    expect(Math.round(sizedLine(bacon)!.food.servingGrams!)).toBe(24);
  });

  it("other foods described with it are on lines of their own", () => {
    const of = (text: string, ...foods: ReturnType<typeof f>[]) => mealOf(made(text, foods))!;
    expect(of("turkey sandwich and a coffee", f("turkey sandwich"), f("coffee", 1))).toMatchObject({ name: "Deli Turkey Sandwich", others: [["coffee"]] });
    expect(of("turkey sandwich with avocado, chips and a coffee", f("turkey sandwich"), f("avocado"), f("chips"), f("coffee", 1))).toMatchObject({ name: "Turkey + Avocado Sandwich".replace("Turkey", "Deli Turkey"), others: [["chips"], ["coffee"]] });
    expect(of("chicken burrito bowl with rice and a coke", f("chicken burrito bowl"), f("rice"), f("coke", 1))).toMatchObject({ name: "Chicken + Rice Burrito Bowl", others: [["coke"]] });
    // Mustard goes on the sandwich; the toast keeps its butter.
    const sandwich = named(made(TEXT, SPLITS["one food"]));
    const own = (name: string, i: number) => ({ name, group: `x${i}`, batch: 0 });
    expect(splitMeal([...sandwich, own("coffee", 1), own("mustard", 2)])).toMatchObject({ meal: [0, 1, 2, 3, 4, 6], others: [[5]] });
    expect(splitMeal([...sandwich, own("toast", 1), own("butter", 2)])!.others).toEqual([[5, 6]]);
  });

  it("a sandwich found as one food isn't saved with the coffee either", () => {
    const whole = { id: "a", name: "turkey sandwich", whole: true };
    const foods = [{ name: "turkey sandwich", group: "a", batch: 0, dish: whole }, { name: "coffee", group: "b", batch: 0 }];
    expect(splitMeal(foods)).toMatchObject({ meal: [0], others: [[1]] });
    expect(dishMealName([foods[0]!], whole)).toBe("Turkey Sandwich");
    expect(splitMeal(foods.slice(0, 1))).toBeNull();
    expect(["turkey sandwich", "beef burrito", "smoked salmon bagel"].map(isWholeDish)).toEqual([true, true, true]);
    expect(["bagel", "toast", "blueberry bagel", "coffee", "sandwich bread"].map(isWholeDish)).toEqual([false, false, false, false, false]);
  });

  it("no extra AI call: the name comes from the one reply", () => {
    const builder = readFileSync(new URL("../../components/MealBuilder.tsx", import.meta.url), "utf8");
    expect(builder.match(/describeMeal\(/g)).toHaveLength(1);
    expect(readFileSync(new URL("../describedDish.ts", import.meta.url), "utf8")).not.toMatch(/fetch|describeClient/);
  });
});

describe("B1: a form picked from the choices", () => {
  it("sandwich, then sourdough: 2 medium slices, the same as when it's named", () => {
    const bread = made("turkey sandwich", [f("turkey sandwich")]).find((x) => x.name === "sandwich bread")!;
    for (const c of everydayForms("sandwich bread")) {
      const line = withPortions(newLine("k", c.food, { ...bread }), knownPortions(c.food)!);
      expect([line.amount, line.unit], c.label).toEqual(["2", "medium or regular slice"]);
    }
  });
});

describe("B6: foods added later, and moving a line", () => {
  const sandwich = () => named(made("turkey sandwich and a coffee", [f("turkey sandwich"), f("coffee", 1)]));
  const later = (name: string, batch = 1, move?: "in" | "out") => ({ name, group: `later-${name}`, batch, move });
  const names = (foods: Parameters<typeof splitMeal>[0]) => {
    const s = splitMeal(foods)!;
    return { meal: s.meal.map((i) => foods[i]!.name), others: s.others.map((g) => g.map((i) => foods[i]!.name)), name: dishMealName(s.meal.map((i) => foods[i]!), s.dish) };
  };

  it("a usual part of a sandwich joins it, another food gets its own line", () => {
    for (const part of ["tomato", "Tomatoes, raw", "bacon", "ham", "cheddar cheese", "Cheese, cheddar", "avocado", "lettuce", "red onion", "mustard", "mayonnaise", "hummus", "bbq sauce"]) {
      expect(names([...sandwich(), later(part)]).meal, part).toContain(part);
    }
    for (const other of ["chips", "apple", "Soup, tomato", "tomato soup", "Macaroni and cheese", "cookie", "2% milk", "fries", "coke"]) {
      expect(names([...sandwich(), later(other)]).others, other).toEqual([["coffee"], [other]]);
    }
    // Named after what's in it now; the tomato isn't a main part.
    expect(names([...sandwich(), later("tomato"), later("bacon")]).name).toBe("Deli Turkey + Bacon Sandwich");
    // Described with the sandwich but not in it: still its own line.
    expect(names([...sandwich(), later("apple", 0)]).others).toEqual([["coffee"], ["apple"]]);
  });

  it("a bowl takes what bowls are made of", () => {
    const bowl = named(made("bowl with chicken and rice", [f("chicken"), f("rice")]));
    expect(names([...bowl, later("black beans"), later("coke")])).toMatchObject({ meal: ["chicken", "rice", "black beans"], others: [["coke"]] });
  });

  it("a tomato added to a sandwich is 2 slices, and nothing else comes with it", () => {
    expect(asSandwichPart(f("tomato"), false).map((x) => [x.name, x.amount, x.unit])).toEqual([["tomato", 2, "slice"]]);
    expect(asSandwichPart(f("bacon", 2, "slices"), false).map((x) => [x.name, x.amount])).toEqual([["cooked bacon", 2]]);
  });

  it("moving a line in and out changes the dish's total", () => {
    const kcal: Record<string, number> = { "sandwich bread": 150, "deli turkey": 60, mayonnaise: 94, coffee: 5, chips: 160 };
    const total = (foods: Parameters<typeof splitMeal>[0]) => names(foods).meal.reduce((a, n) => a + kcal[n]!, 0);
    const base = sandwich();
    expect(total([...base, later("chips")])).toBe(304);
    expect(total([...base, later("chips", 1, "in")])).toBe(464);
    expect(total([...base, later("chips", 1, "out")])).toBe(304);
    const noMayo = base.map((x) => (x.name === "mayonnaise" ? { ...x, move: "out" as const } : x));
    expect(total(noMayo)).toBe(210);
    expect(names(noMayo).others).toEqual([["mayonnaise"], ["coffee"]]);
  });
});

describe("B6: separate lines stay in the meal", () => {
  const day = async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore: s } = await loadStore();
    s.setState({ todayDateKey: "2027-01-01", autoPlannedDateKey: null });
    s.getState().planTodayIfEmpty();
    const meals = s.getState().dailyPlans["2027-01-01"]!;
    const custom = (note: string, calories: number, slot: "dinner" | "snack" | undefined, loggedAt: string) =>
      ({ status: "custom", note, calories, protein: 1, carbs: 1, fat: 1, slot, loggedAt, portionMultiplier: 1, source: "manual" }) as MealTrackingEntry;
    const old = [custom("Old coffee", 5, undefined, "2027-01-01T10:00:00.000Z"), custom("My bar", 200, "snack", "2027-01-01T11:00:00.000Z")];
    old.forEach((e) => s.getState().addSnackLog("2027-01-01", e));
    const dinner = custom("Deli Turkey Sandwich", 304, "dinner", "2027-01-01T18:00:00.000Z");
    const coffee = custom("Coffee", 5, "dinner", "2027-01-01T18:00:00.001Z");
    return { s, meals, old, dinner, coffee, logs: () => s.getState().snackLogs["2027-01-01"] ?? [] };
  };

  it("the coffee is under dinner, old logs stay under Snacks, and the planned snack is still planned", async () => {
    const { s, meals, old, dinner, coffee, logs } = await day();
    s.getState().ateSomethingElse("2027-01-01", "dinner", dinner);
    s.getState().logMealLines("2027-01-01", "dinner", [coffee]);
    expect(linesOfMeal(logs(), "dinner")).toEqual([coffee]);
    expect(logsOutsideMeals(logs(), meals)).toEqual(old);
    const tracking = s.getState().mealTracking["2027-01-01"]!;
    expect(Object.keys(tracking)).toEqual(["dinner"]);
    // D7: the snack is still to come, so its calories are still in the plan.
    expect(meals.some((m) => m.slot === "snack")).toBe(true);
    expect(openMeals(meals, tracking, [], "2027-01-01").map((m) => m.slot)).toContain("snack");
    expect(sumTrackedMacros(s.getState().dailyPlans["2027-01-01"]!, tracking, logs()).eaten.calories).toBe(304 + 5 + 205);
    expect(recentSnacks({ d: logs() }).map((r) => r.name)).not.toContain("Coffee");
    // A meal that isn't on the day any more doesn't hide its line.
    expect(logsOutsideMeals(logs(), [])).toContain(coffee);
  });

  it("undo removes the meal and its lines; describing again replaces them, with its own undo", async () => {
    const { s, old, dinner, coffee, logs } = await day();
    const get = () => s.getState();
    const before = get().ateSomethingElse("2027-01-01", "dinner", dinner)!;
    const undo = get().logMealLines("2027-01-01", "dinner", [coffee]);
    const tea = { ...coffee, note: "Tea", loggedAt: "2027-01-01T19:00:00.000Z" };
    const undoAgain = get().logMealLines("2027-01-01", "dinner", [tea]);
    expect(linesOfMeal(logs(), "dinner")).toEqual([tea]);
    undoAgain();
    expect(linesOfMeal(logs(), "dinner")).toEqual([coffee]);
    get().restoreDay("2027-01-01", before.meals, before.tracking);
    undo();
    expect(get().mealTracking["2027-01-01"]?.dinner).toBeUndefined();
    expect(logs()).toEqual(old);
    // Un-logging the meal on its card does the same.
    get().setMealTracking("2027-01-01", "dinner", dinner);
    get().logMealLines("2027-01-01", "dinner", [coffee]);
    get().setMealTracking("2027-01-01", "dinner", null);
    expect(logs()).toEqual(old);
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

  it("turkey sandwich and a coffee: a recipe without the coffee, and the coffee logged on its own line", async () => {
    const { recipeFromAddedMeal } = await import("@/utils/addedMeal");
    const s = await store();
    const foods = made("turkey sandwich and a coffee", [f("turkey sandwich"), f("coffee", 1)]);
    const meal = mealOf(foods)!;
    const coffee = sizedLine(withPortions(newLine("c", usda("2710375", "Coffee, brewed", [1, 0.1, 0, 0]), { amount: 1, unit: null, name: "coffee" }), [{ label: "1 cup", grams: 240 }]))!;
    const mealLines = foods.filter((x) => meal.foods.includes(x.name)).map((x) => sizedLine(rowOf(x))!);
    const recipe = recipeFromAddedMeal({ name: meal.name, slot: "lunch", lines: mealLines, made: 1, nextNumber: 10_001 });
    expect(recipe.name).toBe("Deli Turkey Sandwich");
    expect(JSON.stringify(recipe)).not.toMatch(/coffee/i);
    const entry = addedMealEntry({ dateKey: "2027-01-01", slot: "lunch", name: meal.name, lines: mealLines, made: 1, ate: 1 });
    const also = ownLineEntries("2027-01-01", undefined, [{ name: "Coffee", lines: [coffee] }, { name: "Chips", lines: [coffee] }], entry.loggedAt!);
    for (const e of also) s.getState().addSnackLog("2027-01-01", e);
    const logged = s.getState().snackLogs["2027-01-01"]!;
    expect(logged.map((e) => e.note)).toEqual(["Coffee", "Chips"]);
    // Each can be removed by itself, and by Undo.
    expect(new Set([entry, ...also].map((e) => e.loggedAt)).size).toBe(3);
    s.getState().removeSnackLog("2027-01-01", also[0]!.loggedAt!);
    expect(s.getState().snackLogs["2027-01-01"]!.map((e) => e.note)).toEqual(["Chips"]);
  });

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
