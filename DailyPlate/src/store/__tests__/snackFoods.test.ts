import "@/test/pinnedClock";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MealTrackingEntry, PlannedMeal } from "@/types";
import { apple, fruit, kiwi, strawberries } from "@/utils/__tests__/snackFoodFixture";
import { addDays, toDateKey } from "@/utils/date";
import { groceriesFromMeals } from "@/utils/grocery";
import { applyGoalPortions, mealFoodNutrition, servingSummary } from "@/utils/mealPortions";
import { loadStore } from "./storeHelpers";

let store: Awaited<ReturnType<typeof loadStore>>["useAppStore"];
let reset: Awaited<ReturnType<typeof loadStore>>["reset"];
const day = (n: number) => toDateKey(addDays(new Date(), n));
const today = day(0);
const week = Array.from({ length: 7 }, (_, i) => day(i));
const at = (key: string): PlannedMeal[] => store.getState().dailyPlans[key] ?? [];
const snackOn = (key: string) => at(key).find((m) => m.slot === "snack")!;
const mains = (key: string) => at(key).filter((m) => m.slot !== "snack");
const kcal = (m: PlannedMeal) => mealFoodNutrition(m).calories;
const targetKcal = (m: PlannedMeal) => m.portion!.target.calories;
const names = new Set(fruit.map((f) => f.name));
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
const eaten = { status: "as_planned", loggedAt: new Date().toISOString(), date: today, slot: "snack", portionMultiplier: 1 } as unknown as MealTrackingEntry;

beforeAll(async () => {
  ({ useAppStore: store, reset } = await loadStore({ assumeMeals: false } as never));
});
beforeEach(() => {
  reset();
  store.setState({ lockedMeals: [], lockedDays: [], savedSnacks: [], todayDateKey: today } as never);
  store.getState().generateForDateKeys(week);
});
const pick = () => store.getState().setSnackFoods("picked", fruit);

function expectPicked(m: PlannedMeal) {
  expect(m.pickedSnack).toBeDefined();
  const foods = m.recipe.ingredients;
  expect(foods.length).toBeGreaterThan(0);
  expect(foods.length).toBeLessThanOrEqual(2);
  expect(new Set(foods.map((f) => f.name)).size).toBe(foods.length);
  for (const f of foods) {
    expect(names.has(f.name)).toBe(true);
    expect(f.quantity).toBeGreaterThan(0);
    expect(f.quantity).toBeLessThanOrEqual(2);
    if (f.name === "Strawberries") expect(f.unit).toBe("cup");
    else expect(Number.isInteger(f.quantity)).toBe(true);
  }
  expect(m.sides ?? []).toEqual([]);
}

