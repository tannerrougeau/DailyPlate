import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DayDetailsSheet, MealNutrients } from "@/components/DayDetailsSheet";
import ingredients from "@/data/ingredients.json";
import nutrients from "@/data/nutrients.json";
import estimates from "@/data/quickEstimates.json";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import { mealFoodParts } from "@/utils/mealNutrients";
import { dayDetails, dayNutrients, mealAmountText, nutrientNumbers, nutrientStatus, partialText, type NutrientRow } from "@/utils/dayNutrients";
import { mealFoodNutrition } from "@/utils/mealPortions";
import { foodLogForServings, foodLogFromRecipe, sumTrackedMacros } from "@/utils/mealTracking";
import { recipeFromEaten } from "@/utils/mealActions";
import { MICROS, nutrientLimit, vitaminMineralTarget } from "@/utils/nutrientTargets";
import { createPlannedMeal } from "@/utils/recipeDisplay";

const DATE = "2026-12-24";
const targets = { calories: 2000, protein: 125, carbs: 200, fat: 67 };
const food = (name: string, quantity: number, unit: string) => ({ name, quantity, unit, category: "Pantry" as const });
const recipe = (id: string, list: Recipe["ingredients"], extra: Partial<Recipe> = {}): Recipe => ({
  id, number: 1, name: id, cuisine: "x", tags: [], mealSlots: ["lunch"], calories: 0, protein: 0, carbs: 0, fat: 0,
  prepMinutes: 1, cookMinutes: 1, ingredients: list, instructions: [], ...extra,
});
const banana = recipe("bananas", [food("Banana", 236, "g")]);
const meal = (r: Recipe, extra: Partial<PlannedMeal> = {}): PlannedMeal => ({ slot: "lunch", recipe: r, scale: 1, beverageId: "water", ...extra });
const custom = (extra: Partial<MealTrackingEntry> = {}): MealTrackingEntry => ({
  status: "custom", note: "Sushi", loggedAt: "x", source: "manual", portionMultiplier: 1,
  calories: 500, protein: 20, carbs: 60, fat: 15, fiber: 0, ...extra,
});
const day = (input: Partial<Parameters<typeof dayNutrients>[0]>) => {
  const rows = dayNutrients({ meals: [], tracking: undefined, snackLogs: [], targets, age: 35, sex: "female", ...input });
  return (id: NutrientRow["id"]) => rows.find((r) => r.id === id)!;
};

describe("N1: targets", () => {
  it("RDA or AI by age and sex, at each band's edges", () => {
    const t = vitaminMineralTarget;
    expect([13, 14, 18, 19, 30, 31, 50, 51, 70, 71].map((a) => t("magnesium", a, "male"))).toEqual([240, 410, 410, 400, 400, 420, 420, 420, 420, 420]);
    expect([13, 14, 19, 50, 51, 71].map((a) => t("iron", a, "female"))).toEqual([8, 15, 18, 18, 8, 8]);
    expect([13, 18, 50, 51, 71].map((a) => t("calcium", a, "female"))).toEqual([1300, 1300, 1000, 1200, 1200]);
    expect([t("potassium", 35, "male"), t("potassium", 35, "female")]).toEqual([3400, 2600]);
    expect([t("vitaminD", 70, "male"), t("vitaminD", 71, "male")]).toEqual([15, 20]);
  });
  it("sex not given: the higher of the two", () => {
    expect(vitaminMineralTarget("iron", 35, "unspecified")).toBe(18);
    expect(vitaminMineralTarget("vitaminC", 35, "unspecified")).toBe(90);
  });
  it("limits: sodium by age, and 10% of calories", () => {
    expect([nutrientLimit("sodium", 13, 2000), nutrientLimit("sodium", 14, 2000)]).toEqual([1800, 2300]);
    expect(nutrientLimit("saturatedFat", 35, 2000)).toBeCloseTo(22.2, 1);
    expect(nutrientLimit("addedSugar", 35, 2000)).toBe(50);
  });
});

