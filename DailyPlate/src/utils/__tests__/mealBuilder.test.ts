import { describe, expect, it } from "vitest";
import { commonFormItems, normalizeUsda, rankAndDedupe, searchUsda, setOffRetryMs, tidyUsdaName } from "@/server/foodSources";
import type { DescribedFood } from "@/server/describe/types";
import type { DayMealTracking, PlannedMeal } from "@/types";
import { addedMealEntry, linesTotal, recipeFromAddedMeal, roleOfFood } from "@/utils/addedMeal";
import { addedFat } from "@/utils/restaurant";
import { describedMatch, describedOutcome, describedQueries, describedQuery, isPlainMatch, mergeResults, refineDescribed } from "@/utils/describeMatch";
import { queryKey } from "@/utils/foodWords";
import commonForms from "@/data/commonForms.json";
import { describeMeal } from "@/utils/describeClient";
import { applyPortion, manualFood } from "@/utils/foodSearch";
import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { groceryMealsForDay } from "@/utils/grocery";
import { mealFoodNutrition, mealPortionLines, sizeMealToTarget } from "@/utils/mealPortions";
import { foodLogFromRecipe, sumTrackedMacros } from "@/utils/mealTracking";
import { oilAllowance } from "@/utils/cookingOil";
import {
  asksCookingFat,
  isCookedMeatOrFish,
  changeUnit,
  cookingFatLine,
  mealName,
  newLine,
  OZ_GRAMS,
  recentFoods,
  resolveAmount,
  savedFood,
  sizedLine,
  toBase,
  unitOptions,
  withPortions,
  type BuilderLine,
  type WantedAmount,
} from "@/utils/mealBuilder";

/** Generic USDA food per 100 g. */
const usda = (fdcId: number, description: string, kcal: number, p: number, c: number, f: number, dataType = "Survey (FNDDS)") =>
  normalizeUsda({
    fdcId,
    description,
    dataType,
    foodNutrients: [
      { nutrientId: 1008, value: kcal },
      { nutrientId: 1003, value: p },
      { nutrientId: 1005, value: c },
      { nutrientId: 1004, value: f },
    ],
  })!;

const [scrambled] = commonFormItems("eggs") as [FoodItem];
const [salmon] = commonFormItems("salmon") as [FoodItem];
const [rice] = commonFormItems("rice") as [FoodItem];
const oil = usda(2710186, "Olive oil", 900, 0, 0, 100);
const toast = commonFormItems("toast")[0]!;
const banana = commonFormItems("banana")[0]!;

// Portions as USDA lists them (looked up Dec 21, 2026), in USDA's order.
const EGG: FoodPortion[] = [{ label: "1 egg", grams: 50 }, { label: "1 cup", grams: 135 }];
const SALMON: FoodPortion[] = [{ label: "0.5 fillet", grams: 178 }, { label: "3 oz", grams: 85 }];
const OIL: FoodPortion[] = [{ label: "1 cup", grams: 224 }, { label: "1 tablespoon", grams: 14 }];
const RICE: FoodPortion[] = [{ label: "1 cup, cooked", grams: 158 }];
const TOAST: FoodPortion[] = [
  { label: "1 cup", grams: 40 },
  { label: "1 cubic inch", grams: 3.9 },
  { label: "1 slice, snack-size", grams: 9 },
  { label: "1 medium or regular slice", grams: 25 },
];

const line = (food: FoodItem, portions: FoodPortion[], wanted: WantedAmount | null = null): BuilderLine => {
  const l = newLine("k", food, wanted);
  return l.loading ? withPortions(l, portions) : l;
};
const amountOf = (l: BuilderLine) => `${l.amount} ${l.unit}`;
const breakfast = () => [
  line(scrambled, EGG, { amount: 2, unit: null }),
  line(salmon, SALMON, { amount: 4, unit: "oz" }),
  line(oil, OIL, { amount: 1, unit: "tbsp" }),
];
const sizedAll = (ls: BuilderLine[]) => ls.map((l) => sizedLine(l)!);

