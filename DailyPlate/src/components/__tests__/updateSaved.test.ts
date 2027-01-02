import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { MealBuilder } from "@/components/MealBuilder";
import { PlaceField, UpdateQuestion } from "@/components/SaveQuestions";
import { TodayMealRow } from "@/components/TodayMealRow";
import { loadStore } from "@/store/__tests__/storeHelpers";
import { useAppStore } from "@/store/useAppStore";
import type { LoggedFood, MealTrackingEntry, PlannedMeal } from "@/types";
import { recipeFromAddedMeal } from "@/utils/addedMeal";
import { reopenMeal } from "@/utils/eatenMeal";
import { groupLog, shownDay, shownMeal } from "@/utils/loggedDish";
import { shortName } from "@/utils/foodName";
import { recipeFromEaten } from "@/utils/mealActions";
import { recentPlaces, splitPlace, withPlace } from "@/utils/mealPlace";
import { findSavedCopy, updateSavedCopy } from "@/utils/savedCopy";
import { matchingSavedMeals, savedMealFrom, savedMeals, takeSavedMeal } from "@/utils/savedMeals";

const food = (name: string, calories: number): LoggedFood => ({ name, amount: 2, unit: "oz", grams: 56.7, source: "usda", sourceId: String(1000 + calories), calories, protein: 5, carbs: 5, fat: 2, micros: { sodium: 10 } });
const BREAD = food("Bread, white, commercially prepared", 150);
const TURKEY = food("Turkey, prepackaged or deli, luncheon meat", 60);
const AVOCADO = food("Avocados, raw, all commercial varieties", 72);
const MAYO = food("Mayonnaise, regular", 94);
const COFFEE = food("Coffee, brewed", 5);
const TODAY = "2027-01-01";
const log = (note: string, foods: LoggedFood[], ms = 0): MealTrackingEntry => ({
  status: "custom", note, loggedAt: new Date(Date.parse("2027-01-01T13:00:00.000Z") + ms).toISOString(), date: TODAY, slot: "breakfast", source: "manual", portionMultiplier: 1,
  calories: foods.reduce((a, f) => a + f.calories!, 0), protein: 5 * foods.length, carbs: 5 * foods.length, fat: 2 * foods.length, foods,
});
const linesOf = (e: MealTrackingEntry) => reopenMeal(e, e.note!).foods.map((f) => f.line);
const planned = (e: MealTrackingEntry) => ({ slot: "breakfast", recipe: recipeFromEaten(e, "breakfast"), scale: 1 }) as PlannedMeal;
const card = (e: MealTrackingEntry, mealLines: MealTrackingEntry[] = [], dateKey = TODAY) =>
  renderToStaticMarkup(createElement(TodayMealRow, { meal: planned(e), dateKey, expanded: false, upNext: false, trackingEntry: e, mealLines, onRemoveLine: () => {}, onToggleExpand: () => {}, onLog: () => {}, onEdit: () => {} }));
const button = (html: string, text: string) => html.includes(`>${text}</button>`);

// The server render reads the store's initial state.
beforeEach(() => {
  Object.assign(useAppStore.getInitialState(), { savedSnacks: [], userRecipes: [], todayDateKey: TODAY });
});

const WHOLE = log("Deli Turkey Sandwich", [BREAD, TURKEY, MAYO]);
const NO_MAYO = log("Deli Turkey Sandwich", [BREAD, TURKEY]);

