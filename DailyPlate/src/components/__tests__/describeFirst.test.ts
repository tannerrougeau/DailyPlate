import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { AddMealSheet } from "@/components/AddMealSheet";
import { CookedWith } from "@/components/MealBuilder";
import { LogSomethingElseSheet } from "@/components/LogSomethingElseSheet";
import { SwapMealSheet } from "@/components/SwapMealSheet";
import { useAppStore } from "@/store/useAppStore";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { MealSlotId, PlannedMeal } from "@/types";
import { addedMealEntry } from "@/utils/addedMeal";
import type { FoodItem } from "@/utils/foodTypes";
import { createPlannedMeal } from "@/utils/recipeDisplay";

const egg: FoodItem = {
  id: "usda:1",
  source: "usda",
  sourceId: "1",
  name: "Egg, scrambled",
  servingLabel: "100 g",
  servingGrams: 100,
  calories: 150,
  protein: 10,
  carbs: 2,
  fat: 11,
  generic: true,
};

const sheet = (props: { openSlots?: MealSlotId[] }) =>
  renderToStaticMarkup(
    createElement(AddMealSheet, {
      dateKey: "2026-12-23",
      openSlots: props.openSlots ?? [],
      onLogSlot: () => {},
      onLogExtra: () => {},
      onClose: () => {},
    }),
  );
const lunch = createPlannedMeal("lunch", recipeLibrary.find((r) => r.mealSlots.includes("lunch"))!, { scale: 1 });
const swap = () =>
  renderToStaticMarkup(
    createElement(SwapMealSheet, { meal: lunch, dateKey: "2026-12-23", excludeRecipeIds: new Set<string>(), onLog: () => {}, onPick: () => {}, onClose: () => {} }),
  );
/** No planned meals left, so it goes straight to an extra meal. */
const addMeal = () => sheet({});

/** Every text is there, in this order. */
function expectOrder(html: string, texts: string[]) {
  const at = texts.map((t) => html.indexOf(t));
  texts.forEach((t, i) => expect(at[i], t).toBeGreaterThan(-1));
  expect(at).toEqual([...at].sort((a, b) => a - b));
}

const ORDER = ["<textarea", "Add these foods", "Scan</button>", "Enter from a label", "Recent foods"];
const SEARCH = "Search a food by name";

// The server render reads the store's initial state.
beforeEach(() => {
  useAppStore.getInitialState().myFoods = [egg];
});

