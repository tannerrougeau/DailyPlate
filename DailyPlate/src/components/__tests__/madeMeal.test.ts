import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MealBuilder, splitRows, type Row } from "@/components/MealBuilder";
import { RecipeImage } from "@/components/RecipeImage";
import { TodayMealRow } from "@/components/TodayMealRow";
import type { LoggedFood, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import { linesTotal, recipeFromAddedMeal } from "@/utils/addedMeal";
import { reopenMeal } from "@/utils/eatenMeal";
import { recipeFromEaten } from "@/utils/mealActions";
import { scannedLine, sizedLine } from "@/utils/mealBuilder";
import { recipeImageUrl } from "@/utils/recipeImage";
import { findSavedCopy } from "@/utils/savedCopy";

const food = (name: string, calories: number): LoggedFood => ({ name, amount: 2, unit: "oz", grams: 56.7, source: "usda", sourceId: String(1000 + calories), calories, protein: 5, carbs: 5, fat: 2, micros: { sodium: 10 } });
const log = (note: string, foods: LoggedFood[], loggedAt = "2027-01-01T18:00:00.000Z"): MealTrackingEntry => ({
  status: "custom", note, loggedAt, date: "2027-01-01", slot: "dinner", source: "manual", portionMultiplier: 1, calories: foods.reduce((a, f) => a + f.calories!, 0), protein: 10, carbs: 10, fat: 4, foods,
});
const coffee = log("Coffee", [food("Coffee, brewed", 5)], "2027-01-01T18:00:00.001Z");
const MEALS = {
  "Turkey Sandwich": log("Turkey Sandwich", [food("Bread, white", 150), food("Turkey, deli", 60)]),
  "Chicken + Rice Bowl": log("Chicken + Rice Bowl", [food("Chicken, grilled", 190), food("Rice, white, cooked", 200)]),
};
const builder = (entry: MealTrackingEntry, also: MealTrackingEntry[] = []) =>
  renderToStaticMarkup(createElement(MealBuilder, { dateKey: "2027-01-01", slot: "dinner", onLog: () => {}, reopened: reopenMeal(entry, entry.note!, also) }));
const count = (html: string, text: string) => html.split(`>${text}</button>`).length - 1;

describe("B6: Remove and Add to meal", () => {
  it.each(Object.entries(MEALS))("%s: Remove on each part, Add to meal on the separate line", (_, entry) => {
    const html = builder(entry, [coffee]);
    expect(count(html, "Remove")).toBe(2);
    expect(count(html, "Add to meal")).toBe(1);
    expect(html).not.toMatch(/Take out of|Add to the/);
  });

  it("the last food left can't be removed, in a dish or another eaten meal", () => {
    const one = builder(log("Turkey Sandwich", [food("Turkey sandwich", 300)]), [coffee]);
    expect(count(one, "Remove")).toBe(0);
    expect(one).not.toContain('aria-label="Remove Turkey sandwich"');
    expect(builder(log("Scrambled eggs", [food("Eggs, scrambled", 150)]))).not.toContain('aria-label="Remove Eggs');
  });

  it("Remove takes a food out of the meal and its total, and Undo puts both back; the dish stays to its last part", () => {
    const all = reopenMeal(MEALS["Turkey Sandwich"], "Turkey Sandwich", [coffee]).foods.map(({ line, ...kept }, i): Row => ({ kind: "food", key: `row0.kept${i}`, line: scannedLine(`row0.kept${i}`, line), kept }));
    const kcal = (rows: Row[]) => {
      const split = splitRows(all, rows, [])!;
      return [linesTotal(split.meal.map((i) => sizedLine((rows[i] as { line: Parameters<typeof sizedLine>[0] }).line)!)).calories, split.others.length];
    };
    expect(kcal(all)).toEqual([210, 1]);
    expect(kcal(all.filter((_, i) => i !== 1))).toEqual([150, 1]);
    expect(kcal([...all])).toEqual([210, 1]);
  });
});

const row = (entry: MealTrackingEntry) => {
  const meal = { slot: "dinner", recipe: recipeFromEaten(entry, "dinner"), scale: 1 } as PlannedMeal;
  return renderToStaticMarkup(createElement(TodayMealRow, { meal, dateKey: "2027-01-01", expanded: false, upNext: false, trackingEntry: entry, onToggleExpand: () => {}, onLog: () => {}, onEdit: () => {} }));
};

describe("B6: Save on the card", () => {
  it("shows Save until the meal is saved, for tracking or as a recipe", async () => {
    expect(count(row(MEALS["Turkey Sandwich"]), "Save")).toBe(1);
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore: s } = await loadStore();
    const lines = reopenMeal(MEALS["Turkey Sandwich"], "Turkey Sandwich").foods.map((f) => f.line);
    const isSaved = () => findSavedCopy("turkey sandwich ", MEALS["Turkey Sandwich"], s.getState().savedSnacks, s.getState().userRecipes)?.same ?? false;
    expect(isSaved()).toBe(false);
    s.getState().saveTrackingMeal({ name: "Turkey Sandwich", slot: "dinner", lines });
    expect(isSaved()).toBe(true);
    s.setState({ savedSnacks: [] });
    s.getState().addUserRecipe(recipeFromAddedMeal({ name: "Turkey Sandwich", slot: "dinner", lines, made: 1, nextNumber: 10_001 }));
    expect(isSaved()).toBe(true);
    expect(findSavedCopy("Ham Sandwich", MEALS["Turkey Sandwich"], [], s.getState().userRecipes)).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("B7: pictures only when sure", () => {
  const made = (name: string, more: Partial<Recipe> = {}) => ({ ...recipeFromEaten(MEALS["Turkey Sandwich"], "dinner"), id: "user-1", tags: ["personal"], isUserRecipe: true, name, ...more });

  it("the same kind of dish with the same main part", () => {
    expect(recipeImageUrl(made("Deli Turkey Wrap"))).toBe("/recipes/turkey-veggie-hummus-wrap.png");
    expect(recipeImageUrl(made("Chicken + Rice + Black Beans Burrito Bowl"))).toBe("/recipes/chicken-burrito-bowl.png");
    expect(recipeImageUrl(made("Chicken Caesar Salad"))).toBe("/recipes/chicken-caesar-salad.png");
  });

  it("none for anything else, and nothing in its place", () => {
    for (const name of ["Deli Turkey Sandwich", "Turkey Ham Wrap", "Turkey + Bacon Wrap", "Chicken Wrap", "Chicken + Rice Bowl", "Beef Burrito Bowl", "Ham Sandwich", "Coffee", "Oatmeal"]) {
      expect(recipeImageUrl(made(name)), name).toBeNull();
    }
    expect(renderToStaticMarkup(createElement(RecipeImage, { recipe: made("Deli Turkey Sandwich") }))).toBe("");
    expect(row(MEALS["Turkey Sandwich"])).not.toContain("<img");
  });

  it("a picture saved with an old meal shows only if it passes", () => {
    expect(recipeImageUrl(made("Deli Turkey Sandwich", { imageUrl: "/recipes/frittata.png" }))).toBeNull();
  });

  it("the app's own recipes keep theirs", async () => {
    const { allRecipes } = await import("@/recipes/recipePool");
    const { isBeverageRecipe } = await import("@/utils/beverages");
    for (const r of allRecipes([])) if (!isBeverageRecipe(r)) expect(recipeImageUrl(r), r.name).toBe(r.imageUrl);
  });
});