describe("B6: Update saved", () => {
  it("a saved sandwich reads Saved, then Update saved without its mayo", () => {
    useAppStore.getInitialState().savedSnacks = [savedMealFrom({ name: "Deli Turkey Sandwich", slot: "breakfast", lines: linesOf(WHOLE) }, "m1", "2027-01-01T14:00:00.000Z")];
    expect(card(WHOLE)).toContain(">Saved as restaurant item</p>");
    expect(button(card(NO_MAYO), "Update saved")).toBe(true);
    const ask = renderToStaticMarkup(createElement(UpdateQuestion, { update: null, onChoose: () => {} }));
    expect(ask).toContain("Update the saved meal to these amounts?");
    expect(button(ask, "Update") && button(ask, "Keep old")).toBe(true);
  });

  it("the saved copy changes only with Update, and a new name is a new saved meal", async () => {
    const { useAppStore: s } = await loadStore();
    s.getState().saveTrackingMeal({ name: "Deli Turkey Sandwich", slot: "breakfast", lines: linesOf(WHOLE) });
    const before = JSON.stringify(s.getState().savedSnacks);
    const found = findSavedCopy("Deli Turkey Sandwich", NO_MAYO, s.getState().savedSnacks, [])!;
    expect(found.same).toBe(false);
    // Keep old.
    expect(JSON.stringify(s.getState().savedSnacks)).toBe(before);
    updateSavedCopy(found.copy, linesOf(NO_MAYO), s.getState());
    expect(s.getState().savedSnacks.map((x) => [x.id, x.calories])).toEqual([[found.copy.meal.id, 210]]);
    expect(findSavedCopy("Deli Turkey Sandwich", NO_MAYO, s.getState().savedSnacks, [])!.same).toBe(true);
    s.getState().saveTrackingMeal({ name: "My lunch", slot: "lunch", lines: linesOf(WHOLE) });
    expect(s.getState().savedSnacks.map((x) => [x.name, x.calories])).toEqual([["Deli Turkey Sandwich", 210], ["My lunch", 304]]);
  });

  it("My recipe is updated in place", async () => {
    const { useAppStore: s } = await loadStore();
    const recipe = recipeFromAddedMeal({ name: "Deli Turkey Sandwich", slot: "lunch", lines: linesOf(WHOLE), made: 1, nextNumber: 10_001 });
    s.getState().addUserRecipe({ ...recipe, instructions: ["Toast the bread."] });
    updateSavedCopy(findSavedCopy(recipe.name, NO_MAYO, [], s.getState().userRecipes)!.copy, linesOf(NO_MAYO), s.getState());
    const [now, ...more] = s.getState().userRecipes;
    expect(more).toEqual([]);
    expect(now).toMatchObject({ id: recipe.id, number: 10_001, name: recipe.name, calories: 210, mealSlots: ["lunch"], instructions: ["Toast the bread."] });
    expect(now!.ingredients).toHaveLength(2);
  });
});

describe("B6: foods logged separately show as one meal", () => {
  /** Logged without a name: it's the list of its foods. */
  const auto = (foods: LoggedFood[]) => ({ ...log("", foods), note: foods.map((f) => shortName(f.name)).join(" + ") });

  it("bread, turkey and avocado in one log", () => {
    const e = auto([BREAD, TURKEY, AVOCADO]);
    const before = JSON.stringify(e);
    const html = card(e);
    expect(html).toContain("Deli Turkey + Avocado Sandwich");
    expect(html).toContain("282 kcal");
    expect(button(html, "Save")).toBe(true);
    expect(JSON.stringify(e)).toBe(before);
  });

  it("each in a log of its own, with the coffee on its own line and the same day total", () => {
    const e = auto([BREAD]);
    const lines = [TURKEY, COFFEE, AVOCADO].map((f, i) => ({ ...auto([f]), loggedAt: new Date(Date.parse(e.loggedAt) + i + 1).toISOString() }));
    const before = JSON.stringify([e, lines]);
    const shown = groupLog(e, lines, e.note!)!;
    expect(shown.entry).toMatchObject({ note: "Deli Turkey + Avocado Sandwich", calories: 282, loggedAt: e.loggedAt });
    expect(shown.lines).toEqual([lines[1]]);
    expect(card(e, lines)).toContain("Coffee, brewed");
    expect(JSON.stringify([e, lines])).toBe(before);
  });

  it("a coffee inside the log moves to a line of its own", () => {
    const shown = groupLog(auto([COFFEE, BREAD, TURKEY]), [], auto([COFFEE, BREAD, TURKEY]).note)!;
    expect([shown.entry.note, shown.entry.calories]).toEqual(["Deli Turkey Sandwich", 210]);
    expect(shown.lines.map((l) => [l.note, l.calories])).toEqual([["Coffee, brewed", 5]]);
    const day = shownDay([planned(auto([COFFEE, BREAD, TURKEY]))], { breakfast: auto([COFFEE, BREAD, TURKEY]) }, []);
    expect([day.meals[0]!.recipe.name, day.snackLogs.length]).toEqual(["Deli Turkey Sandwich", 1]);
  });

  it("opens as that sandwich, with Remove on its parts and its name to edit", () => {
    const shown = groupLog(auto([COFFEE, BREAD, TURKEY]), [], auto([COFFEE, BREAD, TURKEY]).note)!;
    const html = renderToStaticMarkup(createElement(MealBuilder, { dateKey: TODAY, slot: "breakfast", onLog: () => {}, reopened: reopenMeal(shown.entry, shown.entry.note!, shown.lines) }));
    expect(html.split(">Remove</button>").length - 1).toBe(2);
    expect(html).toContain(">Add to meal</button>");
    expect(html).toMatch(/value="Deli Turkey Sandwich"[^>]*aria-label="Meal name"|aria-label="Meal name"[^>]*value="Deli Turkey Sandwich"/);
  });

  it("a wrap and a bagel are named for their bread", () => {
    const wrap = auto([food("Tortillas, ready-to-bake or -fry, flour", 140), TURKEY, food("Cheese, cheddar", 110)]);
    expect(groupLog(wrap, [], wrap.note)!.entry.note).toBe("Deli Turkey + Cheddar Cheese Wrap");
    const bagel = auto([food("Bagels, plain", 270), food("Fish, salmon, smoked", 70), food("Cheese, cream", 100)]);
    expect(groupLog(bagel, [], bagel.note)!.entry.note).toContain("Smoked Salmon");
    expect(groupLog(bagel, [], bagel.note)!.entry.note).toMatch(/Bagel$/);
  });

  it("a plate, a meal with its own name, a past day and a whole sandwich stay as they are", () => {
    for (const foods of [
      [food("Egg, whole, cooked, scrambled", 150), food("Bacon, cooked", 120), food("Toast, white", 80)],
      [food("Toast, white", 80), food("Butter, salted", 100)],
      [food("Chicken, breast, roasted", 190), food("Rolls, dinner, plain", 90), food("Potatoes, mashed", 200)],
      [food("French toast, plain", 250), food("Cheese, cream", 100)],
      [food("Chicken, breast, roasted", 190), food("Rice, white, cooked", 200)],
      [food("Turkey sandwich", 300), food("Bread, white", 80), AVOCADO],
    ]) {
      const e = auto(foods);
      expect(groupLog(e, [], e.note), e.note).toBeNull();
    }
    const mine = log("My usual", [BREAD, TURKEY]);
    expect(groupLog(mine, [], mine.note!)).toBeNull();
    const e = { ...auto([BREAD, TURKEY]), date: "2026-12-31" };
    expect(shownMeal(planned(e), e, []).entry).toBe(e);
  });
});

