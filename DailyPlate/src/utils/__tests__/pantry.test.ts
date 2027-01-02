import "@/test/pinnedClock";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FoodMatches } from "@/components/FoodListBox";
import { PantrySheet } from "@/components/PantrySheet";
import { GroceryScreen } from "@/screens/GroceryScreen";
import { useAppStore } from "@/store/useAppStore";
import type { GroceryItem } from "@/types";
import { avoidWord, matchFoods } from "@/utils/foodList";
import { applyPantryAmounts, groceryVolumeLabel } from "@/utils/grocery";
import { amountInUnit, entriesForRow, ownedFor, pantryCovers, pantryItems, pantrySummary } from "@/utils/pantry";
import { splitPantryList } from "@/utils/pantryList";

const row = (name: string, quantity: number, unit: string): GroceryItem => ({ key: `Pantry::${name.toLowerCase()}::${unit}`, name, quantity, unit, category: "Pantry" });
const store = () => useAppStore.getState();
const list = (text: string) => splitPantryList(text).map((f) => `${f.said}${f.amount ? ` = ${f.amount.quantity} ${f.amount.unit}` : ""}`);
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
beforeEach(() => useAppStore.setState({ groceryOwnedKeys: [], pantryAmounts: {} }));

describe("G8: adding foods from a plain list", () => {
  it("\"rice, about 500 g; a dozen eggs; olive oil\" gives three chips: 500 g, 12 eggs and no amount", async () => {
    const search = vi.fn(async () => ({ local: [], remote: [], offline: false }));
    const matches = await matchFoods(splitPantryList("rice, about 500 g; a dozen eggs; olive oil"), search);
    expect(search.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["rice", "eggs", "olive oil"]);
    expect(matches.map((m) => m.amount ?? null)).toEqual([{ quantity: 500, unit: "g" }, { quantity: 12, unit: "each" }, null]);
    const none = () => {};
    const html = renderToStaticMarkup(createElement(FoodMatches, { kind: "pantry", matches, onRemove: none, onChange: none, onBerry: none, onAdd: none }));
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(text(html)).toMatch(/\|Rice \(dry\)\| · 500 g\|.*\|Eggs\| · 12\|.*\|Olive oil\|/);
    expect(text(html)).toContain("Add 3 foods");
    expect(matches.map(avoidWord)).toEqual(["rice", "eggs", "olive oil"]);
  });

  it("reads simple amounts before or after the food", () => {
    expect(list("2 lb chicken breast, half a bag of spinach and 500g rice")).toEqual(["chicken breast = 2 lb", "spinach = 0.5 bag", "rice = 500 g"]);
    expect(list("about 500 g of rice left; milk 1 l; two cans of black beans")).toEqual(["rice = 500 g", "milk = 1 l", "black beans = 2 can"]);
    expect(list("half a dozen eggs, 2 dozen large eggs, eggs (6)")).toEqual(["eggs = 6 each", "large eggs = 24 each"]);
    expect(list("1 1/2 lb ground turkey, ½ cup oats, 1½ cups milk, one and a half pounds of beef")).toEqual(["ground turkey = 1.5 lb", "oats = 0.5 cup", "milk = 1.5 cup", "beef = 1.5 lb"]);
    expect(list("1,000 g flour, 2 lbs. potatoes, an onion, a loaf of bread")).toEqual(["flour = 1000 g", "potatoes = 2 lb", "onion = 1 each", "bread = 1 loaf"]);
    expect(list("eggs, a dozen, rice, 2 kg")).toEqual(["eggs = 12 each", "rice = 2 kg"]);
    expect(list("half and half, 2% milk, some garlic, a few apples and mac and cheese")).toEqual(["half and half", "2% milk", "garlic", "apples", "mac and cheese"]);
    expect(list("  ,; ")).toEqual([]);
  });
});

