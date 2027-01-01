import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Choices, UnsureRow } from "@/components/MealBuilder";
import { FoodResults } from "@/components/FoodSearchPanel";
import type { FoodItem } from "@/utils/foodTypes";

const food = (name: string): FoodItem => ({ id: name, source: "usda", sourceId: name, name, servingLabel: "1 serving", calories: 200, protein: 10 });
const item = { name: "casserole", brand: null, amount: 1, unit: null, confidence: 0.9 };
const many = ["Tuna", "Bean", "Corn", "Potato", "Squash", "Noodle", "Turkey", "Beef", "Lentil", "Ham", "Rice", "Egg"].map((n) => food(`${n} casserole`));
const nothing = () => {};
const count = (html: string) => (html.match(/ casserole/g) ?? []).length;

describe("B1: a short list of choices, with More and a way to collapse it", () => {
  it("a matched food shows 4 others, not itself", () => {
    const html = renderToStaticMarkup(createElement(Choices, { item, results: many, chosen: many[0], onPick: nothing }));
    expect(html).not.toContain("Tuna");
    expect(count(html.replace(/aria-label="[^"]*"/g, ""))).toBe(4);
    for (const t of [">More<", ">Hide choices<", 'aria-expanded="true"']) expect(html).toContain(t);
  });
  it("so does one to pick, above the search", () => {
    const html = renderToStaticMarkup(createElement(UnsureRow, { item, results: many, build: null, searching: false, onBuild: nothing, onSearch: nothing, onPick: nothing, onRemove: nothing }));
    expect(html).toContain("Not sure: pick one");
    expect(html.indexOf(">More<")).toBeLessThan(html.indexOf("Search for something else"));
    expect(html).not.toContain("Noodle");
  });
  it("no More when that's all of them", () => {
    expect(renderToStaticMarkup(createElement(Choices, { item, results: many.slice(0, 3), onPick: nothing }))).not.toContain(">More<");
  });
  it("the search under it shows 5 results at a time and can be hidden; other searches are as before", () => {
    const html = (paged: boolean) => renderToStaticMarkup(createElement(FoodResults, { query: "casserole", outcome: { local: [], remote: many, offline: false }, onPick: nothing, paged }));
    expect(count(html(true))).toBe(5);
    expect(html(true)).toContain(">Hide results<");
    expect(count(html(false))).toBe(many.length);
    expect(html(false)).not.toContain(">More<");
  });
});
