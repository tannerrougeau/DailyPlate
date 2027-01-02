import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { AddSnackSheet } from "@/components/AddSnackSheet";
import { SavedMealRows } from "@/components/MealBuilder";
import { SaveChoices } from "@/components/SaveChoices";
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

  it("a meal being logged has both save buttons at the top, and no checkbox", () => {
    expect(builder).not.toContain('type="checkbox"');
    expect(builder).toMatch(/mode === "log" && rows\.length > 0 && \(\s*<SaveChoices/);
    expect(builder.indexOf("<SaveChoices")).toBeLessThan(builder.indexOf('aria-label="Your meal"'));
    const log = { foods: [], calories: 300, protein: 20 };
    const html = renderToStaticMarkup(createElement(SaveChoices, { log, name: "Ham Sandwich", slot: "lunch", lines: () => usdaRows }));
    for (const t of ["Save as recipe", "Save as restaurant item"]) expect(html).toContain(`>${t}</button>`);
  });

  it("no screen has the old wording", () => {
    const old = /restaurant \(for tracking|my recipe\b|for tracking only|["'>\s]tracking only|can be planned\)|Can be planned&/i;
    const src = new URL("../../", import.meta.url);
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"));
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((f) => old.test(readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8")))).toEqual([]);
  });

  it("Recipes shows them under My meals, tagged, and only when there are some", () => {
    const html = (query = "") => renderToStaticMarkup(createElement(MyMeals, { query, onNotice: nothing }));
    expect(html()).toContain("My meals");
    expect(html()).toContain("Restaurant item");
    expect(html("bagel")).toContain("Smoked salmon bagel");
    expect(html("chili")).toBe("");
    useAppStore.getInitialState().savedSnacks = [{ id: "s1", name: "My bar", calories: 210, protein: 20 }];
    expect(html()).toBe("");
  });

  it("its sheet has the name, each amount, the switch and Delete", () => {
    const html = renderToStaticMarkup(createElement(SavedMealSheet, { saved: bagel, onNotice: nothing, onClose: nothing }));
    for (const t of ['value="Smoked salmon bagel"', "Amount of Bagel", "Amount of Salmon, smoked", "Change to recipe", "Delete", ">Save</button>"]) expect(html, t).toContain(t);
  });

  it("Add snack has it under Recent, even before any snack is logged", () => {
    useAppStore.getInitialState().snackLogs = {};
    const html = renderToStaticMarkup(createElement(AddSnackSheet, { dateKey: "2027-01-01", onClose: nothing, onLogged: nothing }));
    expect(html).toContain(">Recent</button>");
  });
});