describe("N1: USDA data (P1)", () => {
  const data = nutrients as Record<string, Record<string, number>>;
  it("every ingredient and quick estimate with a USDA number has an entry", () => {
    const ids = [...ingredients, ...estimates].flatMap((f) => {
      const x = f as { fdcId?: number | null; parts?: { fdcId: number }[] };
      return [x.fdcId, ...(x.parts ?? []).map((p) => p.fdcId)];
    });
    expect(ids.filter((id) => id != null && !data[String(id)])).toEqual([]);
  });
  it("only known nutrients, never negative", () => {
    const known = new Set<string>(MICROS.map((m) => m.id));
    for (const row of Object.values(data)) for (const [k, v] of Object.entries(row)) expect(known.has(k) && v >= 0).toBe(true);
  });
  it("known foods: banana potassium, 2% milk calcium; sugar is all added, fruit has none", () => {
    expect(data["173944"]!.potassium).toBe(358);
    expect(data["171267"]!.calcium).toBeGreaterThan(110);
    expect(data["173944"]!.addedSugar).toBe(0);
    expect(data["168833"]!.addedSugar).toBeGreaterThan(90);
  });
  it("a food USDA doesn't report is left out, not 0: bread's added sugar", () => {
    expect(data["172688"]).not.toHaveProperty("addedSugar");
  });
});

describe("N1: logged so far and still planned", () => {
  it("a planned meal is all planned; once logged it's all so far", () => {
    const m = meal(banana);
    const a = day({ meals: [m] })("potassium");
    expect(a.logged).toBe(0);
    expect(a.planned).toBeGreaterThan(800);
    const b = day({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 1) } })("potassium");
    expect(b.logged).toBeCloseTo(a.planned);
    expect(b.planned).toBe(0);
  });
  it("half counts half with nothing more planned; skipped counts 0", () => {
    const m = meal(banana);
    const full = day({ meals: [m] })("potassium").planned;
    const half = day({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0.5) } })("potassium");
    expect([half.logged / full, half.planned]).toEqual([0.5, 0]);
    const skipped = day({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0) } })("potassium");
    expect([skipped.logged, skipped.planned, skipped.partial]).toEqual([0, 0, false]);
  });
  it("sides, additions and drinks count; the drink isn't halved with the meal", () => {
    const base = day({ meals: [meal(banana)] })("calcium").planned;
    const milk = day({ meals: [meal(banana, { beverageId: "milk" })] })("calcium").planned - base;
    expect(milk).toBeGreaterThan(250);
    expect(day({ meals: [meal(banana, { sides: [food("Milk (2%)", 1, "cup")] })] })("calcium").planned - base).toBeCloseTo(milk, -1);
    expect(day({ meals: [meal(banana, { additions: [food("Milk (2%)", 1, "cup")] })] })("calcium").planned - base).toBeCloseTo(milk, -1);
    const m = meal(banana, { beverageId: "milk" });
    expect(day({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0.5) } })("calcium").logged).toBeCloseTo(base / 2 + milk);
  });
  it("calories, macros and fiber match the progress card", () => {
    const meals = recipeLibrary.slice(0, 3).map((r, i) => createPlannedMeal((["breakfast", "lunch", "dinner"] as const)[i]!, r));
    const tracking = { breakfast: foodLogForServings(DATE, meals[0]!, 1), lunch: custom({ slot: "lunch" }) };
    const snackLogs = [custom({ calories: 150 })];
    const get = day({ meals, tracking, snackLogs });
    const { eaten } = sumTrackedMacros(meals, tracking, snackLogs);
    for (const id of ["calories", "protein", "carbs", "fat", "fiber"] as const) expect(get(id).logged).toBeCloseTo(eaten[id]!);
  });
  it("low-sodium soy sauce doesn't get regular soy sauce's sodium", () => {
    const na = (name: string) => day({ meals: [meal(recipe("soy", [food(name, 100, "g")]))] })("sodium").planned;
    expect(na("Soy sauce")).toBeGreaterThan(5400);
    expect(na("Soy sauce (low-sodium)")).toBe(3598);
  });
  it("every library recipe's parts add up to the calories on its card", () => {
    for (const r of recipeLibrary) {
      const m = createPlannedMeal(r.mealSlots[0]!, r);
      const sum = mealFoodParts(m).reduce((a, p) => a + p.kcal, 0);
      if (!r.tags.includes("packaged") && r.ingredients.length > 0) expect(Math.abs(sum - mealFoodNutrition(m).calories), r.name).toBeLessThan(2);
    }
  });
  it("another recipe eaten instead uses that recipe's nutrients", () => {
    const entry = foodLogFromRecipe(DATE, "lunch", banana);
    const get = day({ meals: [meal(recipe("eggs", [food("Eggs", 2, "large")]))], tracking: { lunch: entry }, findRecipe: (id) => (id === "bananas" ? banana : undefined) });
    expect(get("potassium").logged).toBeGreaterThan(800);
    expect(get("potassium").partial).toBe(false);
  });
});

