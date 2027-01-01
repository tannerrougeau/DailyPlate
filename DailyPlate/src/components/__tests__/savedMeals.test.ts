import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { AddSnackSheet } from "@/components/AddSnackSheet";
import { PlanOrTrack, SavedMealRows } from "@/components/MealBuilder";
import { MyMeals, SavedMealSheet } from "@/components/MyMeals";
import { useAppStore } from "@/store/useAppStore";
import { usdaRows } from "@/utils/__tests__/savedMealFixture";
import { savedMealFrom } from "@/utils/savedMeals";

const bagel = savedMealFrom({ name: "Smoked salmon bagel", slot: "breakfast", lines: usdaRows }, "m1", "2027-01-01T08:00:00.000Z");
const builder = readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8");
const nothing = () => {};

// The server render reads the store's initial state.
beforeEach(() => {
  useAppStore.getInitialState().savedSnacks = [bagel];
  useAppStore.getInitialState().myFoods = [];
});

describe("Item 77: tracking-only meals (L9)", () => {
  it("a match says what a tap does", () => {
    const rows = (adds: boolean) => renderToStaticMarkup(createElement(SavedMealRows, { meals: [bagel], adds: () => adds, onPick: nothing }));
    expect(rows(false)).toContain("Smoked salmon bagel");
    expect(rows(false)).toMatch(/\d+ kcal · \d+g protein · Tap to log/);
    expect(rows(true)).toContain("Tap to add its foods");
  });

  it("they come before the searched foods, in the box, in the search and in Recent foods", () => {
    expect(builder.indexOf("mealRows(describe.text")).toBeLessThan(builder.indexOf("<BoxMatches"));
    expect(builder.indexOf("{meals.map((m) => (")).toBeLessThan(builder.indexOf("{recent.map((f) => ("));
    const panel = readFileSync(new URL("../FoodSearchPanel.tsx", import.meta.url), "utf8");
    expect(panel.indexOf("{first?.(query)}")).toBeLessThan(panel.indexOf("{outcome && <FoodResults"));
  });

  it("Save this meal stays off, and asks one question once it's on", () => {
    expect(builder).toContain("const [saveRecipe, setSaveRecipe] = useState(false);");
    expect(builder).toContain("{saveRecipe && <PlanOrTrack");
    const html = renderToStaticMarkup(createElement(PlanOrTrack, { trackOnly: true, onChange: nothing }));
    expect(html).toMatch(/aria-pressed="false"[^>]*>My recipe \(can be planned\)/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Restaurant \(for tracking\)/);
  });

  it("Recipes shows them under My meals, tagged, and only when there are some", () => {
    const html = (query = "") => renderToStaticMarkup(createElement(MyMeals, { query, onNotice: nothing }));
    expect(html()).toContain("My meals");
    expect(html()).toContain("Tracking only");
    expect(html("bagel")).toContain("Smoked salmon bagel");
    expect(html("chili")).toBe("");
    useAppStore.getInitialState().savedSnacks = [{ id: "s1", name: "My bar", calories: 210, protein: 20 }];
    expect(html()).toBe("");
  });

  it("its sheet has the name, each amount, the switch and Delete", () => {
    const html = renderToStaticMarkup(createElement(SavedMealSheet, { saved: bagel, onNotice: nothing, onClose: nothing }));
    for (const t of ['value="Smoked salmon bagel"', "Amount of Bagel", "Amount of Salmon, smoked", "Can be planned", "Delete", ">Save</button>"]) expect(html, t).toContain(t);
  });

  it("Add snack has it under Recent, even before any snack is logged", () => {
    useAppStore.getInitialState().snackLogs = {};
    const html = renderToStaticMarkup(createElement(AddSnackSheet, { dateKey: "2027-01-01", onClose: nothing, onLogged: nothing }));
    expect(html).toContain(">Recent</button>");
  });
});