describe("Item 57: ingredient list amounts", () => {
  it("starts with one sensible portion, not USDA's first one", () => {
    expect(amountOf(line(scrambled, EGG))).toBe("1 egg");
    expect(amountOf(line(salmon, SALMON))).toBe("1 fillet");
    expect(amountOf(line(oil, OIL))).toBe("1 tbsp");
    expect(amountOf(line(rice, RICE))).toBe("1 cup, cooked");
    expect(amountOf(line(toast, TOAST))).toBe("1 medium or regular slice");
    expect(amountOf(line(rice, []))).toBe("100 g");
  });

  it("4 oz is 4 weighed ounces, not USDA's 'oz yields'; g and oz are always there", () => {
    expect(unitOptions(salmon, [...SALMON, { label: "1 oz yields", grams: 20 }]).map((o) => o.unit)).not.toContain("oz yields");
    const l = line(salmon, SALMON, { amount: 4, unit: "oz" });
    expect(sizedLine(l)!.food.servingGrams).toBeCloseTo(4 * OZ_GRAMS, 3);
    expect(amountOf(line(salmon, SALMON, { amount: 0.5, unit: "lb" }))).toBe("8 oz");
  });

  it("spoons and cups convert when USDA lists only one of them", () => {
    const grams = (u: string) => unitOptions(oil, OIL).find((o) => o.unit === u)?.grams;
    expect(grams("tsp")).toBeCloseTo(14 / 3, 5);
    expect(sizedLine(line(rice, RICE, { amount: 4, unit: "tbsp" }))!.food.servingGrams).toBeCloseTo(158 / 4, 1);
  });

  it("changing between weight and a portion keeps about the same amount", () => {
    const l = line(scrambled, EGG, { amount: 2, unit: "large" });
    expect(amountOf(l)).toBe("2 egg");
    expect(changeUnit(l, "g").amount).toBe("100");
    expect(amountOf(changeUnit(changeUnit(l, "g"), "egg"))).toBe("2 egg");
  });

  it("a described amount that's missing or doesn't fit gets USDA's usual portion, marked typical (L10)", () => {
    for (const wanted of [{ amount: null, unit: null }, { amount: 2, unit: "scoop" }]) {
      const l = line(salmon, SALMON, wanted);
      expect(amountOf(l)).toBe("4 oz");
      expect(l.typical).toBe(true);
      expect(sizedLine(l)).not.toBeNull();
    }
    expect(amountOf(line(rice, RICE, { amount: null, unit: null }))).toBe("1 cup, cooked");
    const fits = line(salmon, SALMON, { amount: 4, unit: "oz" });
    expect(fits.typical).toBe(false);
    // Picked by hand, not described: USDA's usual portion, never marked.
    expect(amountOf(line(salmon, SALMON))).toBe("1 fillet");
    expect(line(salmon, SALMON).typical).toBe(false);
    expect(amountOf(line(banana, [{ label: "1 cup", grams: 150 }, { label: "1 banana", grams: 126 }], { amount: 2, unit: "banana" }))).toBe("2 banana");
    expect(amountOf(line(toast, TOAST, { amount: 2, unit: "slices" }))).toBe("2 medium or regular slice");
  });

  it("a label food without a weight offers servings only; with a weight, g and oz too", () => {
    const noWeight = manualFood({ name: "Protein bar", servingLabel: "1 bar", calories: 200, protein: 20 });
    expect(line(noWeight, []).units).toEqual([{ unit: "serving", grams: null }]);
    expect(linesTotal([sizedLine({ ...line(noWeight, []), amount: "2" })!]).calories).toBe(400);
    const spoon = { ...noWeight, servingLabel: "1 Tbsp (15 g)", servingGrams: 15 };
    expect(line(spoon, []).units.map((o) => o.unit)).toEqual(["serving", "tbsp", "g", "oz"]);
  });
});

describe("Item 57: recent foods as one-tap chips", () => {
  it("different foods only, newest first, with the amount used last time", () => {
    const eggs = savedFood(line(scrambled, EGG, { amount: 2, unit: "egg" }))!;
    expect(eggs.servingLabel).toBe("1 egg (50 g)");
    const older = applyPortion(scrambled, { label: "1 cup", grams: 135 });
    const oz = savedFood(line(salmon, SALMON, { amount: 4, unit: "oz" }))!;
    const chips = recentFoods([eggs, oz, older]);
    expect(chips.map((f) => f.sourceId)).toEqual([eggs.sourceId, oz.sourceId]);
    expect(amountOf(line(chips[0]!, EGG))).toBe("2 egg");
    // Works even when USDA's portions can't be loaded.
    expect(amountOf(line(chips[0]!, []))).toBe("2 egg");
    expect(amountOf(line(chips[1]!, []))).toBe("4 oz");
  });

  it("a saved food goes back to its exact per-100 g values", () => {
    const tiny = applyPortion(banana, { label: "1 slice", grams: 6 });
    expect(toBase(tiny)).toMatchObject({ generic: true, calories: 97, protein: banana.protein, servingGrams: 100 });
    // Saved before this item, without per100g: scaled up from the portion.
    const { per100g: _p, ...old } = applyPortion(scrambled, { label: "1 egg", grams: 50 });
    expect(toBase(old).protein).toBeCloseTo(scrambled.protein, 0);
    expect(amountOf(line(old, EGG))).toBe("1 egg");
  });
});

