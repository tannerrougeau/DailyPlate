import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { EatenMealSheet } from "@/components/EatenMealSheet";
import { OtherDay } from "@/components/OtherDay";
import { PastMealSheet } from "@/components/PastDay";
import { SaveMealButton } from "@/components/SaveMealButton";
import { PlaceField } from "@/components/SaveQuestions";
import { TodayHeader } from "@/components/TodayHeader";
import { allRecipes } from "@/recipes/recipePool";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";
import { useAppStore } from "@/store/useAppStore";
import type { LoggedFood, MealTrackingEntry, PlannedMeal } from "@/types";
import { addedMealEntry, recipeFromAddedMeal } from "@/utils/addedMeal";
import { appTodayKey, stepDay } from "@/utils/date";
import { isEdited, reopenMeal } from "@/utils/eatenMeal";
import { mealCardActions, recipeFromEaten } from "@/utils/mealActions";
import { namedFrom, recentPlaces } from "@/utils/mealPlace";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { savedMealFrom } from "@/utils/savedMeals";

const TODAY = "2027-01-05";
const PAST = "2027-01-03";
const AHEAD = "2027-01-08";
const food = (name: string, calories: number): LoggedFood => ({ name, amount: 2, unit: "oz", grams: 56.7, source: "usda", sourceId: String(1000 + calories), calories, protein: 5, carbs: 5, fat: 2, micros: { sodium: 10 } });
const sandwich: MealTrackingEntry = {
  status: "custom", note: "Deli Turkey Sandwich", loggedAt: `${PAST}T18:00:00.000Z`, date: PAST, slot: "lunch", source: "manual", portionMultiplier: 1,
  calories: 304, protein: 15, carbs: 15, fat: 6, foods: [food("Bread, white", 150), food("Turkey, deli", 60), food("Mayonnaise, regular", 94)],
};
const lines = () => reopenMeal(sandwich, sandwich.note!).foods.map((f) => f.line);
const has = (html: string, text: string) => html.includes(`>${text}</button>`);
const initial = () => useAppStore.getInitialState();
const breakfast = createPlannedMeal("breakfast", recipeLibrary.find((r) => r.mealSlots.includes("breakfast"))!, { scale: 1 });
const eatenLunch = { slot: "lunch", recipe: recipeFromEaten(sandwich, "lunch"), scale: 1 } as PlannedMeal;
const day = (dateKey: string) => renderToStaticMarkup(createElement(OtherDay, { dateKey }));
const opened = () => renderToStaticMarkup(createElement(EatenMealSheet, { entry: sandwich, title: sandwich.note!, dateKey: PAST, slot: "lunch", onSave: () => {}, onClose: () => {} }));

// The server render reads the store's initial state.
beforeEach(() => {
  Object.assign(initial(), {
    todayDateKey: TODAY, savedSnacks: [], userRecipes: [], userProfile: baseProfile, lockedDays: [], lockedMeals: [],
    dailyPlans: { [PAST]: [breakfast, eatenLunch], [AHEAD]: [breakfast] }, mealTracking: { [PAST]: { lunch: sandwich } }, snackLogs: {},
  });
});