describe("B6: where it's from", () => {
  it("the place goes in brackets, and isn't confused with a size or a kind", () => {
    expect(withPlace("Deli Turkey + Bacon + Avocado Sandwich", " The  Worx ")).toBe("Deli Turkey + Bacon + Avocado Sandwich (The Worx)");
    expect(withPlace("Deli Turkey Sandwich (The Worx)", "Subway")).toBe("Deli Turkey Sandwich (Subway)");
    expect(withPlace("Deli Turkey Sandwich", "")).toBe("Deli Turkey Sandwich");
    expect(splitPlace("Coleslaw (restaurant)").place).toBe("");
  });

  it("saved with the place, offered first next time, found by it, and its card reads Saved, then Update saved", async () => {
    const { useAppStore: s } = await loadStore();
    const save = (name: string, e = WHOLE) => s.getState().saveTrackingMeal({ name, slot: "lunch", lines: linesOf(e) });
    s.setState({ savedSnacks: [savedMealFrom({ name: "Worx Style Salad", slot: "lunch", lines: linesOf(WHOLE) }, "a", "2026-12-01T00:00:00Z"), savedMealFrom({ name: "Bagel (Einstein)", slot: "lunch", lines: linesOf(NO_MAYO) }, "b", "2026-12-02T00:00:00Z")] });
    save(withPlace("Deli Turkey Sandwich", "The Worx"));
    const saved = s.getState().savedSnacks;
    expect(saved.at(-1)!.name).toBe("Deli Turkey Sandwich (The Worx)");
    expect(recentPlaces(saved)).toEqual(["The Worx", "Einstein"]);
    for (const said of ["The Worx", "worx", "a sandwich from The Worx"]) expect(matchingSavedMeals(said, savedMeals(saved))[0]!.name, said).toBe("Deli Turkey Sandwich (The Worx)");
    expect(takeSavedMeal("deli turkey sandwich (the worx) and a coffee", savedMeals(saved))!.rest).toBe("a coffee");
    expect(takeSavedMeal("deli turkey sandwich from The Worx", savedMeals(saved))!.rest).toBe("");
    useAppStore.getInitialState().savedSnacks = saved;
    const html = renderToStaticMarkup(createElement(PlaceField, { value: "", onChange: () => {} }));
    expect(html.indexOf(">The Worx<")).toBeGreaterThan(0);
    expect(html.indexOf(">The Worx<")).toBeLessThan(html.indexOf(">Einstein<"));
    expect(card(WHOLE)).toContain(">Saved (The Worx)</p>");
    expect(button(card(NO_MAYO), "Update saved")).toBe(true);
    // Another day's sandwich with the same name and other amounts isn't that one.
    expect(findSavedCopy("Deli Turkey Sandwich", { ...NO_MAYO, loggedAt: "2099-01-01T00:00:00.000Z" }, saved, [])).toBeNull();
  });

  it("logged again, it opens as the sandwich and keeps the place as its parts change", () => {
    const again = reopenMeal({ ...WHOLE, note: "Deli Turkey Sandwich (The Worx)" }, "Deli Turkey Sandwich (The Worx)");
    expect([again.name, again.place, again.foods[0]!.dish?.name]).toEqual(["", "The Worx", "Sandwich"]);
    expect(renderToStaticMarkup(createElement(MealBuilder, { dateKey: TODAY, slot: "breakfast", onLog: () => {}, reopened: again }))).toContain('value="Deli Turkey Sandwich (The Worx)"');
  });
});
