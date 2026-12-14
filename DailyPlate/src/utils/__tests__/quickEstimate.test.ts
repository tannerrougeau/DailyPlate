import { describe, expect, it } from "vitest";
import {
  ESTIMATE_ITEMS,
  estimate,
  estimateEntry,
  itemNutrition,
  mainsFor,
  oilAllowance,
  oilApplies,
  OIL_NOTE,
  portionLabel,
  PLACES,
} from "@/utils/quickEstimate";
import { sumTrackedMacros } from "@/utils/mealTracking";

const item = (id: string) => ESTIMATE_ITEMS.find((i) => i.id === id)!;
const base = { place: "fast_food" as const, size: "regular" as const, sides: [], sauces: [] };

describe("F6: quick estimate from USDA generic entries", () => {
  it("every item is a USDA entry with a portion and real nutrition (P1)", () => {
    expect(ESTIMATE_ITEMS.length).toBeGreaterThan(40);
    for (const i of ESTIMATE_ITEMS) {
      expect(i.fdcId, i.id).toBeGreaterThan(0);
      expect(i.usda.description, i.id).not.toBe("");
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

  it("restaurant meals add 1 tbsp oil (~120 kcal) and say why; packaged doesn't", () => {
    const oil = oilAllowance().calories;
    expect(oil).toBeGreaterThan(110);
    expect(oil).toBeLessThan(130);
    const bought = estimate({ ...base, main: { id: "cheeseburger", times: 1 } })!;
    const packaged = estimate({ ...base, place: "packaged", main: { id: "cheeseburger", times: 1 } })!;
    expect(bought.oil).toBeCloseTo(oil, 5);
    expect(packaged.oil).toBe(0);
    expect(bought.calories - packaged.calories).toBeCloseTo(oil, 5);
    expect(oilApplies("home")).toBe(true);
    expect(OIL_NOTE).toMatch(/1 tbsp \(120 kcal\)/);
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