describe("F7: snacks only from picked foods", () => {
  it("every planned snack for the next week uses only those, up to 2 of each and two foods, and they take turns", () => {
    pick();
    for (const key of week) expectPicked(snackOn(key));
    expect(new Set(week.flatMap((k) => snackOn(k).recipe.ingredients.map((i) => i.name)))).toEqual(names);
    expect(new Set(week.map((k) => snackOn(k).recipe.ingredients[0]!.name)).size).toBe(3);
  });

  it("also in plans made afterwards: a day, a week, Regenerate for one snack and for today", () => {
    pick();
    store.getState().generateForDateKeys([day(8)]);
    expectPicked(snackOn(day(8)));
    store.getState().generateWeek(new Date());
    expectPicked(snackOn(day(1)));
    const before = snackOn(today).recipe.id;
    store.getState().regenerateSlot("snack", today);
    expectPicked(snackOn(today));
    expect(snackOn(today).recipe.id).not.toBe(before);
    store.getState().regenerateToday();
    expectPicked(snackOn(today));
    expect(mains(today)).toHaveLength(3);
  });

  it("is sized to the snack's share, within F1", () => {
    pick();
    const share = store.getState().targets!.calories * 0.1;
    for (const key of week) expect(Math.abs(kcal(snackOn(key)) - share)).toBeLessThanOrEqual(100);
  });

  it("a day's meals still come to the day's target", () => {
    pick();
    const day1 = at(day(1)).reduce((a, m) => a + targetKcal(m), 0);
    expect(Math.abs(day1 - store.getState().targets!.calories)).toBeLessThanOrEqual(3);
  });

  it("a share too big for fruit, after a skipped meal (D4), sends the rest to the main meals", () => {
    store.getState().setSnackFoods("picked", [strawberries]);
    const before = mains(today).filter((m) => m.slot !== "lunch").map(targetKcal);
    store.getState().setMealTracking(today, "lunch", { ...eaten, status: "skipped", slot: "lunch", rebalance: true, portionMultiplier: 0 } as never);
    const snack = snackOn(today);
    expect(snack.recipe.ingredients).toMatchObject([{ name: "Strawberries", quantity: 2, unit: "cup" }]);
    expect(kcal(snack)).toBeLessThan(120);
    const after = mains(today).filter((m) => m.slot !== "lunch").map(targetKcal);
    after.forEach((n, i) => expect(n).toBeGreaterThan(before[i]!));
    const total = after.reduce((a, b) => a + b, 0) + kcal(snack);
    expect(Math.abs(total - store.getState().targets!.calories)).toBeLessThanOrEqual(5);
  });

  it("passes the rest on also when the skipped meal's share isn't moved", () => {
    const meals = at(day(1)).filter((m) => m.slot !== "lunch");
    const daily = store.getState().targets!;
    const base = { extraSlots: ["lunch" as const], declineFreed: true, snackFoods: [strawberries] };
    const snack = { ...snackOn(day(1)), pickedSnack: { turn: 0 } };
    const all = meals.map((m) => (m.slot === "snack" ? snack : m));
    const out = applyGoalPortions(all, daily, base);
    const plainDay = applyGoalPortions(meals.map((m) => (m.slot === "snack" ? { ...m, kept: undefined } : m)), daily, { ...base, snackFoods: null });
    const sum = (ms: PlannedMeal[]) => ms.filter((m) => m.slot !== "snack").reduce((a, m) => a + targetKcal(m), 0);
    expect(sum(out)).toBeGreaterThan(sum(plainDay) + 50);
  });

  it("switching back to Any snack brings normal snacks back, and keeps the list", () => {
    pick();
    store.getState().setSnackFoods("any", fruit);
    for (const key of week) {
      expect(snackOn(key).pickedSnack).toBeUndefined();
      expect(snackOn(key).kept).toBeUndefined();
      expect(snackOn(key).recipe.tags).not.toContain("picked-snack");
    }
    expect(store.getState().userProfile!.snackFoods).toHaveLength(3);
  });

  it("an eaten, kept or locked snack, a locked day and a past day don't change (D8)", () => {
    store.setState((s) => ({ dailyPlans: { ...s.dailyPlans, [day(-1)]: plain(at(day(1))) } }));
    store.getState().setMealTracking(today, "snack", eaten);
    store.getState().keepMeal(day(1), "snack");
    store.getState().toggleMealLock(day(2), "snack");
    store.getState().toggleDayLock(day(3));
    const same = [day(-1), today, day(1), day(2), day(3)];
    const before = same.map((k) => plain(snackOn(k)));
    pick();
    expect(same.map((k) => plain(snackOn(k)))).toEqual(before);
    expectPicked(snackOn(day(4)));
  });

  it("an eaten fruit snack is unchanged when the foods change", () => {
    pick();
    store.getState().setMealTracking(today, "snack", eaten);
    const before = plain(snackOn(today));
    store.getState().setSnackFoods("picked", [strawberries]);
    expect(plain(snackOn(today))).toEqual(before);
    expect(snackOn(day(1)).recipe.ingredients.map((i) => i.name)).toEqual(["Strawberries"]);
  });

  it("an empty list plans any snack", () => {
    const before = week.map((k) => snackOn(k).recipe.id);
    store.getState().setSnackFoods("picked", []);
    expect(week.map((k) => snackOn(k).recipe.id)).toEqual(before);
  });

  it("the grocery list has the fruit", () => {
    pick();
    const snacks = week.map(snackOn);
    const list = groceriesFromMeals(snacks);
    expect(new Set(list.map((g) => g.name))).toEqual(names);
    for (const g of list) expect(g.category).toBe("Produce");
    const kiwis = snacks.flatMap((m) => m.recipe.ingredients).filter((i) => i.name === "Kiwi").reduce((a, i) => a + i.quantity, 0);
    expect(list.find((g) => g.name === "Kiwi")!.quantity).toBe(kiwis);
  });
});

describe("F7: saved data", () => {
  it("a save without the setting plans and re-sizes as before", () => {
    const before = plain(store.getState().dailyPlans);
    expect(store.getState().userProfile!.snackFrom).toBeUndefined();
    store.getState().normalizeProfileDefaults();
    expect(plain(store.getState().dailyPlans)).toEqual(before);
    expect("snackFrom" in store.getState().userProfile!).toBe(false);
  });

  it("an older version, which doesn't know the setting, leaves the snack as it is and gets the same main meals", () => {
    pick();
    const meals = plain(at(day(1))) as PlannedMeal[];
    // Older code sees `kept` and a portion, and no snackFoods option.
    const old = applyGoalPortions(meals.map(({ pickedSnack: _p, ...m }) => m), store.getState().targets!, {});
    const snack = old.find((m) => m.slot === "snack")!;
    expect(snack.recipe.id).toBe(snackOn(day(1)).recipe.id);
    expect(kcal(snack)).toBe(kcal(snackOn(day(1))));
    const sum = (ms: PlannedMeal[]) => ms.reduce((a, m) => a + targetKcal(m), 0);
    expect(Math.abs(sum(old) - sum(at(day(1))))).toBeLessThanOrEqual(3);
  });

  it("sizing again changes nothing, so two devices settle", () => {
    pick();
    const before = plain(store.getState().dailyPlans);
    store.getState().normalizeProfileDefaults();
    store.setState((s) => ({ userProfile: { ...s.userProfile! } }));
    expect(plain(store.getState().dailyPlans)).toEqual(before);
  });
});

it("at 2,200 kcal a day a snack from kiwi, apple and strawberries is about 220 kcal", () => {
  store.setState((s) => ({ targets: { ...s.targets!, calories: 2200, protein: 110, carbs: 264, fat: 78 } }));
  store.getState().setSnackFoods("picked", [kiwi, apple, strawberries]);
  const lines = new Set(week.map((k) => `${servingSummary(snackOn(k))!.text} = ${Math.round(kcal(snackOn(k)))} kcal`));
  expect(lines).toContain("Your serving: 2 kiwis + 1 apple = 218 kcal");
  expect(lines).toContain("Your serving: 2 cups strawberries + 1 apple = 230 kcal");
  for (const k of week) expect(Math.abs(kcal(snackOn(k)) - 220)).toBeLessThanOrEqual(20);
});