describe("B6: two save buttons at the top", () => {
  it("a made meal opens with both, above its parts", () => {
    const html = opened();
    expect(has(html, "Save as recipe") && has(html, "Save as restaurant item")).toBe(true);
    expect(html.indexOf("Save as recipe")).toBeLessThan(html.indexOf('aria-label="Your meal"'));
    expect(html).not.toContain("Save this meal</label>");
  });

  it("they say what it was saved as, and Update saved once it changes", () => {
    initial().savedSnacks = [savedMealFrom({ name: "Deli Turkey Sandwich (The Worx)", slot: "lunch", lines: lines() }, "m1", `${PAST}T19:00:00.000Z`)];
    expect(opened()).toContain(">Saved (The Worx)</p>");
    expect(renderToStaticMarkup(createElement(SaveMealButton, { entry: sandwich, title: sandwich.note!, slot: "lunch" }))).toContain(">Saved (The Worx)</p>");
    initial().savedSnacks = [savedMealFrom({ name: "Deli Turkey Sandwich", slot: "lunch", lines: lines().slice(0, 2) }, "m1", `${PAST}T19:00:00.000Z`)];
    expect(has(opened(), "Update saved")).toBe(true);
    Object.assign(initial(), { savedSnacks: [], userRecipes: [recipeFromAddedMeal({ name: "Deli Turkey Sandwich", slot: "lunch", lines: lines(), made: 1, nextNumber: 10_001 })] });
    expect(opened()).toContain(">Saved as recipe</p>");
  });

  it("The Worx goes in the name and is filled in next time", () => {
    const name = namedFrom("Deli Turkey Sandwich", "The Worx");
    expect(name).toBe("Deli Turkey Sandwich (The Worx)");
    expect(namedFrom(name, " ")).toBe("Deli Turkey Sandwich");
    const next = recentPlaces([savedMealFrom({ name, slot: "lunch", lines: lines() }, "m1", "2027-01-03T19:00:00.000Z")])[0]!;
    const box = renderToStaticMarkup(createElement(PlaceField, { value: next, onChange: () => {} }));
    expect(box).toContain("Restaurant name (optional)");
    expect(box).toContain('value="The Worx"');
  });

  it("saved as a recipe it can be planned; a restaurant item can't", async () => {
    const { useAppStore: s } = await loadStore();
    s.getState().addUserRecipe(recipeFromAddedMeal({ name: "Deli Turkey Sandwich", slot: "lunch", lines: lines(), made: 1, nextNumber: 10_001 }));
    s.getState().saveTrackingMeal({ name: "Ham Sandwich (The Worx)", slot: "lunch", lines: lines() });
    const pool = allRecipes(s.getState().userRecipes);
    expect(pool.find((r) => r.name === "Deli Turkey Sandwich")?.mealSlots).toEqual(["lunch"]);
    expect(pool.some((r) => r.name.includes("The Worx"))).toBe(false);
  });
});

describe("B6: saving includes the edits", () => {
  it("today: without the mayo, the saved meal and the log both change, and Undo brings the log back", async () => {
    const { useAppStore: s } = await loadStore();
    const today = { ...sandwich, date: TODAY };
    s.setState({ todayDateKey: TODAY, dailyPlans: { [TODAY]: [breakfast, eatenLunch] }, plannedMeals: [breakfast, eatenLunch], mealTracking: { [TODAY]: { lunch: today } }, savedSnacks: [], snackLogs: {} });
    const open = reopenMeal(today, today.note!);
    const meal = open.foods.map((f) => f.line);
    expect(isEdited(open, { name: today.note!, meal, others: [] })).toBe(false);
    expect(isEdited(open, { name: "My usual", meal, others: [] })).toBe(true);
    const noMayo = meal.slice(0, 2);
    expect(isEdited(open, { name: today.note!, meal: noMayo, others: [] })).toBe(true);
    s.getState().saveTrackingMeal({ name: today.note!, slot: "lunch", lines: noMayo });
    const undo = s.getState().editEatenMeal(TODAY, "lunch", () => addedMealEntry({ dateKey: TODAY, slot: "lunch", name: today.note!, lines: noMayo, made: 1, ate: 1 }), [])!;
    expect([s.getState().savedSnacks[0]!.calories, s.getState().mealTracking[TODAY]!.lunch!.calories]).toEqual([210, 210]);
    undo();
    expect(s.getState().mealTracking[TODAY]!.lunch).toEqual(today);
    expect(s.getState().savedSnacks[0]!.calories).toBe(210);
  });

  it("a past day: the meal is saved and its log stays the same", async () => {
    const { useAppStore: s } = await loadStore();
    s.setState({ todayDateKey: TODAY, mealTracking: { [PAST]: { lunch: sandwich } }, savedSnacks: [] });
    const before = JSON.stringify(s.getState().mealTracking);
    s.getState().saveTrackingMeal({ name: sandwich.note!, slot: "lunch", lines: lines() });
    expect(s.getState().savedSnacks).toHaveLength(1);
    expect(JSON.stringify(s.getState().mealTracking)).toBe(before);
    expect(readFileSync(new URL("../PastDay.tsx", import.meta.url), "utf8")).not.toMatch(/onSaved|editEatenMeal|setMealTracking/);
  });
});