describe("Item 64: Describe it comes first", () => {
  it("Swap: Describe it, then Scan, label and Recent foods, then the recipes, with no separate food search (Items 70, 76)", () => {
    expectOrder(swap(), ["Describe what you&#x27;re having", ...ORDER, "Pick a recipe", "Search all recipes and yours"]);
    expect(swap()).not.toContain(SEARCH);
    expect(swap()).toContain("Type a food to find it, or describe it all");
    expect(addMeal()).not.toContain("Type a food to find it");
  });

  it("Add meal: the same order, with no quick estimate (L9)", () => {
    expectOrder(addMeal(), [...ORDER, SEARCH]);
    for (const html of [addMeal(), sheet({ openSlots: ["lunch"] })]) expect(html).not.toMatch(/estimate/i);
  });

  it("the box is open, and Add these foods is the only filled button", () => {
    for (const html of [swap(), addMeal()]) {
      expect(html).not.toContain("Describe it instead");
      const filled = [...html.matchAll(/<button[^>]*bg-\[#2563EB\][^>]*>([^<]*)/g)].map((m) => m[1]);
      expect(filled).toEqual(["Add these foods"]);
    }
  });

  it("Add meal is ready to type; Swap isn't, so a phone's keyboard doesn't cover the recipes", () => {
    expect(addMeal()).toMatch(/<textarea[^>]*autofocus/i);
    expect(swap()).not.toMatch(/autofocus/i);
  });

  it("Swap has no Quick estimate", () => {
    expect(swap()).not.toMatch(/estimate/i);
  });

  it("Recent foods stay behind the button until it's tapped", () => {
    for (const html of [swap(), addMeal()]) {
      expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Recent foods<\/button>/);
      expect(html).not.toContain("+ Egg");
    }
  });

  it("no Recent foods button when there are none", () => {
    useAppStore.getInitialState().myFoods = [];
    expect(swap()).not.toContain("Recent foods");
  });

  it("Add meal asks which meal first, then shows Describe it", () => {
    const html = sheet({ openSlots: ["lunch"] });
    expect(html).toContain("Which meal was it?");
    expect(html).not.toContain("<textarea");
  });

  it("a bought meal opens on Describe it, with no quick estimate (F6)", () => {
    const meal: PlannedMeal = { slot: "lunch", recipe: recipeLibrary.find((r) => r.mealSlots.includes("lunch"))! } as PlannedMeal;
    const html = renderToStaticMarkup(
      createElement(LogSomethingElseSheet, { dateKey: "2026-12-23", meal, onClose: () => {}, onSave: () => {} }),
    );
    expect(html).toContain("<textarea");
    expect(html).not.toMatch(/Estimate<|Where&#x27;s it from/);
  });

  it("the menus that open the sheet no longer promise a quick estimate", () => {
    for (const f of ["MealActionsMenu.tsx", "TodayMealRow.tsx"]) {
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).not.toMatch(/quick estimate/i);
    }
  });

  it("\"Enter from a label\" shows once, and nothing asks about more than one serving (Item 66)", () => {
    for (const html of [swap(), addMeal()]) expect(html.split("Enter from a label")).toHaveLength(2);
    expect(readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8")).not.toMatch(/more than one serving|"I ate"/i);
  });

  it("describing again adds to the list and leaves the box empty and ready (S-017)", () => {
    const src = readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/async function addDescribed[\s\S]*?refineDescribed\(text, split\)[\s\S]*?addItems\(items[\s\S]*?: \[\.\.\.rs, \.\.\.placed\]/);
    expect(src).toContain('setText((t) => (t === text ? "" : t))');
  });

  it("a scan logs to the meal's place, or as an extra meal without one", () => {
    const scan = { dateKey: "2026-12-23", name: "", lines: [{ food: egg, servings: 1 }], made: 1, ate: 1, source: "scan" as const };
    expect(addedMealEntry({ ...scan, slot: "lunch" })).toMatchObject({ slot: "lunch", source: "scan" });
    expect(addedMealEntry(scan)).not.toHaveProperty("slot");
  });

  it("every sheet's scan adds to its list, which is hidden, not removed, meanwhile", () => {
    for (const f of ["AddMealSheet.tsx", "AddSnackSheet.tsx", "LogSomethingElseSheet.tsx", "SwapMealSheet.tsx"]) {
      const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
      const scan = src.slice(src.indexOf("<ScanPanel"), src.indexOf("/>", src.indexOf("onDone=")));
      expect(scan, f).toMatch(/onAdd=\{\(foods\) => \{\s*list\.current\?\.addScanned\(foods\);\s*setScanFile\(null\);/);
      expect(scan, f).not.toMatch(/onLog=|onClose/);
      expect(src, f).toMatch(/scanFile \? "hidden"/);
      expect(src, f).toMatch(/<MealBuilder\s+ref=\{list\}/);
    }
    expect(readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8")).toMatch(/function addScanned[\s\S]*?setRows\(\(rs\) => \[\.\.\.rs, /);
  });

  it("only Add meal compares a scan with the plan, and Yes logs the recipe as planned (L5)", () => {
    const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    for (const f of ["AddSnackSheet.tsx", "LogSomethingElseSheet.tsx", "SwapMealSheet.tsx"]) expect(read(f), f).not.toMatch(/plannedMeal=|onLogPlanned/);
    for (const f of ["TodayMealRow.tsx", "MealCard.tsx"]) expect(read(f), f).not.toMatch(/onLogPlanned|unloggedMeals/);
    expect(read("AddMealSheet.tsx")).toContain("plannedMealForScan(logSlot, unloggedMeals)");
    const panel = read("ScanPanel.tsx");
    expect(panel).toContain("Looks like your {mealDisplayName(meal)}. Log it as planned?");
    expect(panel).toContain("foodLogForServings(dateKey, meal, 1)");
    // Not handleAteSomethingElse, which would replace the planned meal and re-size the day.
    expect(read("../screens/TodayScreen.tsx")).toContain("onLogPlanned={(slot, entry) => handleLog(slot, entry, false)}");
  });

  it("Back during a scan closes the scan, not the sheet", () => {
    expect(readFileSync(new URL("../ScanPanel.tsx", import.meta.url), "utf8")).toContain("useOverlayBack(true, cancel);");
  });

  it("added foods show right under Describe it, above the smaller options, and scroll into view", () => {
    const src = readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8");
    expectOrder(src, [
      "<DescribeBox describe",
      'aria-label="Foods in this meal"',
      "{asksFat && <CookedWith",
      "{scan}",
      "<LabelEntry open={labelOpen}",
      '"Recent foods"}',
      "{otherWays?.(",
      "{!oneBox && <FoodSearchPanel key={searchKey}",
      // Item 67: always on screen, above the total and Log.
      'className="sticky bottom-0',
      "<MoreBox describe={describe} matches={matches} />",
      "kcal · {Math.round(total.protein)}",
    ]);
    expect(src).toMatch(/function addFood\([^)]*\) \{[^}]*setShow\(\[key, key\]\)/);
    // One list, shared by every sheet that adds foods to a meal.
    for (const f of ["AddMealSheet.tsx", "LogSomethingElseSheet.tsx", "SwapMealSheet.tsx"]) {
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).toContain("<MealBuilder");
    }
  });
});

describe("Item 82 (L9): Cooked with", () => {
  const row = (value: "none" | "tsp" | "tbsp") => renderToStaticMarkup(createElement(CookedWith, { value, onChange: () => {} }));

  it("is one row: None, 1 tsp or 1 tbsp of oil or butter", () => {
    expect(row("none").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")).toBe("|Cooked with:|None|1 tsp|1 tbsp|oil or butter|");
    expect(row("none")).toMatch(/aria-pressed="true"[^>]*>None</);
    expect(row("none").match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("starts at None, never holds up Log, and isn't shown for a restaurant", () => {
    const src = readFileSync(new URL("../MealBuilder.tsx", import.meta.url), "utf8");
    expect(src).toContain('useState<HomeOil>("none")');
    expect(src).toContain("const asksFat = !saidRestaurant && asksCookingFat(fatFoods(rows));");
    expect(src).not.toMatch(/cookingFat (!=|==) null/);
  });
});