describe("Item 57: eggs, salmon and olive oil replace breakfast", () => {
  it("logs one breakfast entry with the sum of the foods", () => {
    const lines = sizedAll(breakfast());
    const entry = addedMealEntry({ dateKey: "2026-12-21", slot: "breakfast", name: mealName("", lines), lines, made: 1, ate: 1 });
    // Eggs and salmon without added fat, so the tablespoon of oil is the only cooking fat (L10).
    const kcal = 143 * 1.0 + 206 * ((4 * OZ_GRAMS) / 100) + 900 * 0.14;
    expect(Math.abs(entry.calories! - kcal)).toBeLessThanOrEqual(2);
    expect(entry).toMatchObject({ status: "custom", slot: "breakfast", source: "manual", portionMultiplier: 1 });
    expect(entry.note).toBe(mealName("", lines));
    expect(entry.calories).toBeGreaterThan(495);
    expect(entry.calories).toBeLessThan(510); // was 619 with fat in the eggs and salmon as well
    const tracking: DayMealTracking = { breakfast: entry };
    const recipe = recipeFromAddedMeal({ name: "x", slot: "breakfast", lines, made: 1, nextNumber: 1 });
    const planned = { slot: "breakfast", recipe } as unknown as PlannedMeal;
    expect(sumTrackedMacros([planned], tracking).eaten.calories).toBe(entry.calories);
    // G2: the replaced breakfast has nothing left to buy.
    const today = "2026-12-21";
    expect(groceryMealsForDay(today, today, [planned], undefined)).toHaveLength(1);
    expect(groceryMealsForDay(today, today, [planned], tracking)).toEqual([]);
  });
});

describe("Item 57: Describe it, matching", () => {
  const item = (name: string, over: Partial<DescribedFood> = {}): DescribedFood => ({ name, brand: null, amount: 1, unit: null, confidence: 0.9, ...over });
  const salad = usda(2706826, "Salmon salad", 213, 16, 3, 15);
  const fried = usda(2706289, "Fish, salmon, fried", 307, 23, 8, 20);

  it("plain foods match; another food with the same word doesn't", () => {
    expect(isPlainMatch("salmon", "Fish, salmon, baked or broiled")).toBe(true);
    expect(isPlainMatch("scrambled eggs", "Egg, whole, cooked, scrambled")).toBe(true);
    expect(isPlainMatch("salmon", "Salmon salad")).toBe(false);
    expect(isPlainMatch("salmon", "Fish, salmon, fried")).toBe(false);
    expect(describedMatch(item("salmon"), { local: [], remote: [salad, fried] })).toBeNull();
    expect(describedMatch(item("salmon"), { local: [], remote: [salad, salmon] })?.id).toBe(salmon.id);
  });

  it("salmon is plated, so cooked unless raw is written; 'fillet' doesn't change the food", () => {
    const raw = usda(2706284, "Fish, salmon, raw", 188, 20.4, 0, 11.2);
    const results = { local: [], remote: commonFormItems("salmon") };
    expect(describedQuery(item("salmon fillet"))).toBe("salmon");
    expect(describedMatch(item("salmon fillet"), results)?.name).toBe("Fish, salmon, Atlantic, farmed, cooked, dry heat");
    expect(describedMatch(item("salmon"), results)?.name).toBe("Fish, salmon, Atlantic, farmed, cooked, dry heat");
    expect(describedMatch(item("raw salmon"), { local: [], remote: [raw] })?.name).toBe("Fish, salmon, raw");
  });

  it("cooked foods match entries without added fat; an entry cooked with fat is never picked (L10)", () => {
    const eggs = { local: [], remote: commonFormItems("scrambled eggs") };
    expect(describedMatch(item("scrambled eggs"), eggs)?.name).toBe("Egg omelet or scrambled egg, no added fat");
    const grilled = { local: [], remote: commonFormItems("grilled salmon") };
    expect(describedMatch(item("grilled salmon"), grilled)?.name).toMatch(/cooked, dry heat$/);
    const withFat = usda(1, "Broccoli, cooked, fat added", 60, 2, 7, 3);
    const noFat = usda(2, "Broccoli, cooked, no added fat", 35, 2, 7, 0.4);
    expect(describedMatch(item("broccoli"), { local: [], remote: [withFat, noFat] })?.name).toBe("Broccoli, cooked, no added fat");
    expect(describedMatch(item("broccoli"), { local: [], remote: [withFat] })).toBeNull();
  });

  it("low confidence, or a branded product nobody named, is 'Not sure: pick one'", () => {
    expect(describedMatch(item("salmon", { confidence: 0.59 }), { local: [], remote: [salmon] })).toBeNull();
    const branded: FoodItem = { ...oil, id: "usda:1", sourceId: "1", brand: "Olivari", dataset: "Branded", generic: false };
    expect(describedMatch(item("olive oil"), { local: [], remote: [branded] })).toBeNull();
    expect(describedMatch(item("olive oil", { brand: "Olivari" }), { local: [], remote: [oil, branded] })?.id).toBe("usda:1");
  });

  it("a saved food is used when it's the same food", () => {
    const saved = manualFood({ name: "Salmon", servingLabel: "1 fillet", calories: 300, protein: 30 });
    expect(describedMatch(item("salmon"), { local: [saved], remote: [salmon] })?.id).toBe(saved.id);
  });

  it("offline, limit, failure and no foods each get their own answer", async () => {
    const respond = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const call = (fetchImpl: typeof fetch, online = true) => describeMeal("2 eggs", { fetchImpl, online, device: "d" });
    expect(await call(respond(200, {}), false)).toEqual({ ok: false, reason: "offline" });
    expect(await call(respond(429, {}))).toEqual({ ok: false, reason: "limit" });
    expect(await call(respond(502, { error: "describe_failed" }))).toEqual({ ok: false, reason: "failed" });
    expect(await call(respond(200, { foods: [] }))).toEqual({ ok: false, reason: "empty" });
    expect(await call(respond(200, { foods: [item("eggs")] }))).toMatchObject({ ok: true });
  });
});