describe("N1: missing data is partial, never 0", () => {
  it("a described meal reports only its totals", () => {
    const m = meal(banana, { slot: "dinner" });
    const get = day({ meals: [m], snackLogs: [custom()] });
    const r = get("potassium");
    expect(r.partial).toBe(true);
    expect(r.coverage).toBeCloseTo(210 / 710, 1);
    expect(r.status).toBeNull();
    expect(partialText(r)).toMatch(/^partial data, covers about (29|30)% of the day's calories$/);
    expect([get("sodium").status, get("fiber").partial, get("calories").partial]).toEqual([null, true, false]);
  });
  it("with nothing reported it says so instead of 0", () => {
    const r = day({ snackLogs: [custom()] })("iron");
    expect(nutrientNumbers(r)).toBe("Not reported · 18 mg target");
  });
  it("a bought meal counts its calorie target and reports nothing", () => {
    const get = day({ meals: [meal(banana)], isBought: () => true });
    expect(get("calories").planned).toBeGreaterThan(0);
    expect([get("potassium").planned, get("potassium").coverage]).toEqual([0, 0]);
  });
  it("a recipe with an unknown ingredient is partial for the calories it can't explain", () => {
    const mixed = recipe("mixed", [food("Banana", 118, "g"), food("Mystery paste", 1, "serving")], { calories: 400 });
    const r = day({ meals: [meal(mixed)] })("potassium");
    expect(r.planned).toBeGreaterThan(400);
    expect(r.coverage).toBeCloseTo(105 / 400, 1);
  });
  it("a diet drink doesn't make the day partial, and an empty day isn't partial", () => {
    expect(day({ meals: [meal(banana, { beverageId: "diet" })] })("iron").partial).toBe(false);
    expect(day({})("iron")).toMatchObject({ partial: false, status: "below" });
  });
});

describe("N1, P6: wording", () => {
  it("below under 90%, near to 110%, above past it", () => {
    expect([89.9, 90, 110, 110.1].map((n) => nutrientStatus(n, 100, false, false))).toEqual(["below", "near", "near", "above"]);
    expect([100, 100.1].map((n) => nutrientStatus(n, 100, true, false))).toEqual(["under the limit", "over the limit"]);
  });
  it("partial data never says below, near or under, but can say above or over", () => {
    expect([50, 100, 120].map((n) => nutrientStatus(n, 100, false, true))).toEqual([null, null, "above"]);
    expect([50, 120].map((n) => nutrientStatus(n, 100, true, true))).toEqual([null, "over the limit"]);
  });
  it("the numbers", () => {
    const r = { id: "iron", label: "Iron", unit: "mg", logged: 6, planned: 9.04, target: 18, limit: false, coverage: 1, partial: false, status: "below" } as NutrientRow;
    expect(nutrientNumbers(r)).toBe("6 mg so far + 9 planned · 18 mg target");
    expect(nutrientNumbers({ ...r, id: "sodium", logged: 2345.6, planned: 0, target: 2300, limit: true })).toBe("2,346 mg so far · 2,300 mg limit");
  });
  it("the sheet shows all 20 rows, with no judging words or red and green", () => {
    const details = dayDetails({ meals: [meal(banana)], tracking: undefined, snackLogs: [custom()], targets, age: 35, sex: "unspecified" });
    const html = renderToStaticMarkup(createElement(DayDetailsSheet, { ...details, sex: "unspecified", onClose: () => {} }));
    expect(html.match(/<li/g)).toHaveLength(20);
    expect(html).toContain("higher target is used");
    expect(html).not.toMatch(/\b(good|bad|poor|great|too much|too little|healthy)\b|(red|green|emerald|rose|amber)-\d/i);
  });
});

describe("N1, Item 77: each meal, planned and eaten", () => {
  const eggs = recipe("eggs", [food("Eggs", 2, "large")]);
  const of = (input: Partial<Parameters<typeof dayDetails>[0]>) => dayDetails({ meals: [], tracking: undefined, snackLogs: [], targets, age: 35, sex: "female", ...input });
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("planned until it's logged, then eaten next to planned", () => {
    const m = meal(banana);
    const before = of({ meals: [m] }).meals[0]!;
    expect(before).toMatchObject({ label: "Lunch", state: "planned", eaten: null });
    const after = of({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0.5) } }).meals[0]!;
    expect(after.state).toBe("eaten");
    expect(after.planned).toEqual(before.planned);
    expect(after.eaten!.potassium.amount! / after.planned!.potassium.amount!).toBeCloseTo(0.5);
    const skipped = of({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0) } }).meals[0]!;
    expect(skipped).toMatchObject({ state: "skipped", eaten: null, planned: before.planned });
  });

  it("the meals add up to the day's totals: eaten when logged, planned otherwise", () => {
    const meals = [meal(eggs, { slot: "breakfast" }), meal(banana), meal(recipeLibrary[0]!, { slot: "dinner" })];
    const { meals: list, rows } = of({ meals, tracking: { breakfast: foodLogForServings(DATE, meals[0]!, 1.5) }, snackLogs: [custom({ slot: "snack" }), custom()] });
    expect(list.map((m) => m.label)).toEqual(["Breakfast", "Lunch", "Dinner", "Snack", "Extra meal"]);
    for (const r of rows) {
      const sum = list.reduce((a, m) => a + ((m.state === "eaten" ? m.eaten : m.planned)?.[r.id].amount ?? 0), 0);
      expect(sum, r.id).toBeCloseTo(r.logged + r.planned, 5);
    }
  });

  it("something else eaten: named, with the plan next to it while the plan still has it", () => {
    const other = of({ meals: [meal(banana)], tracking: { lunch: foodLogFromRecipe(DATE, "lunch", eggs) }, findRecipe: (id) => (id === "eggs" ? eggs : undefined) }).meals[0]!;
    expect(other).toMatchObject({ name: "eggs", insteadOf: "bananas", state: "eaten" });
    expect(other.planned!.potassium.amount).toBeGreaterThan(800);
    // Described in Swap before the plan kept the original (Item 78): it isn't shown as planned.
    const entry = custom({ slot: "lunch" });
    const swapped = of({ meals: [meal(recipeFromEaten(entry, "lunch"))], tracking: { lunch: entry } }).meals[0]!;
    expect(swapped).toMatchObject({ name: "Sushi", planned: null, state: "eaten" });
    expect(swapped.eaten!.calories.amount).toBe(500);
  });

  it("Item 78: described in Swap, the original plan is next to what was eaten and doesn't count in the day", () => {
    const entry = custom({ slot: "lunch" });
    const planned = meal(banana);
    const eaten = { ...meal(recipeFromEaten(entry, "lunch")), original: planned };
    const { meals: [m], rows } = of({ meals: [eaten], tracking: { lunch: entry } });
    expect(m).toMatchObject({ name: "Sushi", insteadOf: "bananas", state: "eaten" });
    expect(m!.planned).toEqual(of({ meals: [planned] }).meals[0]!.planned);
    expect(m!.eaten!.calories.amount).toBe(500);
    expect(rows.find((r) => r.id === "calories")).toMatchObject({ logged: 500, planned: 0 });
    const html = text(renderToStaticMarkup(createElement(MealNutrients, { meal: m!, rows })));
    expect(html).toContain("Sushi Instead of bananas");
    expect(html).toContain("Calories 209 kcal 500 kcal");
  });

  it("a nutrient nothing reports is a dash, some of it a +, never 0", () => {
    const sushi = of({ snackLogs: [custom()] }).meals[0]!;
    expect([mealAmountText("iron", "mg", sushi.eaten!.iron), mealAmountText("fiber", "g", sushi.eaten!.fiber), mealAmountText("iron", "mg", undefined)]).toEqual(["–", "–", "–"]);
    const mixed = of({ meals: [meal(recipe("mixed", [food("Banana", 118, "g"), food("Mystery paste", 1, "serving")], { calories: 400 }))] }).meals[0]!;
    expect(mealAmountText("potassium", "mg", mixed.planned!.potassium)).toMatch(/^\d+\+ mg$/);
  });

  it("the sheet lists the meals, then the day's totals; a meal opens to all 20 nutrients", () => {
    const m = meal(banana);
    const details = of({ meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 1) }, snackLogs: [custom()] });
    const html = text(renderToStaticMarkup(createElement(DayDetailsSheet, { ...details, sex: "female", onClose: () => {} })));
    const at = ["Meals", "Lunch bananas", "Planned Eaten", "Calories 209 kcal 209 kcal", "Extra meal Sushi", "totals", "So far", "Calories and macros", "Minerals"].map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    const open = renderToStaticMarkup(createElement(MealNutrients, { meal: details.meals[0]!, rows: details.rows, startOpen: true }));
    expect(open.match(/<tr/g)).toHaveLength(21);
    expect(text(open)).toMatch(/Potassium (\S+) mg \1 mg/);
  });
});