describe("G7, G8: the grocery list follows", () => {
  it("500 g of ground turkey on hand and a week needing 700 g asks for 200 g", () => {
    store().setPantryItem("ground turkey", { quantity: 500, unit: "g" });
    const [r] = applyPantryAmounts([row("Lean ground turkey", 700, "g")], store().pantryAmounts);
    expect(r).toMatchObject({ quantity: 200, have: 500, needed: 700 });
    expect(groceryVolumeLabel(r!)).toBe("Buy about 200 g (you have about 500 g)");
  });

  it("a food covers its grocery rows, and not another food with the same word", () => {
    const yes: [string, string][] = [["rice", "Cooked rice"], ["eggs", "Eggs"], ["olive oil", "Olive oil"], ["onions", "Red onion (wedges)"], ["cheddar cheese", "Shredded cheddar (optional)"], ["greek yogurt", "Plain Greek yogurt (0% or low sugar)"], ["tomatoes", "Cherry tomatoes (halved)"], ["black beans", "Black beans (canned, drained)"], ["spinach", "Baby spinach"]];
    for (const [a, b] of yes) expect(pantryCovers(a, b), `${a} / ${b}`).toBe(true);
    const no: [string, string][] = [["rice", "Rice vinegar"], ["eggs", "Liquid egg whites"], ["butter", "Peanut butter"], ["milk", "Unsweetened almond milk"], ["potatoes", "Sweet potato"], ["chicken", "Chicken broth"], ["bacon", "Turkey bacon"], ["beef", "Beef or turkey meat stick"], ["tomatoes", "Diced tomatoes (canned)"], ["red onion", "Yellow onion (wedges)"], ["cheese", "Cottage cheese"], ["pepper", "Bell pepper"]];
    for (const [a, b] of no) expect(pantryCovers(a, b), `${a} / ${b}`).toBe(false);
  });

  it("converts weights, volumes and counts, and never guesses", () => {
    expect(amountInUnit("eggs", { quantity: 12, unit: "each" }, { name: "Eggs", unit: "large" })).toBe(12);
    expect(amountInUnit("chicken breast", { quantity: 2, unit: "lb" }, { name: "Chicken breast", unit: "oz" })).toBeCloseTo(32, 1);
    expect(amountInUnit("olive oil", { quantity: 500, unit: "ml" }, { name: "Olive oil", unit: "tbsp" })).toBeCloseTo(33.8, 0);
    expect(amountInUnit("spinach", { quantity: 0.5, unit: "bag" }, { name: "Baby spinach", unit: "cup" })).toBeNull();
    const [r] = applyPantryAmounts([row("Baby spinach", 3, "cup")], { spinach: { quantity: 0.5, unit: "bag" } });
    expect(groceryVolumeLabel(r!)).toBe("~3 cups (you have ½ bag)");
  });

  it("removing an item puts it back on the list, and Undo restores it", () => {
    const oil = row("Olive oil", 3, "tbsp");
    const eggs = row("Eggs", 8, "large");
    store().setPantryItem("olive oil", null);
    store().setPantryItem("eggs", { quantity: 12, unit: "each" });
    const left = () => [ownedFor(oil, store().groceryOwnedKeys).length > 0, applyPantryAmounts([eggs], store().pantryAmounts)[0]!.quantity];
    expect(left()).toEqual([true, 0]);
    const undoOil = store().removePantryEntries(entriesForRow(oil, store()));
    const undoEggs = store().removePantryEntries(pantryItems(store()).find((i) => i.name === "eggs")!);
    expect(left()).toEqual([false, 8]);
    expect(pantryItems(store())).toEqual([]);
    store().setPantryItem("rice", null);
    undoOil();
    undoEggs();
    expect(left()).toEqual([true, 0]);
    expect(pantryItems(store()).map((i) => i.name)).toEqual(["eggs", "olive oil", "rice"]);
  });

  it("changing a name or amount replaces the item, and so does adding it again", () => {
    store().setPantryItem("rice", { quantity: 500, unit: "g" });
    store().setPantryItem("Brown rice", { quantity: 1, unit: "kg" }, pantryItems(store())[0]);
    expect(store().pantryAmounts).toEqual({ "brown rice": { quantity: 1, unit: "kg" } });
    store().setPantryItem("brown rice", null);
    expect(store().pantryAmounts).toEqual({});
    expect(store().groceryOwnedKeys).toEqual(["Pantry::brown rice::"]);
  });
});

describe("G8: the Pantry screen", () => {
  it("shows what an older save has: items marked on the list and amounts", () => {
    const saved = { groceryOwnedKeys: ["Pantry::olive oil::tbsp", "Pantry::olive oil::tsp", "Produce::garlic::cloves"], pantryAmounts: { "cooked rice": { quantity: 500, unit: "g" } } };
    Object.assign(useAppStore.getInitialState(), saved);
    const html = text(renderToStaticMarkup(createElement(PantrySheet, { onClose: () => {} })));
    expect(html).toMatch(/\|Cooked rice\| · 500 g\|.*\|Garlic\|.*\|Olive oil\|/);
    expect(html).toContain("Add foods");
    expect(pantrySummary(saved)).toBe("3 items");
    // A key from the list still covers only its own row.
    expect(ownedFor(row("Olive oil", 1, "cup"), saved.groceryOwnedKeys)).toEqual([]);
    expect(text(renderToStaticMarkup(createElement(GroceryScreen)))).toContain("|Pantry · 3 items|");
  });

  it("opens from both the Grocery screen and Settings", () => {
    const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replace(/\s+/g, " ");
    expect(read("screens/GroceryScreen.tsx")).toMatch(/onClick=\{\(\) => setPantrySheetOpen\(true\)\}.*pantrySheetOpen && !isWide && \( ?<PantrySheet/);
    expect(read("components/SettingsSheet.tsx")).toMatch(/title="Pantry".*onClick=\{\(\) => setPantryOpen\(true\)\}.*pantryOpen && <PantrySheet/);
  });
});