describe("L10: cooking fat is counted once", () => {
  const item = (name: string): DescribedFood => ({ name, brand: null, amount: null, unit: null, confidence: 0.9 });
  const sizedFoods = (ls: BuilderLine[]) => sizedAll(ls).map((l) => l.food);
  it("listed oil is the fat; no question then", () => {
    expect(asksCookingFat(sizedFoods(breakfast()))).toBe(false);
    const butter = usda(3, "Butter, salted", 717, 0.9, 0.1, 81);
    expect(asksCookingFat([scrambled, butter])).toBe(false);
  });
  it("a cooked food with no oil or butter listed shows Cooked with (L9)", () => {
    expect(asksCookingFat(sizedFoods(breakfast().slice(0, 2)))).toBe(true);
    expect(asksCookingFat([salmon])).toBe(true);
  });
  it("raw, plain or already-fried foods don't ask", () => {
    expect(asksCookingFat([banana, commonFormItems("greek yogurt")[0]!, commonFormItems("coffee")[0]!])).toBe(false);
    expect(asksCookingFat([usda(4, "Chicken breast, baked, coated, skin / coating eaten", 207, 25, 5, 10)])).toBe(false);
    expect(asksCookingFat([usda(5, "Egg, whole, fried, fat added", 196, 13, 1, 15)])).toBe(false);
  });
  it("asked once per meal: several cooked foods add one oil line", () => {
    const CHICKEN: FoodPortion[] = [{ label: "1 breast, bone and skin removed", grams: 172 }];
    const foods = sizedAll([
      line(commonFormItems("chicken")[0]!, CHICKEN, { amount: 4, unit: "oz" }),
      line(rice, RICE, { amount: 1, unit: "cup" }),
      line(salmon, SALMON, { amount: 4, unit: "oz" }),
    ]);
    expect(asksCookingFat(foods.map((l) => l.food))).toBe(true);
    const meal = [...foods, cookingFatLine("tbsp")!];
    expect(meal.filter((l) => l.food.name === "Oil or butter")).toHaveLength(1);
    expect(linesTotal(meal).calories - linesTotal(foods).calories).toBeCloseTo(cookingFatLine("tbsp")!.food.calories, 0);
  });
  it("Item 82: chicken and rice show it, set to None; 1 tbsp adds about 120 kcal", () => {
    const foods = refineDescribed("chicken and rice", [item("chicken"), item("rice")]);
    expect(foods.map((f) => f.name)).toEqual(["chicken", "rice"]);
    const lines = [{ food: commonFormItems("chicken")[0]!, servings: 1 }, sizedLine(line(rice, RICE, { amount: 1, unit: "cup" }))!];
    expect(asksCookingFat(lines.map((l) => l.food))).toBe(true);
    const kcal = (fat: "none" | "tbsp") => linesTotal([...lines, ...[cookingFatLine(fat)].flatMap((l) => l ?? [])]).calories;
    expect(kcal("none")).toBe(linesTotal(lines).calories);
    expect(Math.abs(kcal("tbsp") - kcal("none") - 120)).toBeLessThan(3);
    // USDA's plain entries count too; what's cooked in water doesn't.
    for (const name of ["Fish", "Turkey", "Potato"]) expect(asksCookingFat([{ name }]), name).toBe(true);
    for (const name of ["Broccoli, raw", "Cereals, oats, unenriched, cooked with water, without salt"]) expect(asksCookingFat([{ name }]), name).toBe(false);
  });
  it.each([
    ["in the food's name", ["chicken cooked in butter"]],
    ["left out", ["chicken"]],
    ["listed", ["chicken", "butter"]],
  ])("Item 82: chicken cooked in butter, with the butter %s: butter is in the list, so nothing is asked", (_, names) => {
    const foods = refineDescribed("chicken cooked in butter", names.map((n) => item(n)));
    expect(foods.map((f) => [f.name, f.amount, f.unit])).toEqual([["chicken", null, null], ["butter", 1, "tbsp"]]);
    expect(asksCookingFat([commonFormItems("chicken")[0]!, { name: "Butter" }])).toBe(false);
  });
  it("Item 82: an amount of the fat is kept, frying isn't counted twice, and food packed in oil isn't cooked in it", () => {
    const list = (t: string, names: string[]) => refineDescribed(t, names.map((n) => item(n)));
    const eggs = list("eggs fried in 2 tsp olive oil and toast", ["fried eggs", "toast"]);
    expect(eggs.map((f) => [f.name, f.amount, f.unit])).toEqual([["fried eggs", null, null], ["olive oil", 2, "tsp"], ["toast", null, null]]);
    const tofu = list("tofu fried in oil", ["tofu fried in oil"]);
    expect(tofu.map((f) => f.name)).toEqual(["fried tofu", "oil"]);
    expect(addedFat(tofu[0]!, { name: "Tofu", generic: true })).toBeNull();
    for (const t of ["tuna in oil", "chicken cooked with no butter", "chicken cooked in butter sauce"]) expect(list(t, [t.split(" ")[0]!]), t).toHaveLength(1);
  });
  it("None adds nothing; 1 tsp and 1 tbsp add that much oil, about 40 and 120 kcal (L9)", () => {
    expect(cookingFatLine("none")).toBeNull();
    expect(cookingFatLine("tbsp")!.food.calories).toBe(Math.round(oilAllowance("tbsp").calories));
    expect(cookingFatLine("tsp")!.food.calories).toBe(Math.round(oilAllowance("tsp").calories));
    expect(cookingFatLine("tsp")!.food.calories).toBeLessThan(cookingFatLine("tbsp")!.food.calories / 2);
  });
  it("eggs and salmon with 1 tbsp from the question equal the same breakfast with 1 tbsp olive oil listed", () => {
    const listed = linesTotal(sizedAll(breakfast())).calories;
    const asked = linesTotal([...sizedAll(breakfast().slice(0, 2)), cookingFatLine("tbsp")!]).calories;
    expect(Math.abs(listed - asked)).toBeLessThanOrEqual(10);
  });
});