describe("D15: switching days on Today", () => {
  const header = (over: object) => renderToStaticMarkup(createElement(TodayHeader, { viewDate: new Date(2027, 0, 5), householdChip: "1 adult", onHousehold: () => {}, onSettings: () => {}, ...over }));

  it("stops 7 days back and 7 forward, across a month's end", () => {
    const walk = (by: number) => {
      let key: string | null = TODAY;
      let last = TODAY;
      for (let n = 0; (key = stepDay(last, by, TODAY)); n++) {
        last = key;
        if (n > 20) break;
      }
      return last;
    };
    expect([walk(-1), walk(1)]).toEqual(["2026-12-29", "2027-01-12"]);
  });

  it("the arrows grey out at the ends, and Today shows only on another day", () => {
    const arrows = header({ onBack: () => {} });
    expect(arrows).toMatch(/aria-label="Next day" disabled=""/);
    expect(arrows).not.toMatch(/aria-label="Previous day" disabled=""/);
    expect(has(arrows, "Today")).toBe(false);
    expect(has(header({ onToday: () => {} }), "Today")).toBe(true);
  });

  it("before 2 am, today is still the previous day", () => {
    const today = appTodayKey(new Date(2027, 0, 6, 1, 59));
    expect(today).toBe(TODAY);
    expect(stepDay(today, 1, today)).toBe("2027-01-06");
    expect(appTodayKey(new Date(2027, 0, 6, 2, 0))).toBe("2027-01-06");
  });

  it("a past day shows its log, can't be changed, and its made meal can be saved", () => {
    const html = day(PAST);
    expect(html).toContain("Deli Turkey Sandwich");
    expect(html).toContain("304 kcal");
    expect(html).toContain("Not logged");
    expect(html).toContain("304 / ");
    expect(has(html, "Save")).toBe(true);
    for (const text of ["Ate it", "Skip", "Swap", "Regenerate", "Remove meals", "Lock Day"]) expect(html, text).not.toContain(text);
    expect(html).not.toMatch(/aria-label="(Remove|Mark|More actions|Log options)/);
    const sheet = renderToStaticMarkup(createElement(PastMealSheet, { entry: sandwich, title: sandwich.note!, lines: [], slot: "lunch", onClose: () => {} }));
    expect(has(sheet, "Save as recipe") && has(sheet, "Save as restaurant item")).toBe(true);
    for (const text of ["Save changes", "Remove", "Anything else?", "<input"]) expect(sheet, text).not.toContain(text);
  });

  it("the store refuses a change to a past day's log", async () => {
    const { useAppStore: s } = await loadStore();
    s.setState({ todayDateKey: TODAY, mealTracking: { [PAST]: { lunch: sandwich } } });
    expect(s.getState().editEatenMeal(PAST, "lunch", () => ({ ...sandwich, calories: 1 }))).toBeNull();
    expect(s.getState().mealTracking[PAST]!.lunch).toEqual(sandwich);
  });

  it("a day ahead has the Plan screen's changes, but no Ate it, Skip or logging", () => {
    const html = day(AHEAD);
    expect(html).toContain(breakfast.recipe.name);
    for (const text of ["Lock Day", "Regenerate", "Remove meals"]) expect(has(html, text), text).toBe(true);
    for (const text of ["Ate it", "Skip", "Add snack", "Add meal"]) expect(html, text).not.toContain(text);
    expect(mealCardActions({ isToday: false, isPast: false, logged: false, locked: false })).toMatchObject({ swap: true, ateIt: false, skip: false });
    expect(has(day("2027-01-09"), "Generate this day")).toBe(true);
  });
});
