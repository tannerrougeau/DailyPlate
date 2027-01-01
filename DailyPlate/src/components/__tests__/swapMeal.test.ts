import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { BoxMatches } from "@/components/MealBuilder";
import { BoughtMealCard } from "@/components/BoughtMealCard";
import { MealCard } from "@/components/MealCard";
import { RecipeDetailsBody } from "@/components/RecipeDetailsBody";
import { SwapMealSheet } from "@/components/SwapMealSheet";
import { TodayLogMenu, TodayMealRow } from "@/components/TodayMealRow";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { useAppStore } from "@/store/useAppStore";
import type { MealTrackingEntry, Recipe } from "@/types";
import { boxMatches, boxQuery } from "@/utils/boxSearch";
import { refineDescribed } from "@/utils/describeMatch";
import type { FoodItem } from "@/utils/foodTypes";
import { recipeFromEaten } from "@/utils/mealActions";
import { openMeals, skipOfferText } from "@/utils/dayOffers";
import { foodLogForServings, sumTrackedMacros } from "@/utils/mealTracking";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { searchSwapRecipes, suggestedSwaps, SWAP_SUGGESTIONS } from "@/utils/swapRecipes";

const TODAY = "2026-12-24";
const breakfastRecipe = recipeLibrary.find((r) => r.mealSlots.includes("breakfast"))!;
const planned = createPlannedMeal("breakfast", breakfastRecipe, { scale: 1 });
const bar: MealTrackingEntry = {
  status: "custom",
  note: "Blueberry Oat Soft-Baked Sandwich Breakfast Bars",
  loggedAt: "2026-12-24T13:00:00.000Z",
  date: TODAY,
  slot: "breakfast",
  source: "manual",
  portionMultiplier: 1,
  calories: 190,
  protein: 10,
  carbs: 23,
  fat: 8,
  fiber: 0,
};
const eaten = { ...planned, recipe: recipeFromEaten(bar, "breakfast") };

const row = (meal = planned, trackingEntry?: MealTrackingEntry) =>
  renderToStaticMarkup(
    createElement(TodayMealRow, { meal, dateKey: TODAY, expanded: true, upNext: false, trackingEntry, onToggleExpand: () => {}, onLog: () => {}, onAteSomethingElse: () => {} }),
  );
const planCard = (meal = planned, trackingEntry?: MealTrackingEntry, dateKey = TODAY) =>
  renderToStaticMarkup(createElement(MealCard, { meal, dateKey, trackingEntry }));
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]).filter(Boolean);
const sheet = (over: Partial<Parameters<typeof SwapMealSheet>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(SwapMealSheet, { meal: planned, dateKey: TODAY, excludeRecipeIds: new Set<string>(), onLog: () => {}, onPick: () => {}, onClose: () => {}, ...over }),
  );

// The server render reads the store's initial state.
beforeEach(() => {
  useAppStore.getInitialState().todayDateKey = TODAY;
});

describe("Item 70: Swap does it all", () => {
  it("the card's row is Ate it, Skip, Swap and thumbs-down", () => {
    const html = row();
    expect(buttons(html).slice(0, 3)).toEqual(["Ate it", "Skip", "Swap"]);
    expect(html).toContain('aria-label="Dislike this recipe"');
    for (const f of ["TodayMealRow.tsx", "MealCard.tsx", "MealActionsMenu.tsx"]) {
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).not.toContain("I ate something else");
    }
  });

  it("another day can't be logged, so only recipes are offered; a logged or locked meal can only be described", () => {
    const future = sheet({ onLog: undefined });
    expect(future).toContain("Pick a recipe");
    expect(future).not.toContain("<textarea");
    const logged = sheet({ onPick: undefined, logged: true });
    expect(logged).toContain("Change what you ate for breakfast");
    expect(logged).not.toContain("Pick a recipe");
  });

  it("suggests the closest fits, without recipes on the day already or that clash", () => {
    const first = suggestedSwaps(recipeLibrary, planned, new Set(), () => false);
    expect(first).toHaveLength(SWAP_SUGGESTIONS);
    expect(first.every((s) => s.recipe.mealSlots.includes("breakfast") && s.recipe.id !== breakfastRecipe.id)).toBe(true);
    const [onDay, disliked] = first.map((s) => s.recipe.id);
    const next = suggestedSwaps(recipeLibrary, planned, new Set([onDay!]), (r) => r.id === disliked).map((s) => s.recipe.id);
    expect(next).toHaveLength(SWAP_SUGGESTIONS);
    expect(next).not.toContain(onDay);
    expect(next).not.toContain(disliked);
  });

  it("search covers the whole library and the user's own recipes, this meal's first", () => {
    const mine: Recipe = { ...breakfastRecipe, id: "user-1", name: "Zebra chicken supper", mealSlots: ["dinner"], isUserRecipe: true };
    const library = [mine, ...recipeLibrary];
    expect(searchSwapRecipes(library, planned, "zebra").map((r) => r.id)).toEqual(["user-1"]);
    const found = searchSwapRecipes(library, planned, "chicken").map((r) => r.mealSlots.includes("breakfast"));
    expect(found).toContain(false);
    expect(found).toEqual([...found].sort((a, b) => Number(b) - Number(a)));
  });
});