describe("L10: cooked meat and fish without an amount start at 4 oz cooked weight", () => {
  const CHICKEN: FoodPortion[] = [{ label: "1 breast, bone and skin removed", grams: 172 }, { label: "1 cup, chopped or diced", grams: 140 }];
  const chicken = commonFormItems("chicken")[0]!;
  it("4 oz, marked typical; picked by hand it's still USDA's usual portion", () => {
    const l = line(chicken, CHICKEN, { amount: null, unit: null });
    expect(amountOf(l)).toBe("4 oz");
    expect(l.typical).toBe(true);
    expect(sizedLine(l)!.food.servingGrams).toBeCloseTo(4 * OZ_GRAMS, 3);
    expect(amountOf(line(chicken, CHICKEN))).toBe("1 breast, bone and skin removed");
  });
  it("a stated amount is kept", () => {
    expect(amountOf(line(chicken, CHICKEN, { amount: 1, unit: "breast" }))).toBe("1 breast, bone and skin removed");
  });
  it("meat and fish entries count; raw, dishes and other foods don't", () => {
    for (const q of ["chicken", "grilled chicken", "steak", "ground beef", "pork chop", "turkey breast", "shrimp", "cod", "salmon", "chicken thigh"]) {
      expect(isCookedMeatOrFish(commonFormItems(q)[0]!), q).toBe(true);
    }
    expect(isCookedMeatOrFish({ name: "Fish, salmon, raw" })).toBe(false);
    expect(isCookedMeatOrFish({ name: "Burrito bowl, chicken" })).toBe(false);
    expect(isCookedMeatOrFish({ name: "Pizza with pepperoni, from restaurant or fast food,  medium crust" })).toBe(false);
    expect(isCookedMeatOrFish({ name: "Rice, white, cooked, no added fat" })).toBe(false);
    expect(isCookedMeatOrFish({ name: "Egg omelet or scrambled egg, no added fat" })).toBe(false);
  });
  it("other foods keep USDA's usual portion", () => {
    expect(amountOf(line(rice, RICE, { amount: null, unit: null }))).toBe("1 cup, cooked");
  });
});

