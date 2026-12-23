import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { AddSnackSheet } from "@/components/AddSnackSheet";
import { useAppStore } from "@/store/useAppStore";
import { addedMealEntry } from "@/utils/addedMeal";
import { newLine, sizedLine } from "@/utils/mealBuilder";
import { commonSnackItems, recentSnacks, snackItemFood, snackItemFromSaved, snackLogEntry } from "@/utils/snackItems";

const sheet = () =>
  renderToStaticMarkup(createElement(AddSnackSheet, { dateKey: "2026-12-23", remaining: { calories: 500, protein: 40 }, onClose: () => {}, onLogged: () => {} }));
const saved = { id: "s1", name: "My bar", calories: 210, protein: 20 };

// The server render reads the store's initial state.
beforeEach(() => {
  const s = useAppStore.getInitialState();
  s.savedSnacks = [saved];
  s.snackLogs = { "2026-12-22": [snackLogEntry("2026-12-22", snackItemFromSaved({ ...saved, name: "Trail mix" }), 1)] };
});

describe("Item 67: Add snack (L2)", () => {
  it("Describe it and Scan first, then the tap-to-open lists, recipes, custom entry and search", () => {
    const html = sheet();
    const order = ["<textarea", "Add these foods", "Scan</button>", ">Recent</button>", ">Saved</button>", ">Common items</button>", ">Snack recipes</button>", ">Custom entry</button>", "Search a food by name"];
    const at = order.map((t) => html.indexOf(t));
    order.forEach((t, i) => expect(at[i], t).toBeGreaterThan(-1));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html).toMatch(/<textarea[^>]*autofocus/i);
  });

  it("the lists stay closed until tapped, and only Describe it is a filled button", () => {
    const html = sheet();
    for (const hidden of ["My bar", "Trail mix", "String cheese", "Save for reuse", "Recent foods"]) expect(html).not.toContain(hidden);
    expect(html.match(/aria-expanded="false"/g)!.length).toBeGreaterThanOrEqual(5);
    expect([...html.matchAll(/<button[^>]*bg-\[#2563EB\][^>]*>([^<]*)/g)].map((m) => m[1])).toEqual(["Add these foods"]);
  });

  it("no Recent or Saved button when there's nothing in them", () => {
    const s = useAppStore.getInitialState();
    s.savedSnacks = [];
    s.snackLogs = {};
    const html = sheet();
    expect(html).not.toContain(">Recent</button>");
    expect(html).not.toContain(">Saved</button>");
    expect(html).toContain(">Common items</button>");
  });

  it("an item added to a list keeps its calories, and the list logs as one snack that shows in Recent", () => {
    const items = [commonSnackItems().find((i) => i.name === "Banana")!, snackItemFromSaved(saved)];
    const lines = items.map((i) => sizedLine(newLine(i.key, snackItemFood(i)))!);
    lines.forEach((l, i) => expect(l.food.calories * l.servings).toBeCloseTo(items[i]!.nutrition.calories, 5));
    const entry = addedMealEntry({ dateKey: "2026-12-23", slot: "snack", name: "Banana + My bar", lines, made: 1, ate: 1 });
    expect(entry).toMatchObject({ slot: "snack", status: "custom", portionMultiplier: 1 });
    expect(entry.calories).toBe(Math.round(items[0]!.nutrition.calories + 210));
    expect(recentSnacks({ "2026-12-23": [entry] })[0]).toMatchObject({ name: "Banana + My bar", nutrition: { calories: entry.calories } });
  });
});
