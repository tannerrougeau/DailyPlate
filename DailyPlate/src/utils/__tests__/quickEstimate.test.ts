import { describe, expect, it } from "vitest";
import {
  ESTIMATE_ITEMS,
  estimate,
  estimateEntry,
  itemNutrition,
  mainsFor,
  isRestaurantEntry,
  oilAllowance,
  oilApplies,
  OIL_NOTE,
  portionLabel,
  PLACES,
  SAUCES,
} from "@/utils/quickEstimate";
import { sumTrackedMacros } from "@/utils/mealTracking";

const item = (id: string) => ESTIMATE_ITEMS.find((i) => i.id === id)!;
const base = { place: "fast_food" as const, size: "regular" as const, sides: [], sauces: [] };

describe("F6: quick estimate from USDA generic entries", () => {
  it("every item is a USDA entry with a portion and real nutrition (P1)", () => {
    expect(ESTIMATE_ITEMS.length).toBeGreaterThan(40);
    for (const i of ESTIMATE_ITEMS) {
      const entries = i.parts ?? [{ fdcId: i.fdcId!, usda: i.usda! }];
      for (const e of entries) {
        expect(e.fdcId, i.id).toBeGreaterThan(0);
        expect(e.usda.description, i.id).not.toBe("");
      }
      expect(i.portion.grams, i.id).toBeGreaterThan(0);
      expect(i.per100g.calories, i.id).toBeGreaterThan(0);
    }
    expect(new Set(ESTIMATE_ITEMS.map((i) => i.id)).size).toBe(ESTIMATE_ITEMS.length);
  });

  it("every restaurant place has mains; home-cooked and packaged can pick any main", () => {
    for (const p of PLACES.filter((x) => x.id !== "packaged")) expect(mainsFor(p.id).length, p.id).toBeGreaterThan(2);
    expect(mainsFor("home").length).toBe(ESTIMATE_ITEMS.filter((i) => i.kind === "main").length);
    expect(portionLabel({ ...item("burrito-bean") })).not.toMatch(/each/);
  });

  it("a bought main from a generic, home-style entry adds 1 tbsp oil (~120 kcal) and says why; packaged doesn't", () => {
    const oil = oilAllowance().calories;
    expect(oil).toBeGreaterThan(110);
    expect(oil).toBeLessThan(130);
    const bought = estimate({ ...base, place: "mexican", main: { id: "burrito-bowl", times: 1 } })!;
    const packaged = estimate({ ...base, place: "packaged", main: { id: "burrito-bowl", times: 1 } })!;
    expect(bought.oil).toBeCloseTo(oil, 5);
    expect(bought.fatIncluded).toBe(false);
    expect(packaged.oil).toBe(0);
    expect(bought.calories - packaged.calories).toBeCloseTo(oil, 5);
    expect(OIL_NOTE).toMatch(/1 tbsp \(120 kcal\)/);
  });

  it("entries USDA lists as restaurant or fast-food food skip the oil: their cooking fat is counted", () => {
    for (const id of ["cheeseburger", "steak", "general-tso", "orange-chicken", "pizza-cheese", "fettuccine-alfredo", "chicken-alfredo"]) {
      const e = estimate({ ...base, place: "sit_down", main: { id, times: 1 } })!;
      expect(e.oil, id).toBe(0);
      expect(e.fatIncluded, id).toBe(true);
    }
    expect(isRestaurantEntry("CRACKER BARREL, grilled sirloin steak")).toBe(true);
    expect(isRestaurantEntry("Pasta with cream sauce, restaurant")).toBe(true);
    expect(isRestaurantEntry("Burrito bowl, chicken")).toBe(false);
    // Sides, sauces and the home place never trigger it; there are no drinks in the estimate.
    expect(oilApplies("fast_food", item("rice"))).toBe(false);
    expect(oilApplies("fast_food", item("ranch"))).toBe(false);
    expect(oilApplies("home", item("burrito-bowl"))).toBe(false);
    const withGenericSide = estimate({ ...base, main: { id: "cheeseburger", times: 1 }, sides: [{ id: "side-salad", times: 1 }] })!;
    expect(withGenericSide.oil).toBe(0);
  });

  it("combos: chicken burrito, Caesar salad, Caesar wrap and chicken Alfredo are built from USDA entries; parts aren't offered alone", () => {
    const burrito = item("chicken-burrito");
    expect(burrito.label).toBe("Chicken burrito");
    expect(burrito.parts!.map((p) => p.id)).toEqual(["burrito-bowl", "flour-tortilla-xl"]);
    expect(item("chicken-caesar-wrap").parts!.map((p) => p.id)).toEqual(["caesar-salad-cup", "flour-tortilla-large", "caesar-dressing"]);
    expect(item("chicken-caesar-salad").parts!.map((p) => p.id)).toEqual(["caesar-salad-plate", "caesar-dressing"]);
    expect(item("chicken-alfredo").parts!.map((p) => p.id)).toEqual(["fettuccine-alfredo", "grilled-chicken"]);
    for (const id of ["chicken-burrito", "chicken-caesar-salad", "chicken-caesar-wrap", "chicken-alfredo"]) {
      const combo = item(id);
      const sum = combo.parts!.reduce((a, p) => a + itemNutrition(item(p.id), p.times).calories, 0);
      expect(itemNutrition(combo, 1).calories, id).toBeCloseTo(sum, 0);
      expect(combo.parts!.every((p) => p.fdcId > 0), id).toBe(true);
    }
    const offered = PLACES.flatMap((p) => mainsFor(p.id)).concat(mainsFor("home"));
    expect(offered.some((m) => m.kind === "part")).toBe(false);
    expect(mainsFor("mexican").map((m) => m.id)).toContain("chicken-burrito");
  });

  it("salads, wraps and sushi get no added oil: their dressing or sauce instead", () => {
    for (const id of ["california-roll", "salmon-roll", "chicken-caesar-salad", "chicken-caesar-wrap", "cobb-salad"]) {
      expect(estimate({ ...base, place: "asian", main: { id, times: 1 } })!.oil, id).toBe(0);
    }
    expect(estimate({ ...base, place: "asian", main: { id: "pad-thai", times: 1 } })!.oil).toBeGreaterThan(0);
    const sauces = SAUCES().map((s) => s.id);
    for (const id of ["ranch", "caesar-dressing", "italian-dressing", "blue-cheese-dressing", "thousand-island", "honey-mustard", "vinaigrette"]) {
      expect(sauces, id).toContain(id);
    }
    // The Caesar items include 2 tbsp of Caesar dressing.
    const dressing = item("caesar-dressing");
    expect(item("chicken-caesar-salad").parts!.find((p) => p.id === "caesar-dressing")!.times).toBe(2);
    expect(dressing.portion.label).toMatch(/1 tbsp/);
  });

  it("the Cobb salad is an entrée salad (3 cups); vinaigrette is USDA's home-recipe vinegar and oil", () => {
    expect(item("cobb-salad").portion.label).toBe("3 cups");
    expect(item("cobb-salad").portion.grams).toBeCloseTo(315, 0);
    expect(item("vinaigrette")).toMatchObject({ label: "Vinaigrette (oil and vinegar)", fdcId: 171417 });
  });

    it("restaurant pasta plates are about 2 cups at regular size", () => {
    expect(item("fettuccine-alfredo").portion.label).toBe("2 cups");
    const oneCup = item("fettuccine-alfredo").portion.grams / 2;
    expect(oneCup).toBeGreaterThan(200);
    expect(item("chicken-alfredo").parts!.find((p) => p.id === "fettuccine-alfredo")!.portion.grams).toBeCloseTo(oneCup * 2, 5);
  });

  it("amount and size multiply the main; sides and sauces add up", () => {
    const burger = itemNutrition(item("cheeseburger"), 1).calories;
    const two = estimate({ ...base, place: "packaged", main: { id: "cheeseburger", times: 2 } })!;
    const large = estimate({ ...base, place: "packaged", size: "large", main: { id: "cheeseburger", times: 1 } })!;
    expect(two.calories).toBeCloseTo(burger * 2, 5);
    expect(large.calories).toBeCloseTo(burger * 1.5, 5);
    const meal = estimate({
      ...base,
      place: "packaged",
      main: { id: "cheeseburger", times: 1 },
      sides: [{ id: "fries", times: 1 }],
      sauces: [{ id: "ketchup", times: 2 }],
    })!;
    const expected = burger + itemNutrition(item("fries"), 1).calories + itemNutrition(item("ketchup"), 2).calories;
    expect(meal.calories).toBeCloseTo(expected, 5);
    expect(meal.name).toBe("Cheeseburger + french fries (medium) + 2 × ketchup");
  });

  it("logs as an estimate on the slot, counted in the day's totals", () => {
    const e = estimate({ ...base, main: { id: "burrito-beef", times: 1 }, size: "large" })!;
    const entry = estimateEntry("2026-12-14", "lunch", e);
    expect(entry).toMatchObject({ status: "custom", source: "estimate", slot: "lunch", calories: Math.round(e.calories) });
    expect(entry.note).toBe("Beef burrito (large)");
    const day = sumTrackedMacros([], { lunch: entry });
    expect(day.loggedCount).toBe(1);
  });

  it("no main picked → no estimate", () => {
    expect(estimate({ ...base, main: null })).toBeNull();
  });
});