describe("L10: a dish with its parts listed is logged as the parts", () => {
  const f = (name: string, amount: number | null = null, unit: string | null = null): DescribedFood => ({ name, brand: null, amount, unit, confidence: 0.9 });
  // The real reply (Dec 21, 2026) for "chicken burrito bowl with rice, beans and guacamole".
  const bowl = [f("chicken burrito bowl"), f("white rice"), f("beans"), f("guacamole")];
  it("the dish row becomes its own food; rice and beans aren't counted twice", () => {
    const out = refineDescribed("chicken burrito bowl with rice, beans and guacamole", bowl);
    expect(out.map((x) => x.name)).toEqual(["chicken", "white rice", "beans", "guacamole"]);
  });
  it("only the dish named: the dish entry", () => {
    expect(refineDescribed("chicken burrito bowl", [f("chicken burrito bowl")]).map((x) => x.name)).toEqual(["chicken burrito bowl"]);
    expect(refineDescribed("a chicken burrito bowl and a coke", [f("chicken burrito bowl"), f("coke")]).map((x) => x.name)).toEqual([
      "chicken burrito bowl",
      "coke",
    ]);
  });
  it("a dish with no food of its own, or whose food is listed, goes", () => {
    const out = refineDescribed("salad with chicken and avocado", [f("salad"), f("chicken"), f("avocado")]);
    expect(out.map((x) => x.name)).toEqual(["chicken", "avocado"]);
    // A sandwich keeps its bread (S-025), and the chicken listed twice is there once.
    const [listed, ...others] = refineDescribed("chicken sandwich with chicken, lettuce and mayo", [f("chicken sandwich"), f("chicken"), f("lettuce"), f("mayo")]);
    expect(others).toEqual([]);
    expect(describedOutcome(listed!, { local: [], remote: [] })).toMatchObject({
      kind: "build",
      foods: [{ name: "sandwich bread" }, { name: "grilled chicken" }, { name: "lettuce" }, { name: "mayonnaise" }],
    });
  });
});

describe("L10: missing or vague amounts get a typical amount", () => {
  const f = (name: string, amount: number | null = null, unit: string | null = null): DescribedFood => ({ name, brand: null, amount, unit, confidence: 0.9 });
  it("read from the text, since the AI drops these words (real replies, Dec 21, 2026)", () => {
    expect(refineDescribed("a handful of almonds", [f("almonds")])[0]).toMatchObject({ amount: 1, unit: "oz", typical: true });
    expect(refineDescribed("coffee with a splash of milk", [f("coffee"), f("milk")])).toEqual([
      f("coffee"),
      { ...f("milk", 2, "tbsp"), typical: true },
    ]);
    expect(refineDescribed("salad with a drizzle of olive oil", [f("salad"), f("olive oil")])[0]).toMatchObject({ name: "olive oil", amount: 1, unit: "tsp" });
    expect(refineDescribed("toast and a pat of butter", [f("toast"), f("butter")])[1]).toMatchObject({ amount: 1, unit: "tsp", typical: true });
    expect(refineDescribed("2 handfuls of cashews", [f("cashews")])[0]).toMatchObject({ amount: 2, unit: "oz" });
  });
  it("\"Pork chop 4oz. Medium serving of noodles\": the pork keeps 4 oz; the noodles get the usual portion, marked to check (Item 61)", () => {
    const text = "Pork chop 4oz. Medium serving of noodles";
    // The AI may give no amount, "1 serving" or "1 medium" for the noodles: each becomes the usual portion, marked.
    for (const noodles of [f("noodles"), f("noodles", 1, "serving"), f("noodles", 1, "medium")]) {
      const [pork, n] = refineDescribed(text, [f("pork chop", 4, "oz"), noodles]);
      expect(pork).toEqual(f("pork chop", 4, "oz"));
      expect(n).toMatchObject({ name: "noodles", amount: null, unit: null, typical: true });
    }
    const l = line(rice, RICE, { amount: null, unit: null, typical: true });
    expect(amountOf(l)).toBe("1 cup, cooked");
    expect(l.typical).toBe(true);
  });
  it("or when the AI gives the word as the unit; a stated amount is kept", () => {
    expect(refineDescribed("x", [f("walnuts", 1, "handful")])[0]).toMatchObject({ amount: 1, unit: "oz", typical: true });
    expect(refineDescribed("2 oz almonds", [f("almonds", 2, "oz")])[0]).toEqual(f("almonds", 2, "oz"));
  });
  it("2 tbsp of milk shows as 2 tbsp even though USDA lists milk by the cup", () => {
    const milk = usda(2705384, "Milk", 51, 3.3, 4.8, 2);
    const MILK: FoodPortion[] = [{ label: "1 fl oz", grams: 30.5 }, { label: "1 cup", grams: 244 }, { label: "1 individual school container", grams: 244 }];
    const l = line(milk, MILK, { amount: 2, unit: "tbsp", typical: true });
    expect(amountOf(l)).toBe("2 tbsp");
    expect(sizedLine(l)!.food.servingGrams).toBeCloseTo((244 / 16) * 2, 0);
    expect(l.typical).toBe(true);
  });
  it("'2 slices' of pizza is USDA's piece", () => {
    const pizza = commonFormItems("pepperoni pizza")[0]!;
    const l = line(pizza, [{ label: "1 piece, small pizza", grams: 60 }, { label: "1 piece, medium pizza", grams: 88 }], { amount: 2, unit: "slice" });
    expect(amountOf(l)).toBe("2 piece, medium pizza");
    expect(l.typical).toBe(false);
  });
});

