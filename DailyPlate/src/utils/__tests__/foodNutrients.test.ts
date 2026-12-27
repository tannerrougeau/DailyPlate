/** Item 74 (N1, P1): sodium, saturated fat, added sugar, fiber and the other nutrients reach the log, by source. */
import { describe, expect, it, vi } from "vitest";
import fixtures from "./__fixtures__/nutrients74.json";
import { commonFormItems, handleFoodSearchRequest, normalizeOff, normalizeUsda, usdaDetails } from "@/server/foodSources";
import { SCAN_RESULT_SCHEMA, validateScanResult } from "@/server/scan/schema";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { MealTrackingEntry, PlannedMeal } from "@/types";
import { addedMealEntry, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { dayNutrients } from "@/utils/dayNutrients";
import { fetchDetails, manualFood, needsNutrients, searchLocal, withNutrients } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { recipeFromEaten } from "@/utils/mealActions";
import { cookingFatLine, newLine, savedFood, scannedLine, sizedLine, toBase, withPortions } from "@/utils/mealBuilder";
import { foodLogForServings, foodLogFromRecipe } from "@/utils/mealTracking";
import { ESTIMATE_ITEMS, estimate, estimateEntry, itemParts } from "@/utils/quickEstimate";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { labelFood, labelForm } from "@/utils/scan/scanFlow";
import { commonSnackItems, recentSnacks, snackItemFood, snackItemFromRecipe, snackItemFromSaved, snackLogEntry } from "@/utils/snackItems";
import { toMicroUnit, usdaMicros } from "@/utils/usdaNutrients";

const DATE = "2026-12-27";
type Raw = Parameters<typeof normalizeUsda>[0];
type Detail = { foodNutrients: { nutrient: { id: number }; amount: number }[]; labelNutrients?: Record<string, { value: number }> };
const search = fixtures.search as unknown as Record<string, Raw>;
const detail = fixtures.detail as unknown as Record<string, Detail>;
const off = fixtures.off as unknown as Record<string, Parameters<typeof normalizeOff>[0]>;
const usda = (id: number) => (search[id] ? normalizeUsda(search[id])! : commonFormItems("salmon").find((f) => f.sourceId === String(id))!);
const portions = async (id: number) => (await usdaDetails(String(id), "KEY", (async () => Response.json(detail[id])) as unknown as typeof fetch)).portions;
/** The food logged the way the meal builder does it. */
async function logFood(id: number, amount: number, unit: string): Promise<MealTrackingEntry> {
  const f = usda(id);
  let line = newLine("k", f, { amount, unit });
  if (line.loading) line = withPortions(line, await portions(id));
  return logLines([sizedLine({ ...line, amount: String(amount), unit })!]);
}
const logLines = (lines: AddedLine[]) => addedMealEntry({ dateKey: DATE, name: "", lines, made: 1, ate: 1 });
const day = (snackLogs: MealTrackingEntry[], extra: Partial<Parameters<typeof dayNutrients>[0]> = {}) => {
  const rows = dayNutrients({ meals: [], tracking: undefined, snackLogs, targets: { calories: 2000, protein: 125, carbs: 200, fat: 67 }, age: 35, sex: "male", ...extra });
  return (id: string) => rows.find((r) => r.id === id)!;
};

describe("spot check: the logged amount is USDA's value for the same FDC ID", () => {
  it.each<[string, number, number, string, number]>([
    ["pepperoni pizza, 1 slice of a medium pizza", 2708640, 1, "piece, medium pizza", 88],
    ["2% milk, 1 cup", 2705386, 1, "cup", 244],
    ["2 scrambled eggs", 2707205, 2, "egg", 100],
    ["4 oz cooked salmon", 175168, 4, "oz", 113.398],
    ["olive oil, 1 tbsp", 2710186, 1, "tbsp", 14],
    ["cooked white rice, 1 cup", 2708408, 1, "cup, cooked", 158],
    ["Kodiak Power Waffles, 1 serving", 2190191, 1, "serving", 76],
    ["Chobani plain nonfat, 1 container", 2652626, 1, "serving", 150],
    ["RXBAR, 1 bar", 2653556, 1, "serving", 52],
  ])("%s", async (_, id, amount, unit, grams) => {
    const e = await logFood(id, amount, unit);
    const of = (n: number) => (detail[id]!.foodNutrients.find((r) => r.nutrient.id === n)!.amount * grams) / 100;
    expect(Math.abs(e.calories! - of(1008))).toBeLessThanOrEqual(1);
    expect(Math.abs(e.protein! - of(1003))).toBeLessThanOrEqual(0.6);
    expect(e.micros!.sodium!).toBeCloseTo(of(1093), 0);
    expect(e.micros!.saturatedFat!).toBeCloseTo(of(1258), 1);
    const label = detail[id]!.labelNutrients;
    if (label) {
      expect(Math.abs(e.micros!.sodium! - label.sodium!.value)).toBeLessThan(1);
      expect(e.micros!.saturatedFat!).toBeCloseTo(label.saturatedFat!.value, 1);
      expect(e.micros!.addedSugar!).toBeCloseTo(label.addedSugar!.value, 1);
    }
  });
});

describe("USDA", () => {
  const rows = (...r: [number, number][]) => r.map(([nutrientId, value]) => ({ nutrientId, value }));
  it("units: vitamin D from IU at 40 per mcg; vitamin A only as RAE; folate as DFE first", () => {
    expect(usdaMicros(rows([1110, 526])).micros.vitaminD).toBeCloseTo(13.15);
    expect(usdaMicros(rows([1110, 999], [1114, 2])).micros.vitaminD).toBe(2);
    expect(usdaMicros(rows([1104, 500])).micros).not.toHaveProperty("vitaminA");
    expect(usdaMicros(rows([1104, 500], [1106, 30])).micros.vitaminA).toBe(30);
    expect(usdaMicros(rows([1177, 50], [1190, 80])).micros.folate).toBe(80);
  });
  it("search results and detail records give the same nutrients", () => {
    for (const [id, food] of Object.entries(search)) {
      const a = usdaMicros(food.foodNutrients).micros;
      const b = usdaMicros(detail[id]!.foodNutrients).micros;
      for (const k of Object.keys(b) as (keyof typeof b)[]) expect(a[k]!, `${id} ${k}`).toBeCloseTo(b[k]!, 1);
    }
  });
  it("not reported is left out; a food with no sugar has no added sugar", () => {
    const f = normalizeUsda({ fdcId: 1, description: "X", dataType: "SR Legacy", foodNutrients: rows([1008, 100], [1003, 5], [1093, 0]) })!;
    expect(f.micros).toEqual({ sodium: 0 });
    expect(f.fiber).toBeUndefined();
    expect(usda(2710186).micros!.addedSugar).toBe(0);
    expect(usda(2708640).micros).not.toHaveProperty("addedSugar");
  });
  it("every common prepared form has sodium and saturated fat", () => {
    for (const q of ["eggs", "salmon", "rice", "pepperoni pizza", "pasta", "chicken"]) {
      for (const f of commonFormItems(q)) expect([f.name, f.micros!.sodium != null, f.micros!.saturatedFat != null]).toEqual([f.name, true, true]);
    }
  });
});

describe("Open Food Facts", () => {
  it("per serving, from grams: the RXBAR label", () => {
    const f = normalizeOff(off["0857777004232"]!)!;
    expect(f).toMatchObject({ servingGrams: 52, fiber: 5, micros: { sodium: 190, saturatedFat: 2, calcium: 20, vitaminB12: 0.03 } });
  });
  const p = (nutriments: Record<string, number>, extra = {}) =>
    normalizeOff({ code: "1", product_name: "X", nutriments: { "energy-kcal_100g": 200, proteins_100g: 5, ...nutriments }, ...extra })!;
  it("sodium is salt ÷ 2.5 when only salt is given", () => {
    expect(p({ salt_100g: 1 }).micros!.sodium).toBe(400);
    expect(p({ salt_100g: 1, sodium_100g: 0.39 }).micros!.sodium).toBe(390);
  });
  it("per-100 g values are sized to the serving; without the serving's weight they aren't used", () => {
    expect(p({ salt_100g: 1, fiber_100g: 10, "saturated-fat_100g": 4 }, { serving_quantity: 50, serving_size: "50 g" })).toMatchObject({ calories: 100, fiber: 5, micros: { sodium: 200, saturatedFat: 2 } });
    const noWeight = p({ "energy-kcal_serving": 90, proteins_serving: 2, salt_100g: 1 }, { serving_size: "1 bar" });
    expect(noWeight.calories).toBe(90);
    expect(noWeight.micros).toEqual({});
  });
  it("vitamin A is left out (not marked as RAE), and what's missing stays missing", () => {
    expect(p({ "vitamin-a_100g": 0.0003 }).micros).toEqual({});
  });
});

describe("labels", () => {
  const raw = {
    type: "label", confidence: 0.9, plannedMeal: null, items: [], multipleLabels: false, barcode: null, suggestions: [],
    label: {
      productName: "Bar", servingSize: { text: "1 bar (40 g)", grams: 40 }, servingsPerContainer: 6, calories: 190, protein: 4, carbs: 29, fat: 7, fiber: 2, sodiumMg: 140,
      otherNutrients: [
        { nutrient: "saturatedFat", amount: 1.5, unit: "g" }, { nutrient: "AddedSugar", amount: 8, unit: "g" }, { nutrient: "vitaminD", amount: 80, unit: "IU" },
        { nutrient: "iron", amount: 1.1, unit: "mg" }, { nutrient: "vitaminA", amount: 500, unit: "IU" }, { nutrient: "zinc", amount: "x", unit: "mg" },
      ],
    },
  };
  it("a scanned label's saturated fat, added sugar and minerals are logged for the servings eaten", () => {
    const label = validateScanResult(raw)!.label!;
    expect(label.micros).toEqual({ saturatedFat: 1.5, addedSugar: 8, vitaminD: 2, iron: 1.1 });
    const e = logLines([sizedLine(scannedLine("k", { food: labelFood(labelForm(label, DATE))!, servings: 2 }))!]);
    expect(e.micros).toEqual({ saturatedFat: 3, addedSugar: 16, vitaminD: 4, iron: 2.2, sodium: 280 });
    expect(e.microGaps).toBeUndefined();
  });
  it("a cleared field is unknown, not 0", () => {
    const form = labelForm(validateScanResult(raw)!.label!, DATE);
    expect(labelFood({ ...form, micros: { ...form.micros, addedSugar: "" }, sodiumMg: "" })!.micros).toEqual({ saturatedFat: 1.5, vitaminD: 2, iron: 1.1 });
  });
  it("the scan schema stays within 16 nullable fields, the API's limit for strict tools", () => {
    let unions = 0;
    const walk = (n: unknown) => {
      if (!n || typeof n !== "object") return;
      if ("anyOf" in n || Array.isArray((n as { type?: unknown }).type)) unions++;
      Object.values(n).forEach(walk);
    };
    walk(SCAN_RESULT_SCHEMA);
    expect(unions).toBeLessThanOrEqual(16);
  });
  it("typed from a label", () => {
    const f = manualFood({ name: "Soup", servingLabel: "1 can", calories: 200, protein: 8, fiber: 3, micros: { sodium: 890, saturatedFat: 1 } });
    expect(logLines([{ food: f, servings: 0.5 }])).toMatchObject({ micros: { sodium: 445, saturatedFat: 0.5 } });
  });
  it("units", () => {
    expect([toMicroUnit("vitaminD", 400, "IU"), toMicroUnit("vitaminA", 400, "IU"), toMicroUnit("sodium", 0.5, "g"), toMicroUnit("saturatedFat", 500, "mg"), toMicroUnit("folate", 0.2, "mg")]).toEqual([10, null, 500, 0.5, 200]);
  });
});

describe("quick estimates", () => {
  it("every item reports sodium and saturated fat, and a combo's parts add up", () => {
    for (const i of ESTIMATE_ITEMS) {
      const parts = itemParts(i, 1);
      for (const p of parts) expect([i.id, p.micros.sodium != null, p.micros.saturatedFat != null]).toEqual([i.id, true, true]);
      expect(parts.reduce((a, p) => a + p.kcal, 0)).toBeCloseTo((i.per100g.calories * i.portion.grams) / 100, 5);
      if (i.parts) expect(i.parts.reduce((a, p) => a + p.portion.grams * p.times, 0)).toBeCloseTo(i.portion.grams, 0);
    }
  });
  it("amount, size, side and oil all count", () => {
    const e = (extra = {}) => estimateEntry(DATE, "lunch", estimate({ place: "home", main: { id: "hamburger", times: 1 }, size: "regular", sides: [], sauces: [], homeOil: "none", ...extra })!);
    expect(e().micros!.sodium).toBeGreaterThan(200);
    expect(e({ main: { id: "hamburger", times: 2 }, size: "large" }).micros!.sodium! / e().micros!.sodium!).toBeCloseTo(3, 3);
    expect(e({ homeOil: "tbsp" }).micros!.saturatedFat! - e().micros!.saturatedFat!).toBeCloseTo(1.86, 1);
  });
});

describe("recipes and planned meals", () => {
  it("Ate it: Greek Chicken Bowl keeps the plan's nutrients in the log", () => {
    const m = createPlannedMeal("lunch", recipeLibrary.find((r) => r.name.startsWith("Greek Chicken Bowl"))!);
    const planned = day([], { meals: [m] });
    const entry = foodLogForServings(DATE, m, 1);
    const logged = day([], { meals: [m], tracking: { lunch: entry } });
    for (const id of ["sodium", "saturatedFat", "addedSugar", "fiber", "iron"]) expect(logged(id).logged, id).toBeCloseTo(planned(id).planned, 0);
    expect(entry.micros!.sodium).toBeCloseTo(318.8, 0);
    expect(foodLogForServings(DATE, m, 0)).not.toHaveProperty("micros");
  });
  it("a recipe built from searched foods keeps them, logged or planned, per serving", async () => {
    const pizza = { food: usda(2708640), servings: 1 };
    const recipe = recipeFromAddedMeal({ name: "Pizza bake", slot: "dinner", lines: [pizza, pizza], made: 4, nextNumber: 1 });
    expect(recipe.micros!.sodium).toBeCloseTo(310);
    expect(foodLogFromRecipe(DATE, "dinner", recipe).micros!.sodium).toBeCloseTo(310);
    expect(snackLogEntry(DATE, snackItemFromRecipe(recipe), 2).micros!.sodium).toBeCloseTo(620);
    const m: PlannedMeal = { slot: "dinner", recipe, scale: 1, beverageId: "milk" };
    expect(day([], { meals: [m] })("sodium").planned).toBeGreaterThan(310 + 80);
    expect(day([], { meals: [m] })("sodium").partial).toBe(false);
  });
  it("something eaten instead keeps them when its amount is changed", () => {
    const entry = { ...logLines([{ food: usda(2708640), servings: 1 }]), slot: "lunch" as const };
    const m: PlannedMeal = { slot: "lunch", recipe: recipeFromEaten(entry, "lunch"), scale: 1, beverageId: "water" };
    expect(day([], { meals: [m], tracking: { lunch: entry } })("sodium").logged).toBeCloseTo(620);
    expect(day([], { meals: [m], tracking: { lunch: foodLogForServings(DATE, m, 0.5) } })("sodium").logged).toBeCloseTo(310);
  });
  it("cooking fat added to a meal has its saturated fat", () => {
    expect(logLines([cookingFatLine("tbsp")!]).micros!.saturatedFat).toBeCloseTo(1.86, 1);
  });
});

describe("saved and recent foods", () => {
  it("a food saved with its amount gives the same nutrients next time", async () => {
    const line = withPortions(newLine("k", usda(2708640), { amount: 2, unit: "piece, medium pizza" }), await portions(2708640));
    const saved = savedFood(line)!;
    expect(saved.micros!.sodium).toBeCloseTo(620 * 0.88, 0);
    expect(toBase(saved).micros).toEqual(usda(2708640).micros);
    expect(needsNutrients(saved)).toBe(false);
  });
  it("one saved without nutrients gets them from its source ID", async () => {
    const { micros: _m, fiber: _f, per100g: _p, ...old } = savedFood(withPortions(newLine("k", usda(2708640), { amount: 1, unit: "piece, medium pizza" }), await portions(2708640)))!;
    const line = newLine("k", old as FoodItem);
    expect(needsNutrients(line.food)).toBe(true);
    const fetchImpl = vi.fn(async (url: string | URL) => handleFoodSearchRequest(`https://x${url}`, "KEY", (async () => Response.json(detail[2708640])) as unknown as typeof fetch));
    const details = await fetchDetails(line.food, { fetchImpl: fetchImpl as unknown as typeof fetch, cache: null });
    expect(withNutrients(line.food, details)).toMatchObject({ fiber: 2.3, micros: { sodium: 620, saturatedFat: 5.09 } });
  });
  it("an Open Food Facts food by its code, and a branded one at its serving", async () => {
    const strip = ({ micros: _m, fiber: _f, ...f }: FoodItem) => f as FoodItem;
    const server = (body: unknown) => (async (url: string | URL) => handleFoodSearchRequest(`https://x${url}`, "KEY", (async () => Response.json(body)) as unknown as typeof fetch)) as unknown as typeof fetch;
    const bar = strip(normalizeOff(off["0857777004232"]!)!);
    expect(withNutrients(bar, await fetchDetails(bar, { cache: null, fetchImpl: server({ status: 1, product: off["0857777004232"] }) })).micros!.sodium).toBe(190);
    const waffles = strip(usda(2190191));
    expect(withNutrients(waffles, await fetchDetails(waffles, { cache: null, fetchImpl: server(detail[2190191]) })).micros!.sodium).toBeCloseTo(310, 0);
  });
  it("when the source can't be reached, the food stays partial data", async () => {
    const { micros: _m, ...old } = usda(2190191);
    const details = await fetchDetails(old, { cache: null, fetchImpl: (async () => new Response("", { status: 502 })) as unknown as typeof fetch });
    expect(withNutrients(old, details).micros).toBeUndefined();
    expect(day([logLines([{ food: old, servings: 1 }])])("sodium")).toMatchObject({ partial: true, status: null });
  });
  it("snack items, and a recent snack logged again or found by search", () => {
    const milk = commonSnackItems().find((s) => s.key === "common:milk")!;
    const e = snackLogEntry(DATE, milk, 2);
    expect(e.micros!.sodium).toBeGreaterThan(150);
    const [recent] = recentSnacks({ [DATE]: [e] });
    expect(recent!.micros!.sodium).toBeCloseTo(e.micros!.sodium! / 2, 3);
    expect(snackItemFood(recent!).micros).toEqual(recent!.micros);
    expect(searchLocal("milk", [], [recent!])[0]!.micros).toEqual(recent!.micros);
  });
  it("a snack typed in with only calories and protein is unknown, not 0", () => {
    const e = snackLogEntry(DATE, snackItemFromSaved({ id: "1", name: "Cookie", calories: 200, protein: 2 }), 1);
    expect(day([e])("sodium")).toMatchObject({ logged: 0, partial: true, status: null });
    expect(day([e])("fiber").partial).toBe(true);
  });
});

describe("partial data", () => {
  it("only the calories of the food that doesn't report a nutrient are missing", () => {
    const typed = manualFood({ name: "Dip", servingLabel: "", calories: 100, protein: 1 });
    const e = logLines([{ food: usda(2708640), servings: 1 }, { food: typed, servings: 1 }]);
    expect(e.microGaps).toMatchObject({ sodium: 100, fiber: 100 });
    expect(day([e])("sodium")).toMatchObject({ partial: true, logged: 620 });
    expect(day([e])("sodium").coverage).toBeCloseTo(282 / 382, 2);
    expect(day([e])("fiber").coverage).toBeCloseTo(282 / 382, 2);
    const [recent] = recentSnacks({ [DATE]: [e] });
    expect(logLines([{ food: snackItemFood(recent!), servings: 2 }]).microGaps).toMatchObject({ sodium: 200 });
  });
});