describe("Item 77: cleaner meal cards", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("under the buttons: calories, protein, carbs, fat and fiber, of what was eaten once it's logged", () => {
    expect(text(row())).toMatch(/Swap .*Calories \d+ Protein \d+g Carbs \d+g Fat \d+g Fiber \d+g/);
    expect(text(row(eaten, bar))).toContain("Calories 190 Protein 10g Carbs 23g Fat 8g Fiber 0g");
  });

  it("Recipe/Prep details has ingredients, serving and steps, without macros or micronutrients", () => {
    const details = (meal?: typeof planned) =>
      text(renderToStaticMarkup(createElement(RecipeDetailsBody, { recipe: planned.recipe, variationId: planned.selectedVariationId, meal, dateKey: meal && TODAY })));
    const card = details(planned);
    expect(card).toContain("Ingredients");
    expect(card).toContain("Your serving");
    expect(card).toContain(planned.recipe.ingredients[0]!.name.split(" ")[0]);
    expect(card).not.toMatch(/Macronutrients|Micronutrients/);
    // A recipe's page in Recipes has no row of its own, so it keeps its macros.
    expect(details()).toContain("Macronutrients");
    expect(details()).not.toContain("Micronutrients");
  });
});

describe("Item 76: one box in Swap (L10)", () => {
  const food = (name: string, over: Partial<FoodItem> = {}): FoodItem => ({ id: `usda:${name}`, source: "usda", sourceId: name, name, servingLabel: "100 g", servingGrams: 100, calories: 264, protein: 10, generic: true, ...over });
  const found = (...names: string[]) => ({ local: [], remote: names.map((n) => food(n)), offline: false });
  const shown = (query: string, outcome: ReturnType<typeof found>) =>
    renderToStaticMarkup(createElement(BoxMatches, { query, outcome, onPick: () => {}, onBuild: () => {} }));

  it.each([
    ["bagel", "bagel"],
    ["a bagel", "bagel"],
    ["Greek yogurt ", "Greek yogurt"],
    ["2% milk", "2% milk"],
    ["smoked salmon bagel", "smoked salmon bagel"],
    ["mac and cheese", "mac and cheese"],
    ["42 g protein shake", "42 g protein shake"],
  ])("a single food is searched as it's typed: %s", (typed, query) => expect(boxQuery(typed)).toBe(query));

  it.each(["", "ba", "2 eggs", "2 eggs and toast", "eggs, toast", "two waffles", "½ avocado", "a glass of milk", "4 oz salmon", "chicken and rice with some roasted vegetables on top"])(
    "not searched, left for Add these foods: %s",
    (typed) => expect(boxQuery(typed)).toBeNull(),
  );

  it("its matches show under the box to tap, with Build it on top for a sandwich-style name", () => {
    const html = shown("bagel", found("Bagel", "Bagel, wheat"));
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).not.toContain("Build it");
    const built = shown("smoked salmon bagel", found("Bagel"));
    expect(built.indexOf("Build it: Bagel + Smoked salmon + Cream cheese")).toBeGreaterThan(-1);
    expect(built.indexOf("Build it")).toBeLessThan(built.indexOf("USDA FoodData Central"));
  });

  it("unfinished words say nothing; joined words show only entries with all of them", () => {
    expect(shown("bage", found())).not.toMatch(/No matches|<button/);
    expect(boxMatches("mac and cheese", found("Cheese", "Macaroni", "Mac and cheese")).remote.map((f) => f.name)).toEqual(["Mac and cheese"]);
  });

  it("tapping a match, or Build it, adds it to the list and empties the box", () => {
    const src = readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/onPick=\{\(food\) => \{\s*describe\.edit\(""\);\s*addFood\(food\);/);
    expect(src).toMatch(/onBuild=\{\(build\) => \{\s*describe\.edit\(""\);\s*addBuild\(build\);/);
  });

  it("a longer description is still split into its foods", () => {
    const f = (name: string, amount: number | null) => ({ name, brand: null, amount, unit: null, confidence: 0.9 });
    expect(boxQuery("2 eggs and toast")).toBeNull();
    expect(refineDescribed("2 eggs and toast", [f("eggs", 2), f("toast", null)]).map((x) => [x.name, x.amount])).toEqual([["eggs", 2], ["toast", null]]);
    expect(sheet()).toContain("Add these foods");
  });
});

describe("Item 70: eaten meals show what was logged (S-019)", () => {
  it("something eaten instead shows its kcal and protein on Today and in Plan", () => {
    expect(row(eaten, bar)).toContain("190 kcal · 10g protein");
    expect(planCard(eaten, bar)).toContain("190 calories");
    // Its cost isn't known.
    expect(row(eaten, bar)).not.toContain("Budget-friendly");
  });

  it("logged again from the circle, it keeps its numbers, also when 0 was saved before the fix", () => {
    const again = foodLogForServings(TODAY, eaten, 1);
    expect(again).toMatchObject({ calories: 190, protein: 10 });
    expect(row(eaten, { ...again, calories: 0, protein: 0, carbs: 0, fat: 0 })).toContain("190 kcal · 10g protein");
  });

  it("the planned recipe at half a serving shows the half that was logged", () => {
    const half = foodLogForServings(TODAY, planned, 0.5);
    expect(row(planned, half)).toContain(`${half.calories} kcal · ${half.protein}g protein`);
  });

  it("without any nutrition: No calories found. Fix it", () => {
    const none = { ...bar, calories: 0, protein: 0, carbs: 0, fat: 0 };
    const meal = { ...planned, recipe: recipeFromEaten(none, "breakfast") };
    const html = row(meal, none);
    expect(html).toContain("No calories found.");
    expect(buttons(html)).toContain("Fix it");
    expect(html).not.toMatch(/\b0 kcal/);
    expect(planCard(meal, none)).toMatch(/No calories found\.[\s\S]*Fix it/);
    // Past days never change (D8).
    expect(planCard(meal, none, "2026-12-20")).not.toContain("Fix it");
    const bought = renderToStaticMarkup(
      createElement(BoughtMealCard, { meal: planned, slot: "breakfast", dateKey: TODAY, target: { calories: 500, protein: 30 }, trackingEntry: none, onLog: () => {}, onCookInstead: () => {} }),
    );
    expect(bought).toMatch(/No calories found\.[\s\S]*Fix it/);
  });

  it("a skipped or unlogged meal still shows the plan", () => {
    const kcal = /(\d+) kcal · \d+g protein/.exec(row())![1];
    expect(Number(kcal)).toBeGreaterThan(0);
    expect(row(planned, foodLogForServings(TODAY, planned, 0))).toContain(`${kcal} kcal`);
  });
});

describe("Item 81 (F6): no one-day buy option", () => {
  it("isn't in a meal card's menu, whatever the menu offers", () => {
    const none = () => {};
    const menu = renderToStaticMarkup(
      createElement(TodayLogMenu, { mealName: "Chili", onClose: none, onSkip: none, onAdjust: none, swapLabel: { label: "Swap", hint: "" }, onSwap: none, onAddToMeal: none, onDaySize: none }),
    );
    expect(menu).toContain("Adjust servings");
    for (const html of [menu, row()]) expect(html).not.toMatch(/buy/i);
    expect(readFileSync(new URL("../TodayMealRow.tsx", import.meta.url), "utf8")).not.toMatch(/Buy today|onBuyToday/);
  });
});

describe("Skip (D10)", () => {
  it("is on Today's cards, also for a bought meal; once skipped, Undo skip takes its place", () => {
    const skipped = foodLogForServings(TODAY, planned, 0);
    expect(skipped).toMatchObject({ status: "skipped", calories: 0 });
    expect(buttons(row(planned, skipped))).toContain("Undo skip");
    expect(buttons(row(planned, skipped))).not.toContain("Skip");
    const bought = (trackingEntry?: MealTrackingEntry) =>
      buttons(
        renderToStaticMarkup(
          createElement(BoughtMealCard, { meal: planned, slot: "breakfast", dateKey: TODAY, target: { calories: 500, protein: 30 }, trackingEntry, onLog: () => {}, onCookInstead: () => {} }),
        ),
      );
    expect(bought()).toContain("Skip");
    expect(bought(skipped)).toEqual(["Undo skip"]);
  });

  it("counts as tracked, adds no calories, and offers its calories to the meals still to come in one line", () => {
    const lunch = { ...planned, slot: "lunch" as const };
    const dinner = { ...planned, slot: "dinner" as const };
    const day = [planned, lunch, dinner];
    const tracking = { breakfast: foodLogForServings(TODAY, planned, 0) };
    expect(sumTrackedMacros(day, tracking)).toMatchObject({ loggedCount: 1, eaten: { calories: 0 } });
    const kcal = (Math.round((planned.portion?.target.calories ?? planned.recipe.calories) / 10) * 10).toLocaleString("en-US");
    expect(skipOfferText(planned, openMeals(day, tracking, [], TODAY))).toBe(`Move breakfast's ${kcal} kcal to lunch and dinner?`);
    expect(skipOfferText(planned, openMeals([planned, { ...lunch, kept: true }, dinner], tracking, [], TODAY))).toBe(`Move breakfast's ${kcal} kcal to dinner?`);
    expect(skipOfferText(planned, openMeals([planned], tracking, [], TODAY))).toBeNull();
  });
});