describe("L10: obvious defaults and cooked foods without added fat", () => {
  const item = (name: string): DescribedFood => ({ name, brand: null, amount: 1, unit: null, confidence: 0.9 });
  const pick = (name: string, extra: FoodItem[] = []) => describedMatch(item(name), { local: [], remote: [...commonFormItems(describedQuery(item(name))), ...extra] })?.name;
  it("coffee is brewed coffee; pepperoni pizza a regular crust pizza; beans canned black beans, without asking", () => {
    expect(pick("coffee", [usda(9, "Coffee, Cuban", 5, 0, 1, 0)])).toBe("Coffee, brewed");
    expect(pick("pepperoni pizza", [usda(2708642, "Pizza with pepperoni, stuffed crust", 296, 12, 30, 15)])).toMatch(/medium crust/);
    expect(pick("beans")).toBe("Black beans, from canned, no added fat");
  });
  it("cooked meat and fish are entries cooked without added fat", () => {
    expect(pick("grilled chicken")).toMatch(/cooked, grilled$/);
    expect(pick("chicken")).toBe("Chicken, broilers or fryers, breast, meat only, cooked, roasted");
    expect(pick("steak")).toMatch(/^Beef, top sirloin, steak.*cooked, broiled$/);
    expect(pick("shrimp")).toBe("Crustaceans, shrimp, cooked");
    expect(pick("spaghetti")).toBe("Pasta, cooked, enriched, without added salt");
  });
  it("other cooked foods: 'no added fat', then a cooked SR Legacy entry, over a survey entry with fat", () => {
    const fndds = usda(2706242, "Fish, cod, grilled", 108, 23, 0, 2.8);
    const sr = usda(171956, "Fish, cod, Atlantic, cooked, dry heat", 105, 23, 0, 0.9, "SR Legacy");
    expect(describedMatch(item("grilled haddock"), { local: [], remote: [usda(1, "Fish, haddock, grilled", 120, 24, 0, 3), usda(2, "Fish, haddock, cooked, dry heat", 90, 20, 0, 0.6, "SR Legacy")] })?.name).toBe(
      "Fish, haddock, cooked, dry heat",
    );
    expect(describedMatch(item("grilled cod"), { local: [], remote: [fndds, sr] })?.name).toBe(sr.name);
    const veg = [usda(2709647, "Broccoli, NS as to form, cooked", 63, 3, 7, 3), usda(2709645, "Broccoli, fresh, cooked, no added fat", 41, 3, 7, 0.4)];
    expect(describedMatch(item("steamed broccoli"), { local: [], remote: veg })?.name).toBe("Broccoli, fresh, cooked, no added fat");
    const turkey = usda(171496, "Turkey, whole, breast, meat only, cooked, roasted", 147, 30, 0, 2.1, "SR Legacy");
    expect(describedMatch(item("roasted turkey breast"), { local: [], remote: [turkey] })?.name).toBe(turkey.name);
  });
  it("'steamed broccoli' also searches 'cooked broccoli'; a food with a common form searches once", () => {
    expect(describedQueries(item("steamed broccoli"))).toEqual(["steamed broccoli", "cooked broccoli"]);
    expect(describedQueries(item("grilled chicken"))).toEqual(["grilled chicken"]);
    expect(describedQueries(item("almonds"))).toEqual(["almonds"]);
    const a = usda(1, "A", 1, 0, 0, 0);
    expect(mergeResults([{ local: [], remote: [a] }, { local: [], remote: [a, sr2()] }]).remote).toHaveLength(2);
    function sr2() {
      return usda(2, "B", 1, 0, 0, 0);
    }
  });
  it("'Chicken skin' isn't chicken and 'Steak sauce' isn't steak", () => {
    expect(isPlainMatch("chicken", "Chicken skin")).toBe(false);
    expect(isPlainMatch("steak", "Steak sauce")).toBe(false);
    expect(isPlainMatch("chicken breast", "Chicken breast, grilled without sauce, skin not eaten")).toBe(true);
  });
  it("every common-forms key is written the way searches look it up (singular)", () => {
    for (const key of Object.keys(commonForms.queries)) expect(queryKey(key)).toBe(key);
  });
});

describe("Item 57: amounts from the real Describe it replies", () => {
  it("'a diet coke' is one of what the label describes, not one fluid ounce", () => {
    const coke: FoodItem = { ...oil, id: "usda:2742329", sourceId: "2742329", name: "Diet Coke", brand: "Coca-Cola", generic: false, dataset: "Branded", servingLabel: "12 fl oz (360 ml)", servingGrams: 360, calories: 0 };
    expect(resolveAmount(coke, unitOptions(coke, []), { amount: 1, unit: null })).toEqual({ amount: 1, unit: "serving" });
  });
});

describe("Item 57: saved as a recipe", () => {
  const lines = sizedAll(breakfast());

  it("per serving = total ÷ servings, and logging it gives the same numbers", () => {
    const r = recipeFromAddedMeal({ name: "Salmon and eggs", slot: "breakfast", lines, made: 2, nextNumber: 10001 });
    expect(r.calories).toBe(Math.round(linesTotal(lines).calories / 2));
    expect(foodLogFromRecipe("2026-12-21", "breakfast", r).calories).toBe(r.calories);
  });

  it("each food gets a role, so planned amounts follow the planned calories (S1, S2)", () => {
    expect(lines.map((l) => roleOfFood(l.food))).toEqual(["protein", "protein", "fat"]);
    expect(roleOfFood(rice)).toBe("carb");
    expect(roleOfFood(usda(1, "Broccoli, raw", 34, 2.8, 6.6, 0.4))).toBe("vegetable");
    expect(roleOfFood(usda(2, "Soy sauce", 53, 8, 5, 0.6))).toBe("flavor");
    const recipe = recipeFromAddedMeal({ name: "Salmon and eggs", slot: "breakfast", lines, made: 1, nextNumber: 10001 });
    const target = { calories: Math.round(recipe.calories * 0.7), protein: 25, carbs: 10, fat: 25, fiber: 0 };
    const meal = sizeMealToTarget({ slot: "breakfast", recipe } as unknown as PlannedMeal, target);
    const kcalScale = mealFoodNutrition(meal).calories / recipe.calories;
    const shown = mealPortionLines(meal);
    expect(kcalScale).toBeCloseTo(0.7, 1);
    shown.forEach((l, i) => {
      expect(Math.abs(l.ingredient.quantity / recipe.ingredients[i]!.quantity - kcalScale)).toBeLessThan(0.12);
    });
  });
});

describe("Item 57: plain salmon, rice and Greek yogurt first (L3)", () => {
  const first = (q: string, others: FoodItem[]) => rankAndDedupe(q, [...commonFormItems(q), ...others])[0]!.name;
  it("before salads, puffed rice and flavored yogurt", () => {
    expect(first("salmon", [usda(2706826, "Salmon salad", 213, 16, 3, 15)])).toBe("Fish, salmon, Atlantic, farmed, cooked, dry heat");
    expect(first("white rice", [usda(2779250, "Rice, white, puffed", 371, 7, 80, 1)])).toBe("Rice, white, long-grain, regular, enriched, cooked");
    expect(first("brown rice", [])).toBe("Rice, brown, long-grain, cooked");
    expect(first("Greek yogurt", [usda(170914, "Yogurt, Greek, Blueberry, CHOBANI", 82, 7, 12, 0, "SR Legacy")])).toBe("Yogurt, Greek, plain, nonfat");
  });
  it("a brief USDA 503 is retried once, so the plain food isn't lost", async () => {
    setOffRetryMs(0);
    let calls = 0;
    const fetchImpl = (async () =>
      calls++ < 2
        ? new Response("", { status: 503 })
        : new Response(JSON.stringify({ foods: [] }), { status: 200 })) as unknown as typeof fetch;
    expect(await searchUsda("olive oil", "KEY", fetchImpl)).toMatchObject({ ok: true, errors: [] });
    expect(calls).toBe(4);
  });
  it("USDA's NFS note isn't shown as a brand", () => {
    expect(tidyUsdaName({ description: "Butter, NFS", dataType: "Survey (FNDDS)" })).toEqual({ name: "Butter" });
  });
});
