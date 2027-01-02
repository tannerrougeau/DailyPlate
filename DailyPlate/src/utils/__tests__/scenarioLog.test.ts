import "@/test/pinnedClock";
/**
 * One test group per scenario in docs/planning-rules.md → "Scenario log". Each group is named by
 * the scenario ID and the rules it covers, so a failing test points straight at the rule.
 */
import { describe, expect, it, vi } from "vitest";
import type { DailyTargets, MealSlotId, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import { allRecipes } from "@/recipes/recipePool";
import { normalizeUsda, rankAndDedupe, searchRemote, usdaPortions } from "@/server/foodSources";
import usdaBrands65 from "@/server/__tests__/fixtures/usdaBrands65.json";
import usdaDescribe66 from "@/server/__tests__/fixtures/usdaDescribe66.json";
import usdaDescribe67 from "@/server/__tests__/fixtures/usdaDescribe67.json";
import usdaDishParts75 from "@/server/__tests__/fixtures/usdaDishParts75.json";
import usdaProtein75 from "@/server/__tests__/fixtures/usdaProtein75.json";
import usdaRestaurant75 from "@/server/__tests__/fixtures/usdaRestaurant75.json";
import usdaSandwich76 from "@/server/__tests__/fixtures/usdaSandwich76.json";
import usdaSearch56 from "@/server/__tests__/fixtures/usdaSearch56.json";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { brandProducts, isBrand, unsureChoices } from "@/utils/brandMatch";
import { describedMatch, describedOutcome, describedQueries, describedQuery, isUnready, mergeResults, readyFirst, refineDescribed } from "@/utils/describeMatch";
import { addedFatLine, asksCookingFat, chooseSize, editedLine, isFarTooSmall, newLine, resolveAmount, sizedLine, unitOptions, withPortions } from "@/utils/mealBuilder";
import { buildFoods, buildLabel, isCombined, offeredBuild, sandwichBuild, searchBuild } from "@/utils/sandwich";
import { addedSauce, distinctChoices, everydayForms, knownPortions } from "@/utils/everydayForms";
import { repeatLimitFor, type GenerateOptions } from "@/utils/generateDayPlan";
import { manualFood, searchFoods, searchLocal } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { foodWords, nameTier } from "@/utils/foodWords";
import { fitsTarget } from "@/utils/goalPortions";
import { recipeFitForTarget } from "@/utils/macroRedistribution";
import {
  applyGoalPortions,
  fitNotice,
  mealFoodNutrition,
  mealPortionLines,
  sideSuggestionFor,
  sizeMealToTarget,
} from "@/utils/mealPortions";
import { mealMacrosWithBeverage } from "@/utils/beverages";
import { dayGap, rebalanceOffer } from "@/utils/dayOffers";
import { toDateKey } from "@/utils/date";
import { impossibleProtein, proteinAsk } from "@/utils/proteinAsk";
import { addedFat, belowUsualSize, dishWords, plainDishName, restaurantFirst, restaurantName, saysRestaurant } from "@/utils/restaurant";
import { splitMealTargets } from "@/utils/mealTargets";
import { macrosForMeal } from "@/utils/mealTracking";
import { pickNextStep, type DayLog } from "@/utils/nextBestStep";
import { analyzePersonalizationSignals } from "@/utils/personalizationEngine";
import { withPlanningDefaults } from "@/utils/planningPrefs";
import { createPlannedMeal } from "@/utils/recipeDisplay";

const library = allRecipes([]);
const byId = (id: string): Recipe => {
  const r = library.find((x) => x.id === id);
  if (!r) throw new Error(`missing recipe ${id}`);
  return r;
};
const byName = (name: string): Recipe => {
  const r = recipeLibrary.find((x) => x.name === name);
  if (!r) throw new Error(`missing recipe ${name}`);
  return r;
};
const meal = (slot: MealSlotId, r: Recipe, extra: Partial<PlannedMeal> = {}): PlannedMeal => ({
  ...createPlannedMeal(slot, r, { scale: 1 }),
  ...extra,
});

describe("S-001 (D3, D4, F5): light breakfast, no lunch, one snack at about 2,263 kcal", () => {
  const daily: DailyTargets = { calories: 2263, protein: 170, carbs: 220, fat: 78, fiber: 32 };
  const breakfast = library.find((r) => r.mealSlots.includes("breakfast") && !r.tags.includes("packaged"))!;
  const planned = [
    meal("breakfast", breakfast),
    meal("dinner", byName("Turkey & Black Bean Chili")),
    meal("snack", byId("snack-pkg-string-cheese")),
  ];
  const sized = applyGoalPortions(planned, daily, { sizes: { breakfast: "light" } });
  const at = (slot: MealSlotId) => sized.find((m) => m.slot === slot)!;

  it("breakfast is about 490 kcal (about 22%), not 650 kcal and 50 g protein", () => {
    const b = at("breakfast").portion!.target;
    expect(b.calories).toBeGreaterThanOrEqual(460);
    expect(b.calories).toBeLessThanOrEqual(520);
    expect(b.calories / daily.calories).toBeGreaterThan(0.2);
    expect(b.calories / daily.calories).toBeLessThan(0.24);
    expect(b.protein).toBeLessThan(50);
  });

  it("the snack aims for 400 kcal: at most 2 string cheese, paired to reach at least 75%", () => {
    const snack = at("snack");
    expect(snack.portion!.target.calories).toBe(400);
    const cheese = mealPortionLines(snack).find((l) => /string cheese/i.test(l.ingredient.name))!;
    expect(cheese.ingredient.quantity).toBeLessThanOrEqual(2);
    expect(snack.sides?.length ?? 0).toBeGreaterThan(0);
    expect(mealFoodNutrition(snack).calories).toBeGreaterThanOrEqual(400 * 0.75);
    expect(mealFoodNutrition(snack).calories).toBeLessThanOrEqual(400);
  });

  it("dinner gets the rest of the day (about 1,370 kcal or more)", () => {
    const b = at("breakfast").portion!.target.calories;
    const snackKcal = Math.round(mealFoodNutrition(at("snack")).calories);
    const d = at("dinner").portion!.target.calories;
    expect(d).toBeGreaterThanOrEqual(1350);
    expect(Math.abs(b + snackKcal + d - daily.calories)).toBeLessThanOrEqual(1);
  });
});

describe("S-002 (Q4): a 4-day meal-prep batch", () => {
  const chili = byName("Turkey & Black Bean Chili");
  const today = "2026-11-23";
  const day = (offset: number) => {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const batchDay = (index: number): PlannedMeal => ({
    ...createPlannedMeal("dinner", chili),
    mealPrep: { batchId: "batch-1", portionsCooked: 4, portionIndex: index, source: "weekly_prep" },
  });

  it("counts as one cook event, so the repeat limit never cuts the batch short", () => {
    const dailyPlans = Object.fromEntries([0, 1, 2, 3].map((i) => [day(i), [batchDay(i + 1)]]));
    const signals = analyzePersonalizationSignals({ mealTracking: {}, dailyPlans, plannedMeals: [], todayDateKey: today });
    expect(signals.recentCounts.get(chili.id)).toBe(1);
    const options = { favoriteIds: [], personalization: { signals } } as unknown as GenerateOptions;
    expect(signals.recentCounts.get(chili.id)!).toBeLessThan(repeatLimitFor(chili.id, options));
  });
});

describe("S-003 (Q6): breakfast skipped most days", () => {
  const NOW = new Date("2026-11-23T12:00:00Z");
  const profile = withPlanningDefaults({
    age: 35, sex: "male", heightCm: 178, weightKg: 80, activityLevel: "moderate", goal: "maintain",
    mealTiming: null, eatenMeals: ["breakfast", "lunch", "dinner"], snacksPerDay: 1,
    dislikedFoodChips: [], favoriteFoodChips: [],
  } as unknown as UserProfile);
  const lunch = meal("lunch", byId("chicken-burrito-bowl-11"));
  const eaten: MealTrackingEntry = { status: "all", loggedAt: NOW.toISOString() };
  const skipped: MealTrackingEntry = { status: "skipped", loggedAt: NOW.toISOString() };
  const dayKey = (i: number) => new Date(Date.UTC(2026, 10, 22 - i)).toISOString().slice(0, 10);
  const days: DayLog[] = Array.from({ length: 7 }, (_, i) => ({
    dateKey: dayKey(i),
    meals: [meal("breakfast", byId("omelette-ham-tomato-56")), lunch],
    tracking: { breakfast: skipped, lunch: eaten },
  }));
  const targets = { calories: macrosForMeal(lunch).calories, protein: macrosForMeal(lunch).protein };

  it("offers quicker, no-cook breakfasts first, not dropping breakfast", () => {
    const step = pickNextStep({ todayKey: "2026-11-23", targets, profile, days })!;
    expect(step.kind).toBe("easierMeal");
    expect(step.text).toBe("Want quicker, no-cook breakfasts?");
  });
});

describe("S-004 (F1): 60 kg woman losing weight, about 1,558 kcal, one snack", () => {
  const daily: DailyTargets = { calories: 1558, protein: 110, carbs: 160, fat: 50, fiber: 22 };
  const slots = (["breakfast", "lunch", "dinner", "snack"] as const).map((slot) => ({ slot, kind: "cooked" as const }));
  const snackTarget = splitMealTargets({ daily, slots }).snack!;

  it("the snack target is about 156 kcal", () => {
    expect(snackTarget.calories).toBeGreaterThanOrEqual(150);
    expect(snackTarget.calories).toBeLessThanOrEqual(160);
  });

  it("a snack fits within 100 kcal (F1; 10% would allow only about 16)", () => {
    expect(fitsTarget({ calories: snackTarget.calories - 100, protein: 0 }, snackTarget, { caloriesOnly: true })).toBe(true);
    expect(fitsTarget({ calories: snackTarget.calories + 100, protein: 0 }, snackTarget, { caloriesOnly: true })).toBe(true);
    expect(fitsTarget({ calories: snackTarget.calories - 101, protein: 0 }, snackTarget, { caloriesOnly: true })).toBe(false);
  });

  it("most snack recipes now fit, far more than under a 10% margin", () => {
    const snacks = library.filter((r) => r.mealSlots.includes("snack"));
    let fit = 0;
    let within10 = 0;
    for (const r of snacks) {
      const s = sizeMealToTarget(meal("snack", r), snackTarget);
      if (s.portion!.fits) fit += 1;
      if (Math.abs(mealFoodNutrition(s).calories - snackTarget.calories) <= snackTarget.calories * 0.1) within10 += 1;
    }
    expect(fit).toBeGreaterThanOrEqual(Math.ceil(snacks.length * 0.75));
    expect(fit).toBeGreaterThan(within10);
  });
});

describe("S-005 (F2, F3): Frittata as a 600–800 kcal breakfast or lunch", () => {
  const frittata = byName("Frittata");
  const target = (kcal: number): DailyTargets => ({
    calories: kcal, protein: Math.round(kcal * 0.075), carbs: Math.round(kcal * 0.1), fat: Math.round(kcal * 0.035), fiber: 8,
  });

  for (const kcal of [600, 700, 800]) {
    for (const slot of ["breakfast", "lunch"] as const) {
      it(`${slot} at ${kcal} kcal: falls short at 1.75×, so a whole-food side is offered`, () => {
        const plain = sizeMealToTarget(meal(slot, frittata), target(kcal));
        expect(plain.portion!.fits).toBe(false);
        expect(plain.portion!.kcalGap).toBeLessThan(0);
        expect(fitNotice(plain)).toMatch(/kcal under your target/);
        expect(sideSuggestionFor(plain)?.sides.length).toBeGreaterThan(0);
      });
    }
    it(`with "Add sides automatically" on (F3), a generated breakfast at ${kcal} kcal gets the side and fits`, () => {
      const auto = sizeMealToTarget(meal("breakfast", frittata, { generated: true }), target(kcal), { autoSide: true });
      expect(auto.sides?.length).toBeGreaterThan(0);
      expect(auto.portion!.fits).toBe(true);
    });
  }
});

describe("S-006 (F2, F3): Seared chicken thighs at a small calorie target", () => {
  const thighs = byId("seared-chicken-thighs-roasted-veg-22");
  const small: DailyTargets = { calories: 300, protein: 30, carbs: 25, fat: 12, fiber: 6 };

  it("stays over target even at the 0.5× limit; offers Swap or Keep, never a side", () => {
    const sized = sizeMealToTarget(meal("dinner", thighs), small);
    expect(sized.portion!.fits).toBe(false);
    expect(sized.portion!.kcalGap).toBeGreaterThan(0);
    expect(fitNotice(sized)).toMatch(/kcal over your target/);
    expect(sideSuggestionFor(sized)).toBeNull();
  });

  it("Keep ends the notice for that meal", () => {
    const sized = sizeMealToTarget(meal("dinner", thighs), small);
    expect(fitNotice({ ...sized, kept: true })).toBeNull();
  });

  it("generation sees it can't fit, so other meals are preferred", () => {
    expect(recipeFitForTarget(thighs, small).fits).toBe(false);
  });
});

describe("S-007 (S10): lunch prep, 3 servings, cooked Monday", () => {
  const monday = "2026-12-14";
  const day = (offset: number) => {
    const d = new Date(`${monday}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const regular = recipeLibrary.find((r) => r.mealSlots.includes("lunch"))!;
  const week = () => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [day(i), [meal("lunch", regular)]]));
  const options: GenerateOptions = {
    dislikedIds: [], dislikedChips: [], dislikedCustom: "", favoriteIds: [], favoriteChips: [], favoriteCustom: "",
    slots: ["breakfast", "lunch", "dinner"], mealTiming: null, prioritizeMinProtein: false, minimumProteinGrams: null,
  };
  const profile = { weeklyMealPrepEnabled: true, weeklyMealPrepSlot: "lunch", weeklyMealPrepRepeatCount: 3, mealsPerDay: 3 } as unknown as UserProfile;
  const planned = async () => {
    const { applyWeeklyMealPrepToPlans } = await import("@/utils/weeklyMealPrep");
    const keys = [0, 1, 2, 3, 4, 5, 6].map(day);
    return applyWeeklyMealPrepToPlans(keys, week(), profile, options, [], 2000);
  };
  const prepDays = (plans: Record<string, PlannedMeal[]>) =>
    Object.keys(plans).filter((d) => plans[d]!.some((m) => m.slot === "lunch" && m.mealPrep)).sort();

  it("Monday lunch, then Tuesday and Wednesday lunch, not spread across the week", async () => {
    const plans = await planned();
    expect(prepDays(plans)).toEqual([day(0), day(1), day(2)]);
    for (const i of [3, 4, 5, 6]) expect(plans[day(i)]![0]!.recipe.id).toBe(regular.id);
    expect(plans[day(1)]![0]!.mealPrep).toMatchObject({ portionIndex: 2, cookDateKey: day(0) });
  });

  it("still one cook event for the repeat limit (Q4)", async () => {
    const plans = await planned();
    const prep = plans[day(0)]![0]!.recipe.id;
    const signals = analyzePersonalizationSignals({ mealTracking: {}, dailyPlans: plans, plannedMeals: [], todayDateKey: day(0) });
    expect(signals.recentCounts.get(prep)).toBe(1);
  });

  it("the user can move a leftover within 4 days of cooking; the day it leaves gets its lunch back", async () => {
    const { leftoverMoveTargets, moveLeftover } = await import("@/utils/leftovers");
    const plans = await planned();
    const view = { dailyPlans: plans, mealTracking: {}, lockedDays: [], lockedMeals: [], isBought: () => false };
    expect(leftoverMoveTargets(view, day(1), "lunch")).toEqual([day(3), day(4)]);
    const moved = moveLeftover(view, day(1), "lunch", day(3))!;
    expect(prepDays(moved)).toEqual([day(0), day(2), day(3)]);
    expect(moved[day(1)]![0]!.recipe.id).toBe(regular.id);
    expect(moved[day(3)]![0]!.mealPrep).toMatchObject({ portionIndex: 3 });
    expect(moveLeftover(view, day(1), "lunch", day(5))).toBeNull();
  });
});

describe("S-008 (S10): manual meal prep, 7 portions, one person", () => {
  const monday = "2026-12-14";
  const day = (offset: number) => {
    const d = new Date(`${monday}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  it("suggests at most 5 portions per person (cook day plus 4); more people raise the limit", async () => {
    const { maxSuggestedPortions, mealPrepPlacement, suggestMealPrepDateKeys } = await import("@/utils/mealPrep");
    expect(maxSuggestedPortions(1)).toBe(5);
    expect(maxSuggestedPortions(2)).toBe(10);
    const one = mealPrepPlacement(7, 1, 0);
    const suggested = suggestMealPrepDateKeys(new Date(`${monday}T12:00:00`), one.daysNeeded, []);
    expect(suggested).toEqual([0, 1, 2, 3, 4].map(day));
    expect(mealPrepPlacement(7, 1, suggested.length).unplacedText).toBe("2 portions not placed yet. Pick days for them or lower the count.");
    // Two people: 10 portions over the same 5 days, nothing left over.
    const two = mealPrepPlacement(10, 2, 0);
    expect(suggestMealPrepDateKeys(new Date(`${monday}T12:00:00`), two.daysNeeded, [])).toEqual([0, 1, 2, 3, 4].map(day));
    expect(mealPrepPlacement(10, 2, 5)).toMatchObject({ placedPortions: 10, unplaced: 0, unplacedText: null });
  });

  it("a day picked past the window gets the freeze note; groceries and cooking follow the portions placed", async () => {
    const { mealPrepPlacement } = await import("@/utils/mealPrep");
    const { isFreezerPortion } = await import("@/utils/leftovers");
    const { batchServings } = await import("@/utils/mealPortions");
    const { batchLines } = await import("@/utils/batchPrep");
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const prep = recipeLibrary.find((r) => r.mealSlots.includes("dinner"))!;
    const other = recipeLibrary.find((r) => r.mealSlots.includes("dinner") && r.id !== prep.id)!;
    const plans = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [day(i), [meal("dinner", other)]]));
    useAppStore.setState({ todayDateKey: day(0), dailyPlans: plans, plannedMeals: plans[day(0)]! });
    // 7 typed, one person; the user picks the 5 suggested days plus Sunday (6 days after cooking).
    const picked = [0, 1, 2, 3, 4, 6].map(day);
    const placement = mealPrepPlacement(7, 1, picked.length);
    expect(placement).toMatchObject({ placedDays: 6, placedPortions: 6, unplaced: 1 });
    expect(placement.unplacedText).toBe("1 portion not placed yet. Pick days for them or lower the count.");
    useAppStore.getState().assignMealPrepBatch({ recipe: prep, slot: "dinner", portionsCooked: placement.placedDays, dateKeys: picked });
    const s = useAppStore.getState();
    const at = (n: number) => s.dailyPlans[day(n)]!.find((m) => m.slot === "dinner")!;
    expect(isFreezerPortion(at(6), day(6), s.dailyPlans)).toBe(true);
    expect(isFreezerPortion(at(4), day(4), s.dailyPlans)).toBe(false);
    expect(at(5).recipe.id).toBe(other.id);
    expect(at(0).mealPrep!.portionsCooked).toBe(6);
    expect(batchServings(at(0), 1)).toBe(6);
    const all = batchLines(picked.map((d) => ({ meal: s.dailyPlans[d]!.find((m) => m.slot === "dinner")!, householdMult: 1 })));
    const single = batchLines([{ meal: at(0), householdMult: 1 }]);
    const name = single.find((l) => l.ingredient.quantity > 0)!.ingredient.name;
    const ratio = all.find((l) => l.ingredient.name === name)!.ingredient.quantity / single.find((l) => l.ingredient.name === name)!.ingredient.quantity;
    expect(ratio).toBeGreaterThan(5);
    expect(ratio).toBeLessThan(7);
  });
});

describe("S-008 (S10): counts in steps of the household size; saved batches unchanged", () => {
  it("Custom moves in steps of the household, so every count fills whole days", async () => {
    const { mealPrepPlacement, portionPresets, snapPortions } = await import("@/utils/mealPrep");
    expect([1, 2, 3, 7, 9, 10, 12].map((n) => snapPortions(n, 2))).toEqual([2, 2, 4, 8, 10, 10, 12]);
    expect([1, 2, 3, 7].map((n) => snapPortions(n, 1))).toEqual([2, 2, 3, 7]);
    expect(portionPresets(1)).toEqual([2, 4, 5]);
    expect(portionPresets(2)).toEqual([2, 4, 6, 8, 10]);
    expect(portionPresets(3)).toEqual([6, 15]);
    for (const n of [2, 4, 6, 8, 10]) {
      const p = mealPrepPlacement(n, 2, n / 2);
      expect(p.placedDays * 2, `${n}`).toBe(n);
      expect(p.unplaced).toBe(0);
    }
    // Above the limit, the extra portions are still named.
    expect(mealPrepPlacement(12, 2, 5).unplacedText).toBe("2 portions not placed yet. Pick days for them or lower the count.");
  });

  it("a batch saved before stores days of food; its days and amounts read the same", async () => {
    const { batchServings } = await import("@/utils/mealPortions");
    const { batchLines } = await import("@/utils/batchPrep");
    const chili = byName("Turkey & Black Bean Chili");
    // Saved earlier: 4 days of food for a 2-person household (portionsCooked = days).
    const days = [1, 2, 3, 4].map((i) => ({
      ...createPlannedMeal("dinner", chili),
      mealPrep: { batchId: "old", portionsCooked: 4, portionIndex: i, source: "manual" as const },
    }));
    expect(batchServings(days[0]!, 2)).toBe(8);
    const lines = batchLines(days.map((meal) => ({ meal, householdMult: 2 })));
    const one = batchLines([{ meal: days[0]!, householdMult: 1 }]);
    const name = one.find((l) => l.ingredient.quantity > 0)!.ingredient.name;
    const ratio = lines.find((l) => l.ingredient.name === name)!.ingredient.quantity / one.find((l) => l.ingredient.name === name)!.ingredient.quantity;
    expect(ratio).toBeGreaterThan(7);
    expect(ratio).toBeLessThan(9);
  });
});

// Item 56 search tests, copied from foodSearch.test.ts.
describe('S-011 (L3): searching "eggs" to log breakfast', () => {
  // Real USDA responses (Dec 2026) for the two requests the server makes, replayed by request type.
  type Fixture = { generic: unknown[]; branded: unknown[] };
  const fixture = usdaSearch56 as unknown as Record<string, Fixture>;
  const usdaReplay = (q: string, fail?: "generic" | "branded") =>
    vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const branded = (JSON.parse(String(init?.body)).dataType as string[]).includes("Branded");
      if (fail === (branded ? "branded" : "generic")) return new Response("<html>error</html>", { status: 500 });
      return new Response(JSON.stringify({ foods: branded ? fixture[q]!.branded : fixture[q]!.generic }), { status: 200 });
    }) as unknown as typeof fetch;
  const search = async (q: string, fixtureKey = q) => (await searchRemote(q, "KEY", usdaReplay(fixtureKey))).results;
  const top = (list: FoodItem[], n = 5) => list.slice(0, n);
  const label = (f: FoodItem) => (f.brand ? `${f.name} · ${f.brand}` : f.name);

  it("eggs: scrambled, fried and hard-boiled first; no candy or other Branded eggs in the top 5", async () => {
    const r = await search("eggs");
    expect(top(r, 3).map((f) => f.name)).toEqual([
      "Egg omelet or scrambled egg, no added fat",
      "Egg, whole, fried no added fat",
      "Egg, whole, cooked, hard-boiled",
    ]);
    expect(top(r).every((f) => f.dataset !== "Branded" && f.generic)).toBe(true);
    const firstBranded = r.findIndex((f) => f.dataset === "Branded");
    const lastGenericMatch = r.map((f) => f.dataset !== "Branded" && nameTier(foodWords("eggs"), foodWords(f.name)) <= 2).lastIndexOf(true);
    expect(firstBranded).toBeGreaterThan(lastGenericMatch);
    // Branded items still come, labeled with their brand.
    expect(r.filter((f) => f.dataset === "Branded").map(label)).toContain("Eggs · Milky Way");
  });

  it("egg and eggs give the same order", async () => {
    const plural = await search("eggs");
    const singular = await search("egg", "eggs");
    expect(singular.map((f) => f.id)).toEqual(plural.map((f) => f.id));
  });

  it("toast: white and whole wheat toasted bread first", async () => {
    const r = await search("toast");
    expect(top(r, 2).map((f) => f.name)).toEqual(["Bread, white, toasted", "Bread, whole wheat, toasted"]);
  });

  it("chicken breast: generic entries first; Branded after every generic name match", async () => {
    const r = await search("chicken breast");
    expect(top(r, 3).map((f) => f.name)).toEqual([
      "Chicken, broilers or fryers, breast, meat only, cooked, roasted",
      "Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, grilled",
      "Chicken, breast, boneless, skinless, raw",
    ]);
    const q = foodWords("chicken breast");
    const firstBranded = r.findIndex((f) => f.dataset === "Branded");
    const lastGenericMatch = r.map((f) => f.dataset !== "Branded" && nameTier(q, foodWords(f.name)) <= 2).lastIndexOf(true);
    expect(firstBranded).toBeGreaterThan(lastGenericMatch);
    expect(r[firstBranded]!.brand).toBeTruthy();
  });

  it("banana: raw banana first; no Branded item in the top 5", async () => {
    const r = await search("banana");
    expect(r[0]!.name).toBe("Banana, raw");
    expect(top(r).some((f) => f.dataset === "Branded")).toBe(false);
  });

  it("snickers: a brand search still shows the branded bar first, then Snickers Minis", async () => {
    const r = await search("snickers");
    expect(label(r[0]!)).toBe("Snickers Bar · Mars Snackfood");
    expect(top(r, 3).map((f) => f.name)).toContain("Snickers Minis");
    // No common forms are mixed into a brand search.
    expect(r.some((f) => /^Egg|^Bread/.test(f.name))).toBe(false);
  });

  it("saved and recent foods stay first", async () => {
    const savedEgg = manualFood({ name: "Egg", servingLabel: "1 large", calories: 72, protein: 6 });
    expect(searchLocal("eggs", [savedEgg])).toHaveLength(1);
    const remote = await search("eggs");
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ results: remote }), { status: 200 })) as unknown as typeof fetch;
    const out = await searchFoods("eggs", { myFoods: [savedEgg], fetchImpl, cache: null, online: true });
    expect(out.local.map((f) => f.id)).toEqual([savedEgg.id]);
    expect(out.remote[0]!.name).toBe("Egg omelet or scrambled egg, no added fat");
    expect(String((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0])).toContain("&v=12");
  });

  it("names that start with the term rank above names that only contain it", () => {
    const g = (fdcId: number, description: string) =>
      normalizeUsda({ fdcId, description, dataType: "Survey (FNDDS)", foodNutrients: [{ nutrientId: 1008, value: 100 }, { nutrientId: 1003, value: 5 }] })!;
    const names = rankAndDedupe("rice", [g(1, "Pudding, rice"), g(2, "Rice, white, cooked"), g(3, "Fried rice")]).map((f) => f.name);
    expect(names[0]).toBe("Rice, white, cooked");
  });

  it("plural matching: eggs = egg, berries = berry; eggplant is not an egg", () => {
    expect(foodWords("Eggs")).toEqual(["egg"]);
    expect(foodWords("blueberries tomatoes glass hummus")).toEqual(["blueberry", "tomato", "glass", "hummus"]);
    expect(nameTier(foodWords("egg"), foodWords("Eggplant, raw"))).toBe(3);
    expect(nameTier(foodWords("eggs"), foodWords("Egg, whole, raw"))).toBe(1);
  });

  it("if one USDA request fails, the other's results are used", async () => {
    const genericDown = await searchRemote("eggs", "KEY", usdaReplay("eggs", "generic"));
    expect(genericDown.failed).toBe(false);
    expect(genericDown.results.some((f) => f.dataset === "Branded")).toBe(true);
    expect(genericDown.errors).toEqual(["USDA search failed (HTTP 500)"]);
    // Common forms are saved USDA data, so they still lead.
    expect(genericDown.results[0]!.name).toBe("Egg omelet or scrambled egg, no added fat");
    const brandedDown = await searchRemote("banana", "KEY", usdaReplay("banana", "branded"));
    expect(brandedDown.failed).toBe(false);
    expect(brandedDown.results[0]!.name).toBe("Banana, raw");
  });
});

describe("S-012 (Q3): disliking Cottage Cheese Pudding on a planned breakfast", () => {
  const pudding = byName("Cottage Cheese Pudding");
  const dinner = byName("Turkey & Black Bean Chili");
  const day = (offset: number) => {
    const d = new Date(2026, 11, 14 + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const eaten = (m: PlannedMeal, date: string): MealTrackingEntry => ({
    ...macrosForMeal(m),
    status: "all",
    loggedAt: `${date}T08:00:00.000Z`,
    date,
  } as MealTrackingEntry);

  async function setup(profile: Partial<UserProfile> = { assumeMeals: false }) {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore(profile);
    const plans = Object.fromEntries(
      [-1, 0, 1, 2, 3].map((i) => [day(i), [meal("breakfast", pudding), meal("dinner", dinner)]]),
    );
    useAppStore.setState({
      todayDateKey: day(0),
      dailyPlans: plans,
      plannedMeals: plans[day(0)]!,
      favoriteIds: [pudding.id],
      dislikedIds: [],
      lockedDays: [],
      lockedMeals: [],
      unassumedMeals: {},
      swapLog: [],
      dislikeUndo: null,
      mealTracking: { [day(-1)]: { breakfast: eaten(plans[day(-1)]![0]!, day(-1)) } },
    });
    return useAppStore;
  }
  const breakfastOn = (s: { dailyPlans: Record<string, PlannedMeal[]> }, d: string) =>
    s.dailyPlans[d]!.find((m) => m.slot === "breakfast")!.recipe;

  it("comes off today and every future day, each replaced by another breakfast; the eaten past day keeps it", async () => {
    const store = await setup();
    store.getState().toggleDislike(pudding.id);
    const s = store.getState();
    expect(s.dislikedIds).toContain(pudding.id);
    for (const d of [0, 1, 2, 3].map(day)) {
      const r = breakfastOn(s, d);
      expect(r.id).not.toBe(pudding.id);
      expect(r.mealSlots).toContain("breakfast");
      expect(s.dailyPlans[d]!.find((m) => m.slot === "dinner")!.recipe.id).toBe(dinner.id);
    }
    expect(s.plannedMeals.find((m) => m.slot === "breakfast")!.recipe.id).not.toBe(pudding.id);
    expect(breakfastOn(s, day(-1)).id).toBe(pudding.id);
    expect(s.dislikeUndo).toMatchObject({ recipeName: "Cottage Cheese Pudding", days: 4 });
  });

  it("Undo puts every meal and the like back", async () => {
    const store = await setup();
    store.getState().toggleDislike(pudding.id);
    store.getState().undoDislike();
    const s = store.getState();
    for (const d of [-1, 0, 1, 2, 3].map(day)) expect(breakfastOn(s, d).id).toBe(pudding.id);
    expect(s.plannedMeals.find((m) => m.slot === "breakfast")!.recipe.id).toBe(pudding.id);
    expect(s.dislikedIds).not.toContain(pudding.id);
    expect(s.favoriteIds).toContain(pudding.id);
    expect(s.dislikeUndo).toBeNull();
  });

  it("an eaten, kept or locked meal keeps it; an unmarked one today is replaced (D11: nothing is assumed)", async () => {
    const store = await setup();
    const { mealLockKey } = await import("@/utils/mealLocks");
    const plans = store.getState().dailyPlans;
    store.setState({
      lockedMeals: [mealLockKey(day(1), "breakfast")],
      dailyPlans: {
        ...plans,
        [day(2)]: plans[day(2)]!.map((m) => (m.slot === "breakfast" ? { ...m, kept: true } : m)),
      },
      mealTracking: {
        ...store.getState().mealTracking,
        [day(3)]: { breakfast: eaten(plans[day(3)]![0]!, day(3)) },
      },
    });
    store.getState().toggleDislike(pudding.id);
    const s = store.getState();
    for (const d of [1, 2, 3].map(day)) expect(breakfastOn(s, d).id).toBe(pudding.id);
    expect(breakfastOn(s, day(0)).id).not.toBe(pudding.id);
  });

  it("removing a dislike changes no plans", async () => {
    const store = await setup();
    store.setState({ dislikedIds: [pudding.id], favoriteIds: [] });
    store.getState().toggleDislike(pudding.id);
    const s = store.getState();
    expect(s.dislikedIds).not.toContain(pudding.id);
    for (const d of [0, 1, 2, 3].map(day)) expect(breakfastOn(s, d).id).toBe(pudding.id);
    expect(s.dislikeUndo).toBeNull();
  });

  it("a dislike from before the update comes off today and future days once, with Undo that keeps the dislike", async () => {
    const store = await setup();
    // Disliked days ago, before dislikes removed planned meals: still on every breakfast.
    store.setState({ dislikedIds: [pudding.id], favoriteIds: [], dislikeSweepDone: false });
    expect(store.getState().sweepDislikedFromPlan()).toBe(4);
    let s = store.getState();
    for (const d of [0, 1, 2, 3].map(day)) {
      expect(breakfastOn(s, d).id).not.toBe(pudding.id);
      expect(breakfastOn(s, d).mealSlots).toContain("breakfast");
    }
    expect(breakfastOn(s, day(-1)).id).toBe(pudding.id);
    expect(s.dislikeUndo).toMatchObject({ recipeName: "Cottage Cheese Pudding", days: 4 });
    expect(s.dislikeSweepDone).toBe(true);

    // Undo puts the meals back; the recipe stays disliked.
    s.undoDislike();
    s = store.getState();
    for (const d of [0, 1, 2, 3].map(day)) expect(breakfastOn(s, d).id).toBe(pudding.id);
    expect(s.dislikedIds).toEqual([pudding.id]);
    expect(s.dislikeUndo).toBeNull();

    // It runs once: a later open (or a disliked recipe the user picks on purpose) is left alone.
    expect(s.sweepDislikedFromPlan()).toBe(0);
    expect(breakfastOn(store.getState(), day(1)).id).toBe(pudding.id);
  });

  it("the one-time sweep covers every disliked recipe and names them all", async () => {
    const store = await setup();
    const plans = store.getState().dailyPlans;
    store.setState({ dislikedIds: [pudding.id, dinner.id], favoriteIds: [], dislikeSweepDone: false });
    expect(store.getState().sweepDislikedFromPlan()).toBe(8);
    const s = store.getState();
    for (const d of [0, 1, 2, 3].map(day)) {
      for (const m of s.dailyPlans[d]!) expect([pudding.id, dinner.id]).not.toContain(m.recipe.id);
    }
    expect(s.dailyPlans[day(-1)]).toEqual(plans[day(-1)]);
    expect(s.dislikeUndo).toMatchObject({
      recipeName: "Cottage Cheese Pudding and Turkey & Black Bean Chili",
      recipeCount: 2,
      days: 4,
    });
  });

  it("the one-time sweep with nothing to replace shows no toast and still counts as done", async () => {
    const store = await setup();
    store.setState({ dislikedIds: [], dislikeSweepDone: false });
    expect(store.getState().sweepDislikedFromPlan()).toBe(0);
    expect(store.getState().dislikeUndo).toBeNull();
    expect(store.getState().dislikeSweepDone).toBe(true);
  });
});

describe("S-013 (D12): user never generates meals from the calendar", () => {
  const pudding = byName("Cottage Cheese Pudding");
  const dinner = byName("Turkey & Black Bean Chili");
  const yesterday = "2026-12-13";
  const today = "2026-12-14";

  async function setup() {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const plan = [meal("breakfast", pudding), meal("dinner", dinner)];
    // The app was last open yesterday; only yesterday is planned.
    useAppStore.setState({
      todayDateKey: yesterday,
      dailyPlans: { [yesterday]: plan },
      plannedMeals: plan,
      dislikedIds: [pudding.id],
      favoriteIds: [],
      lockedDays: [],
      lockedMeals: [],
      autoPlannedDateKey: null,
      autoPlanNoteSeen: false,
      groceryCheckedKeys: ["rice"],
    });
    return useAppStore;
  }
  const open = (store: Awaited<ReturnType<typeof setup>>) => {
    store.getState().ensureTodaySynced();
    return store.getState().planTodayIfEmpty();
  };

  it("opening on a day with no plan generates today, not a copy of yesterday", async () => {
    const store = await setup();
    expect(open(store)).toBe(true);
    const s = store.getState();
    expect(s.todayDateKey).toBe(today);
    const meals = s.dailyPlans[today]!;
    expect(meals.length).toBeGreaterThan(0);
    expect(meals).not.toBe(s.dailyPlans[yesterday]);
    expect(meals.map((m) => m.recipe.id)).not.toContain(pudding.id);
    expect(s.plannedMeals).toBe(meals);
    expect(s.autoPlannedDateKey).toBe(today);
    expect(s.grocerySelectedDateKeys).toContain(today);
    expect(s.groceryCheckedKeys).toEqual(["rice"]);
    expect(s.dailyPlans[yesterday]![0]!.recipe.id).toBe(pudding.id);
  });

  it("a day that already has a meal, locked or not, is left as it is", async () => {
    const store = await setup();
    const { mealLockKey } = await import("@/utils/mealLocks");
    const locked = [meal("dinner", dinner)];
    store.setState({
      dailyPlans: { ...store.getState().dailyPlans, [today]: locked },
      lockedMeals: [mealLockKey(today, "dinner")],
    });
    expect(open(store)).toBe(false);
    expect(store.getState().dailyPlans[today]).toBe(locked);
    expect(store.getState().plannedMeals).toBe(locked);
  });

  it("plans a day only once: a today cleared afterwards stays empty", async () => {
    const store = await setup();
    expect(open(store)).toBe(true);
    store.getState().clearDayMeals(today);
    expect(open(store)).toBe(false);
    expect(store.getState().dailyPlans[today]).toBeUndefined();
  });

  it("doesn't plan a locked day or without a profile", async () => {
    const store = await setup();
    store.setState({ lockedDays: [today] });
    expect(open(store)).toBe(false);
    store.setState({ lockedDays: [], userProfile: null });
    expect(open(store)).toBe(false);
  });

  it("signed in, it waits for the first sync, but never more than the 10 s account wait", async () => {
    const { ACCOUNT_CHECK_TIMEOUT_MS, autoPlanReady } = await import("@/sync/accountGate");
    expect(ACCOUNT_CHECK_TIMEOUT_MS).toBe(10_000);
    // Signed out: right away.
    expect(autoPlanReady(false, { status: "off", checkedAccount: false }, false)).toBe(true);
    // Signed in: not while the first sync is under way, then once it's done (also when it failed).
    expect(autoPlanReady(true, { status: "syncing", checkedAccount: false }, false)).toBe(false);
    expect(autoPlanReady(true, { status: "synced", checkedAccount: true }, false)).toBe(true);
    expect(autoPlanReady(true, { status: "notSynced", checkedAccount: true }, false)).toBe(true);
    // Offline or a sync that never finishes: the wait ends and today is planned anyway.
    expect(autoPlanReady(true, { status: "syncing", checkedAccount: false }, true)).toBe(true);
    expect(autoPlanReady(true, { status: "pending", checkedAccount: false }, true)).toBe(true);
  });

  it("the note shows until dismissed, then never again", async () => {
    const store = await setup();
    open(store);
    const show = () => {
      const s = store.getState();
      return s.autoPlannedDateKey === s.todayDateKey && !s.autoPlanNoteSeen;
    };
    expect(show()).toBe(true);
    store.getState().dismissAutoPlanNote();
    expect(show()).toBe(false);
  });
});

describe("S-014 (D13): turning lunch on in Settings (had breakfast and dinner only)", () => {
  const breakfast = byName("Cottage Cheese Pudding");
  const dinner = byName("Turkey & Black Bean Chili");
  const day = (offset: number) => {
    const d = new Date(2026, 11, 14 + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  async function setup(profile: Partial<UserProfile> = { assumeMeals: false }) {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ ...profile, eatenMeals: ["breakfast", "dinner"], snacksPerDay: 0 });
    const plans = Object.fromEntries([-1, 0, 1, 2].map((i) => [day(i), [meal("breakfast", breakfast), meal("dinner", dinner)]]));
    useAppStore.setState({
      todayDateKey: day(0),
      dailyPlans: plans,
      plannedMeals: plans[day(0)]!,
      lockedDays: [],
      lockedMeals: [],
      unassumedMeals: {},
      mealTracking: {},
    });
    return useAppStore;
  }
  const slotsOn = (s: { dailyPlans: Record<string, PlannedMeal[]> }, d: string) => s.dailyPlans[d]!.map((m) => m.slot);
  const kcal = (s: { dailyPlans: Record<string, PlannedMeal[]> }, d: string, slot: MealSlotId) =>
    s.dailyPlans[d]!.find((m) => m.slot === slot)!.portion!.target.calories;
  const withMeals = (p: UserProfile, eatenMeals: UserProfile["eatenMeals"]): UserProfile => ({ ...p, eatenMeals });

  it("lunch is added from today on and the other meals re-size; past days are left alone", async () => {
    const store = await setup();
    const dinnerBefore = kcal(store.getState(), day(1), "dinner");
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["breakfast", "lunch", "dinner"]));
    const s = store.getState();
    for (const d of [0, 1, 2].map(day)) {
      expect(slotsOn(s, d)).toEqual(["breakfast", "lunch", "dinner"]);
      expect(s.dailyPlans[d]!.find((m) => m.slot === "lunch")!.recipe.mealSlots).toContain("lunch");
    }
    expect(slotsOn(s, day(-1))).toEqual(["breakfast", "dinner"]);
    expect(s.plannedMeals.map((m) => m.slot)).toEqual(["breakfast", "lunch", "dinner"]);
    // The day's calories are now shared three ways.
    expect(kcal(s, day(1), "dinner")).toBeLessThan(dinnerBefore);
    expect(kcal(s, day(1), "lunch")).toBeGreaterThan(0);
  });

  it("the meal split shows lunch at once", async () => {
    const store = await setup();
    const { slotsForMealsPerDay } = await import("@/utils/generateDayPlan");
    const { splitPreview } = await import("@/utils/mealTargets");
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["breakfast", "lunch", "dinner"]));
    const p = store.getState().userProfile!;
    // What Settings → Meal split reads: the saved profile, so it follows at once.
    expect(slotsForMealsPerDay(p)).toEqual(["breakfast", "lunch", "dinner"]);
    const preview = splitPreview(p, slotsForMealsPerDay(p), store.getState().targets.calories);
    expect(preview.kcal.lunch ?? 0).toBeGreaterThan(0);
  });

  it("the change is saved right away and survives a reload and a sync", async () => {
    const store = await setup();
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["breakfast", "lunch", "dinner"]));
    // Reload: forget it in memory (without saving), then load what was saved.
    const savedProfile = store.getState().userProfile!;
    const { useAppStore } = await import("@/store/useAppStore");
    const storage = useAppStore.persist.getOptions().storage!;
    const stored = (await storage.getItem("dailyplate-storage"))!.state as { userProfile: UserProfile };
    expect(stored.userProfile.eatenMeals).toEqual(["breakfast", "lunch", "dinner"]);
    store.setState({ userProfile: withMeals(savedProfile, ["breakfast", "dinner"]) });
    await storage.setItem("dailyplate-storage", { state: { ...stored } as never, version: 0 });
    await useAppStore.persist.rehydrate();
    expect(store.getState().userProfile!.eatenMeals).toEqual(["breakfast", "lunch", "dinner"]);
    // Sync: the profile unit carries it, and reading it back keeps lunch on.
    const { toUnits, fromUnits } = await import("@/sync/syncDoc");
    const s = store.getState();
    const back = fromUnits(toUnits(s as never), s as never, s.todayDateKey);
    expect((back.userProfile as UserProfile).eatenMeals).toEqual(["breakfast", "lunch", "dinner"]);
    expect(back.dailyPlans[day(1)]!.map((m) => m.slot)).toEqual(["breakfast", "lunch", "dinner"]);
  });

  it("turning a meal off removes it from today on, except a meal already marked or locked", async () => {
    const store = await setup();
    const { mealLockKey } = await import("@/utils/mealLocks");
    store.setState({
      lockedMeals: [mealLockKey(day(2), "breakfast")],
      mealTracking: { [day(1)]: { breakfast: { status: "all", loggedAt: "2026-12-15T08:00:00.000Z" } } },
    });
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["dinner"]));
    const s = store.getState();
    // D11: today's unmarked breakfast isn't assumed eaten, so it goes.
    expect(slotsOn(s, day(0))).toEqual(["dinner"]);
    expect(slotsOn(s, day(1))).toEqual(["breakfast", "dinner"]);
    expect(slotsOn(s, day(2))).toEqual(["breakfast", "dinner"]);
    expect(slotsOn(s, day(-1))).toEqual(["breakfast", "dinner"]);
  });

  it("a meal turned on applies today too, even after its usual time; a day with no plan stays empty", async () => {
    const store = await setup();
    // Breakfast is off; it's noon. Nothing is assumed eaten (D11), so today gets a breakfast.
    const plans = Object.fromEntries([0, 1].map((i) => [day(i), [meal("dinner", dinner)]]));
    store.setState({ dailyPlans: plans, plannedMeals: plans[day(0)]! });
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["dinner"]));
    store.getState().setUserProfile(withMeals(store.getState().userProfile!, ["breakfast", "dinner"]));
    const s = store.getState();
    expect(slotsOn(s, day(0))).toEqual(["breakfast", "dinner"]);
    expect(slotsOn(s, day(1))).toEqual(["breakfast", "dinner"]);
    expect(s.dailyPlans[day(5)]).toBeUndefined();
  });

  it("saving the same meals changes no plan", async () => {
    const store = await setup();
    const before = store.getState().dailyPlans;
    store.getState().setUserProfile({ ...store.getState().userProfile! });
    expect(store.getState().dailyPlans).toBe(before);
  });
});

describe("S-015 (D11): 5:40 pm, nothing logged today", () => {
  const today = "2026-12-14";
  const plan = () => [
    meal("breakfast", byName("Cottage Cheese Pudding")),
    meal("lunch", recipeLibrary.find((r) => r.mealSlots.includes("lunch"))!),
    meal("dinner", byName("Turkey & Black Bean Chili")),
  ];

  it("breakfast and lunch stay as planned until marked: Today's totals count only what was marked", async () => {
    vi.setSystemTime(new Date(2026, 11, 14, 17, 40));
    const { sumTrackedMacros } = await import("@/utils/mealTracking");
    const meals = plan();
    expect(sumTrackedMacros(meals, undefined).eaten.calories).toBe(0);
    const lunch = { status: "all" as const, loggedAt: new Date().toISOString() };
    const marked = sumTrackedMacros(meals, { lunch }).eaten.calories;
    expect(marked).toBeCloseTo(macrosForMeal(meals[1]!).calories, 0);
    // Even late at night, before the day ends at 2 am (D14).
    vi.setSystemTime(new Date(2026, 11, 15, 1, 30));
    expect(sumTrackedMacros(meals, { lunch }).eaten.calories).toBe(marked);
  });

  it("nothing is greyed out or labeled Assumed, and Settings has no time-of-day row", async () => {
    vi.setSystemTime(new Date(2026, 11, 14, 17, 40));
    const { readFileSync } = await import("node:fs");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TodayMealRow } = await import("@/components/TodayMealRow");
    for (const m of plan()) {
      const html = renderToStaticMarkup(
        createElement(TodayMealRow, { meal: m, dateKey: today, expanded: false, upNext: false, onToggleExpand: () => {}, onLog: () => {} }),
      );
      expect(html).not.toMatch(/Assumed|grayscale|opacity-50/);
      expect(html).toContain(`Mark ${m.slot.charAt(0).toUpperCase()}${m.slot.slice(1)} eaten`);
    }
    const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
    expect(src("../../components/HowIEatSettings.tsx")).not.toMatch(/Count (meals|unmarked meals) as eaten|assumeTimes/);
    expect(src("../../screens/TodayScreen.tsx")).not.toMatch(/withAssumed|assumed/i);
    expect(src("../../screens/GroceryScreen.tsx")).not.toMatch(/withAssumed|assumed/i);
  });
});

describe("D14: the day starts at 2 am", () => {
  it("at 1:30 am the app still shows the previous day; a log counts toward it; the new day starts at 2 am", async () => {
    const { appTodayKey } = await import("@/utils/date");
    expect(appTodayKey(new Date(2026, 11, 15, 1, 30))).toBe("2026-12-14");
    expect(appTodayKey(new Date(2026, 11, 15, 1, 59))).toBe("2026-12-14");
    expect(appTodayKey(new Date(2026, 11, 15, 2, 0))).toBe("2026-12-15");
    expect(appTodayKey(new Date(2026, 11, 14, 23, 0))).toBe("2026-12-14");
    // Across a month and a year.
    expect(appTodayKey(new Date(2027, 0, 1, 0, 30))).toBe("2026-12-31");

    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const meals = [meal("dinner", byName("Turkey & Black Bean Chili"))];
    useAppStore.setState({
      todayDateKey: "2026-12-14",
      dailyPlans: { "2026-12-14": meals },
      plannedMeals: meals,
      mealTracking: {},
      autoPlannedDateKey: null,
      lockedDays: [],
      lockedMeals: [],
    });
    vi.setSystemTime(new Date(2026, 11, 15, 1, 30));
    useAppStore.getState().ensureTodaySynced();
    expect(useAppStore.getState().planTodayIfEmpty()).toBe(false);
    const s = useAppStore.getState();
    expect(s.todayDateKey).toBe("2026-12-14");
    expect(s.dailyPlans["2026-12-15"]).toBeUndefined();
    s.setMealTracking(s.todayDateKey, "dinner", { status: "all", loggedAt: new Date().toISOString() } as MealTrackingEntry);
    expect(useAppStore.getState().mealTracking["2026-12-14"]?.dinner?.status).toBe("all");

    vi.setSystemTime(new Date(2026, 11, 15, 2, 0));
    useAppStore.getState().ensureTodaySynced();
    expect(useAppStore.getState().planTodayIfEmpty()).toBe(true);
    expect(useAppStore.getState().todayDateKey).toBe("2026-12-15");
    expect(useAppStore.getState().dailyPlans["2026-12-15"]!.length).toBeGreaterThan(0);
  });
});

describe("S-016 (L3, L10): a named brand brings its own products first", () => {
  // Real USDA responses (Dec 23, 2026), replayed by query and request type.
  const recorded = usdaBrands65 as unknown as Record<string, unknown[]>;
  const usda = (off: unknown[] = [], only?: Record<string, unknown[]>) =>
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (!String(url).includes("nal.usda.gov")) return Response.json({ products: off });
      const body = JSON.parse(String(init?.body)) as { query: string; dataType: string[] };
      return Response.json({ foods: (only ?? recorded)[`${body.query}|${body.dataType.includes("Branded") ? "branded" : "generic"}`] ?? [] });
    });
  const describeIt = async (brand: string, name: string, amount: number, fetchImpl = usda()) => {
    const item = { name, brand, amount, unit: null, confidence: 0.9 };
    const { results } = await searchRemote(describedQuery(item), "KEY", fetchImpl as unknown as typeof fetch, brand);
    const match = describedMatch(item, { local: [], remote: results });
    return { item, results, match, line: match && newLine("k", match, item) };
  };

  it("2 kodiak protein waffles: Kodiak Cakes Power Waffles, two waffles of a 2-waffle serving", async () => {
    const { match, line } = await describeIt("Kodiak", "protein waffles", 2);
    expect(match).toMatchObject({ brand: "Kodiak Cakes", servingLabel: "2 waffles (76 g)", calories: 230 });
    expect(match!.name).toMatch(/Power Waffles$/);
    expect(line).toMatchObject({ amount: "2", unit: "waffles" });
    const sized = sizedLine(line!)!;
    expect(Math.round(sized.food.calories * sized.servings)).toBe(230);
  });

  it.each([
    ["Kodiak", "protein waffles", /Kodiak/, /Waffles$/],
    ["Kodiak", "bar", /Kodiak/, /Bars?$/],
    ["RXBAR", "bar chocolate sea salt", /Rxbar/, /Chocolate Sea Salt/],
    ["Fairlife", "protein shake", /Fairlife/, /Shake/],
    ["Quest", "bar cookies and cream", /Quest/, /Cookies & Cream/],
    ["Chobani", "greek yogurt", /Chobani/, /Plain.*Greek Yogurt/],
  ])("%s %s: the brand's own product, with its label serving", async (brand, name, wantBrand, wantName) => {
    const { match, results, line } = await describeIt(brand, name, 1);
    expect(`${match!.brand ?? ""} ${match!.name}`).toMatch(wantBrand);
    expect(match!.name).toMatch(wantName);
    expect(match!.generic).toBeFalsy();
    expect(isBrand(results[0]!, brand)).toBe(true);
    expect(Number(line!.amount)).toBe(1);
    expect(sizedLine(line!)).not.toBeNull();
  });

  it.each(["kodiak waffles", "kodiak power waffles"])("typed search %s: Kodiak waffles first, not the mixes", async (q) => {
    const { results } = await searchRemote(q, "KEY", usda() as unknown as typeof fetch);
    for (const f of results.slice(0, 3)) expect(`${f.brand} ${f.name}`).toMatch(/^Kodiak.*Waffles/);
  });

  it("a food word that starts some brand's name isn't a brand: peanut butter toast isn't Toast Crunch", async () => {
    const { results } = await searchRemote("peanut butter toast", "KEY", usda() as unknown as typeof fetch);
    expect(results[0]!.brand).not.toBe("Toast Crunch");
  });

  it("not in USDA Branded: Open Food Facts is searched for the brand's product", async () => {
    const off = [{ code: "1", product_name: "Power Waffles Chocolate Chip", brands: "Kodiak Cakes", serving_size: "2 waffle (76 g)", nutriments: { "energy-kcal_serving": 250, proteins_serving: 12 } }];
    const generic = { "Kodiak protein waffles|generic": recorded["Kodiak protein waffles|generic"]! };
    const { match } = await describeIt("Kodiak", "protein waffles", 2, usda(off, generic));
    expect(match).toMatchObject({ source: "off", brand: "Kodiak Cakes" });
  });

  it("no match: nothing is picked; packaged options come first, then generic ones", async () => {
    const { match, results, item } = await describeIt("Kodiak", "protein waffles", 2, usda([], {
      "Kodiak protein waffles|generic": recorded["Kodiak protein waffles|generic"]!,
      "Kodiak protein waffles|branded": recorded["Kodiak protein waffles|branded"]!.filter((f) => !/kodiak/i.test(JSON.stringify(f))),
    }));
    expect(match).toBeNull();
    const kinds = unsureChoices(item, results).map((f) => Boolean(f.generic));
    expect(kinds).toContain(true);
    expect(kinds).toContain(false);
    expect(kinds).toEqual([...kinds].sort((a, b) => Number(a) - Number(b)));
  });

  it("brands match loosely both ways, but a look-alike or another product doesn't", () => {
    const f = (brand: string | undefined, name: string) => ({ brand, name });
    expect(isBrand(f("Kodiak Cakes", "Power Waffles"), "kodiak")).toBe(true);
    expect(isBrand(f("Kodiak", "Power Waffles"), "Kodiak Cakes")).toBe(true);
    expect(isBrand(f("Rxbar", "Bar"), "rx bar")).toBe(true);
    expect(isBrand(f("Alaska Grains", "Kodiak Wheat Bread"), "kodiak")).toBe(false);
    expect(brandProducts("waffles", "kodiak", [f("Kodiak Cakes", "Flapjack & Waffle Mix"), f("Kodiak Cakes", "Oatmeal")])).toEqual([]);
  });

  it("counts follow the label: 2 of \"2 waffles\" is one serving; without a weight too", () => {
    const base = manualFood({ name: "Waffles", servingLabel: "2 waffles", calories: 230, protein: 12 });
    const food = { ...base, servingLabel: "2 waffles (76 g)", servingGrams: 76 } as FoodItem;
    expect(resolveAmount(food, unitOptions(food, []), { amount: 2, unit: null })).toEqual({ amount: 2, unit: "waffles" });
    const noWeight = { ...base, servingLabel: "2 waffles", servingGrams: undefined } as FoodItem;
    expect(resolveAmount(noWeight, unitOptions(noWeight, []), { amount: 2, unit: null })).toEqual({ amount: 1, unit: "serving" });
  });
});

describe("S-019 (L1, D4): a light breakfast logged as something eaten instead", () => {
  const TODAY = "2026-12-14";
  const bar: MealTrackingEntry = {
    status: "custom", note: "Blueberry Oat Soft-Baked Sandwich Breakfast Bars", loggedAt: "2026-12-14T13:00:00.000Z",
    date: TODAY, slot: "breakfast", source: "manual", portionMultiplier: 1, calories: 190, protein: 10, carbs: 23, fat: 8, fiber: 0,
  };
  const slots: MealSlotId[] = ["breakfast", "lunch", "dinner"];

  async function setup() {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false, snacksPerDay: 0, mealSizes: { breakfast: "light" } });
    const meals = [meal("breakfast", byName("Cottage Cheese Pudding")), meal("lunch", byName("Turkey & Black Bean Chili")), meal("dinner", teriyakiLike())];
    useAppStore.setState({ todayDateKey: TODAY, dailyPlans: { [TODAY]: meals }, plannedMeals: meals, lockedDays: [], lockedMeals: [], mealTracking: {} });
    return useAppStore;
  }
  const teriyakiLike = () => library.find((r) => r.mealSlots.includes("dinner") && r.name !== "Turkey & Black Bean Chili")!;
  type State = { dailyPlans: Record<string, PlannedMeal[]>; mealTracking: Record<string, Partial<Record<MealSlotId, MealTrackingEntry>>>; targets: DailyTargets };
  const at = (s: State, slot: MealSlotId) => s.dailyPlans[TODAY]!.find((m) => m.slot === slot)!;
  const target = (s: State, slot: MealSlotId) => at(s, slot).portion!.target.calories;

  it("shows and counts the kcal and protein that were logged", async () => {
    const { loggedNutrition, sumTrackedMacros, foodLogForServings } = await import("@/utils/mealTracking");
    const store = await setup();
    expect(store.getState().ateSomethingElse(TODAY, "breakfast", bar)).not.toBeNull();
    let s = store.getState();
    const card = () => loggedNutrition(at(s, "breakfast"), s.mealTracking[TODAY]!.breakfast);
    expect(card()).toMatchObject({ calories: 190, protein: 10 });
    expect(macrosForMeal(at(s, "breakfast"))).toMatchObject({ calories: 190, protein: 10 });
    // The circle logs it again: the same numbers, not 0.
    s.setMealTracking(TODAY, "breakfast", foodLogForServings(TODAY, at(s, "breakfast"), 1));
    s = store.getState();
    expect(card()).toMatchObject({ calories: 190, protein: 10 });
    expect(sumTrackedMacros(s.dailyPlans[TODAY]!, s.mealTracking[TODAY]).eaten).toMatchObject({ calories: 190, protein: 10 });
    // Saved as 0 before the fix.
    s.setMealTracking(TODAY, "breakfast", { ...s.mealTracking[TODAY]!.breakfast!, calories: 0, protein: 0 });
    s = store.getState();
    expect(sumTrackedMacros(s.dailyPlans[TODAY]!, s.mealTracking[TODAY]).eaten).toMatchObject({ calories: 190, protein: 10 });
  });

  it("nothing moves without a Yes (D7); then lunch and dinner share exactly what's left", async () => {
    const { previewRebalance } = await import("@/store/useAppStore");
    const store = await setup();
    const sayYes = () => previewRebalance(store.getState(), TODAY, store.getState().dailyPlans[TODAY]!).targets.forEach((t) => store.getState().setRebalance(TODAY, t, true));
    const planned = store.getState();
    planned.ateSomethingElse(TODAY, "breakfast", bar);
    for (const slot of ["lunch", "dinner"] as const) expect(at(store.getState(), slot)).toEqual(at(planned, slot));
    sayYes();
    const before = store.getState();
    expect(target(before, "lunch") + target(before, "dinner")).toBe(before.targets.calories - 190);
    // Lunch is eaten too: only dinner changes from here on.
    const lunchBefore = at(before, "lunch");
    before.setMealTracking(TODAY, "lunch", { ...bar, slot: "lunch", note: "Toast", calories: 100 });
    expect(at(store.getState(), "dinner")).toEqual(at(before, "dinner"));
    sayYes();
    const after = store.getState();
    expect(at(after, "breakfast")).toEqual(at(before, "breakfast"));
    expect(at(after, "lunch")).toEqual(lunchBefore);
    expect(target(after, "dinner")).toBe(after.targets.calories - 290);
  });

  it("the note names no light breakfast as a receiver, only meals still to come, and what they really gain", async () => {
    const { freedShareMoves, freedShareNote, mealShareNote } = await import("@/utils/mealTargets");
    const light = { breakfast: "light" } as const;
    expect(freedShareNote([...slots, "snack"], light, 2200, false, null, ["breakfast"])).toBe(
      "Light breakfast, so lunch and dinner get a bit more.",
    );
    for (const [kcal, day] of [1600, 1800, 2000, 2200, 2263, 2600, 3000].flatMap((k) => [[k, slots], [k, [...slots, "snack"]]] as [number, MealSlotId[]][])) {
      const note = (logged: MealSlotId[]) => freedShareNote(day, light, kcal, false, null, logged);
      expect(note([])).toMatch(/^Light breakfast, so lunch and dinner get (a bit )?more\.$/);
      expect(note(["breakfast"])).toBe(note([]));
      expect(note(["breakfast", "lunch"])).toMatch(/^Light breakfast, so dinner gets (a bit )?more\.$/);
      expect(note(slots)).toBeNull();
      // What each meal gains is what the split really gives it over its normal size.
      const split = (sizes: object) => splitMealTargets({ daily: { calories: kcal, protein: 120, carbs: 200, fat: 70, fiber: 30 }, slots: day.map((slot) => ({ slot, kind: "cooked" as const })), sizes });
      const { moves } = freedShareMoves(day, light, kcal);
      expect(moves.map((m) => m.slot).sort()).toEqual(["dinner", "lunch"]);
      for (const m of moves) {
        expect(Math.abs(split(light)[m.slot]!.calories - split({})[m.slot]!.calories - m.kcal)).toBeLessThanOrEqual(1);
      }
    }
    expect(mealShareNote(slots, light, ["breakfast", "lunch"])).toBe("Light breakfast, so dinner gets more.");
    expect(mealShareNote(slots, light, slots)).toBeNull();
  });

  it("Swap, both ways: describing logs in its place with an undo; picking a recipe changes the plan and logs nothing", async () => {
    const store = await setup();
    const planned = at(store.getState(), "breakfast").recipe.id;
    const previous = store.getState().ateSomethingElse(TODAY, "breakfast", bar)!;
    expect(at(store.getState(), "breakfast").recipe.name).toBe(bar.note);
    expect(store.getState().mealTracking[TODAY]!.breakfast).toMatchObject({ calories: 190 });
    store.getState().restoreDay(TODAY, previous.meals, previous.tracking);
    expect(at(store.getState(), "breakfast").recipe.id).toBe(planned);
    expect(store.getState().mealTracking[TODAY]?.breakfast).toBeUndefined();

    // Search can offer any recipe, also one for another meal.
    const { searchSwapRecipes } = await import("@/utils/swapRecipes");
    const pick = searchSwapRecipes(library, at(store.getState(), "breakfast"), "chicken").find((r) => !r.mealSlots.includes("breakfast"))!;
    store.getState().replaceMealSlot(TODAY, "breakfast", pick.id);
    const s = store.getState();
    expect(at(s, "breakfast").recipe.id).toBe(pick.id);
    expect(s.mealTracking[TODAY]?.breakfast).toBeUndefined();
    expect(at(s, "lunch").recipe.name).toBe("Turkey & Black Bean Chili");
  });
});

describe("Describe it, again and again (L10)", () => {
  // Real USDA responses (Dec 23, 2026), replayed by query and request type, and food details by ID.
  const recorded = { ...usdaDescribe66, ...usdaDescribe67, ...usdaDishParts75, ...usdaProtein75, ...usdaRestaurant75, ...usdaSandwich76 } as unknown as Record<string, unknown>;
  const usda = (async (url: string | URL, init?: RequestInit) => {
    const id = String(url).match(/\/food\/(\d+)/)?.[1];
    if (id) return Response.json(recorded[`food/${id}`] ?? { foodPortions: [] });
    if (!String(url).includes("nal.usda.gov")) return Response.json({ products: [] });
    const body = JSON.parse(String(init?.body)) as { query: string; dataType: string[] };
    return Response.json({ foods: recorded[`${body.query}|${body.dataType.includes("Branded") ? "branded" : "generic"}`] ?? [] });
  }) as unknown as typeof fetch;
  type Split = [name: string, brand: string | null, amount: number | null, unit: string | null];
  const row = async (food: FoodItem, item: ReturnType<typeof refineDescribed>[number]) => {
    const line = newLine("k", food, item);
    return line.loading ? withPortions(line, await usdaPortions(food.sourceId, "KEY", usda)) : line;
  };
  const kcal = (line: ReturnType<typeof newLine>) => {
    const s = sizedLine(line)!;
    return Math.round(s.food.calories * s.servings);
  };
  /** The rows for a description, given the AI's split of it. */
  const describeIt = async (text: string, split: Split[]) =>
    Promise.all(
      refineDescribed(text, split.map(([name, brand, amount, unit]) => ({ name, brand, amount, unit, confidence: 0.9 }))).map(async (item) => {
        const found = await Promise.all(describedQueries(item).map(async (q) => ({ local: [], remote: (await searchRemote(q, "KEY", usda, item.brand)).results })));
        const results = mergeResults(found).remote;
        const match = describedMatch(item, { local: [], remote: results });
        return { item, results, line: match && (await row(match, item)) };
      }),
    );
  const short = (rows: Awaited<ReturnType<typeof describeIt>>) =>
    rows.map(({ line }) => ({ name: line!.food.name, brand: line!.food.brand, amount: line!.amount, unit: line!.unit, typical: line!.typical, kcal: kcal(line!) }));

  describe("S-017: 2 kodiak waffles, a glass of milk and a kodiak muffin", () => {
    const waffles: Split = ["waffles", "Kodiak", 2, null];
    const muffin: Split = ["muffin", "Kodiak", 1, null];
    it.each<[string, Split]>([
      ["the AI returns the glass", ["milk", null, 1, "glass"]],
      ["the AI drops the glass", ["milk", null, 1, null]],
    ])("one at a time and all at once give the same three rows (%s)", async (_, milk) => {
      const list: Awaited<ReturnType<typeof describeIt>> = [];
      list.push(...(await describeIt("2 kodiak waffles", [waffles])));
      list.push(...(await describeIt("a glass of milk", [milk])));
      list.push(...(await describeIt("a kodiak muffin", [muffin])));
      const once = await describeIt("2 kodiak waffles, a glass of milk and a kodiak muffin", [waffles, milk, muffin]);
      expect(short(once)).toEqual(short(list));
      expect(short(once)).toMatchObject([
        { brand: "Kodiak Cakes", amount: "2", unit: "waffles", kcal: 230 },
        { name: "Milk", amount: "1", unit: "cup", typical: true },
        { brand: "Kodiak", amount: "1", unit: "serving" },
      ]);
      expect(once[2]!.line!.food.name).toMatch(/Muffin/);
    });

    it("a glass is only the food it's written with, and counts", () => {
      const f = (name: string, amount: number | null = null, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
      expect(refineDescribed("a glass of milk and a muffin", [f("milk", 1), f("muffin", 1)])).toMatchObject([{ amount: 1, unit: "cup", typical: true }, { amount: 1, unit: null }]);
      expect(refineDescribed("2 glasses of 2% milk", [f("2% milk", 2, "glasses")])[0]).toMatchObject({ amount: 2, unit: "cup" });
      expect(refineDescribed("a large glass of milk", [f("milk", 1, "large glass")])[0]).toMatchObject({ amount: 1, unit: "cup" });
    });

    it("a glass of a drink labeled in ml, or listed by the fluid ounce, is 8 fl oz", () => {
      const glass = { amount: 1, unit: "cup", typical: true };
      const bottle = { ...manualFood({ name: "Milk", servingLabel: "1 bottle (480 ml)", calories: 300, protein: 26 }), servingGrams: 480 } as FoodItem;
      expect(kcal(newLine("k", bottle, glass))).toBe(150);
      const juice: FoodItem = { id: "usda:1", source: "usda", sourceId: "1", name: "Juice", servingLabel: "100 g", servingGrams: 100, calories: 50, protein: 1, generic: true };
      expect(kcal(withPortions(newLine("k", juice, glass), [{ label: "1 individual school container", grams: 124 }, { label: "1 fl oz (with ice)", grams: 23 }, { label: "1 fl oz (NFS)", grams: 31 }]))).toBe(124);
    });
  });

  describe("Item 67: drink sizes and ready-to-eat foods", () => {
    it("a blueberry muffin and a glass of wine, as the live AI split it (Dec 23, 2026)", async () => {
      const rows = await describeIt("a blueberry muffin and a glass of wine", [["blueberry muffin", null, 1, null], ["wine", null, 1, "glass"]]);
      expect(short(rows)).toMatchObject([
        { name: "Muffins, blueberry, commercially prepared (Includes mini-muffins)", amount: "1", unit: "medium", typical: false },
        { name: "Wine, red", amount: "5", unit: "fl oz", typical: true },
      ]);
      expect(rows[0]!.line!.units.find((u) => u.unit === "medium")!.grams).toBe(113);
    });

    const f = (name: string, amount: number | null = 1, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
    it.each<[string, ReturnType<typeof f>, number, string]>([
      ["a glass of wine", f("wine", 1, "glass"), 5, "fl oz"],
      ["a glass of red wine", f("red wine"), 5, "fl oz"],
      ["2 glasses of chardonnay", f("chardonnay", 2, "glasses"), 10, "fl oz"],
      ["a beer", f("beer"), 12, "fl oz"],
      ["a glass of beer", f("beer", 1, "glass"), 12, "fl oz"],
      ["2 light beers", f("light beer", 2), 24, "fl oz"],
      ["a glass of root beer", f("root beer", 1, "glass"), 1, "cup"],
      ["a glass of juice", f("orange juice", 1, "glass"), 1, "cup"],
    ])("%s", (text, food, amount, unit) => {
      expect(refineDescribed(text, [food])[0]).toMatchObject({ amount, unit, typical: true });
    });

    it("written amounts and other foods are left alone", () => {
      for (const x of [f("wine", 4, "oz"), f("beer", 1, "can"), f("root beer"), f("cooking wine"), f("beer battered cod")]) {
        expect(refineDescribed("x", [x])[0]).toEqual(x);
      }
    });

    it("a beer is 12 fl oz of USDA's beer", async () => {
      const [r] = await describeIt("a beer", [["beer", null, 1, null]]);
      expect(short([r!])[0]).toMatchObject({ name: "Beer", amount: "12", unit: "fl oz", kcal: 155, typical: true });
    });

    it.each([
      ["blueberry muffin", "Muffins, blueberry, dry mix"],
      ["milk", "Milk, dry, nonfat, regular"],
      ["hot chocolate", "Beverages, chocolate powder"],
      ["cookie", "Cookies, chocolate chip, refrigerated dough"],
      ["oatmeal", "Cereals, oats, regular and quick, dry"],
      ["salmon", "Fish, salmon, raw"],
      ["egg", "Egg, whole, raw"],
    ])("%s never means %s", (said, name) => expect(isUnready(said, name)).toBe(true));

    it.each([
      ["muffin mix", "Muffins, blueberry, dry mix"],
      ["protein powder", "Whey protein powder"],
      ["raw salmon", "Fish, salmon, raw"],
      ["salmon sashimi", "Fish, salmon, raw"],
      ["apple", "Apple, raw"],
      ["carrots", "Carrots, raw"],
      ["trail mix", "Trail mix"],
      ["nuts", "Trail mix"],
      ["almonds", "Nuts, almonds, dry roasted"],
      ["salmon", "Fish, salmon, cooked, dry heat"],
      ["mashed potatoes", "Potato, mashed, from dry mix"],
      ["corn muffin", "Muffins, corn, dry mix, prepared"],
      ["wine", "Wine, table, dry"],
    ])("%s can be %s", (said, name) => expect(isUnready(said, name)).toBe(false));

    it("choices leave out mixes, unless they're all there is", () => {
      const g = (id: string, name: string): FoodItem => ({ id, source: "usda", sourceId: id, name, servingLabel: "100 g", servingGrams: 100, calories: 300, protein: 5, generic: true });
      const mix = g("1", "Muffins, corn, dry mix");
      const baked = g("2", "Muffins, corn, toaster-type");
      expect(readyFirst({ name: "corn muffin" }, [mix, baked])).toEqual([baked]);
      expect(readyFirst({ name: "corn muffin" }, [mix])).toEqual([mix]);
    });
  });

  describe("S-021 (L10): a poke bowl with some of its chopped vegetables", () => {
    const text = "poke bowl with tuna, white rice, cucumber, onion, edamame, avocado and soy sauce";
    const names = ["tuna", "white rice", "cucumber", "onion", "edamame", "avocado", "soy sauce"];
    it.each<[string, number | null, string | null]>([
      ["no amounts", null, null],
      ["a count for each", 1, null],
      ["a size for each", 1, "medium"],
    ])("each part is its share of one bowl, marked to check (%s)", async (_, amount, unit) => {
      const rows = await describeIt(text, [["poke bowl", null, 1, null], ...names.map((n): Split => [n, null, amount, unit])]);
      expect(rows.map((r) => r.item.name)).toEqual(names);
      const by = new Map(await Promise.all(rows.map(async (r) => [r.item.name, r.line ?? (await row(r.results[0]!, r.item))] as const)));
      const grams = (n: string) => Math.round(sizedLine(by.get(n)!)!.food.servingGrams!);
      expect(by.get("onion")).toMatchObject({ amount: "2", unit: "tbsp", typical: true });
      expect(grams("onion")).toBe(20); // not 148 g, a whole one
      expect(grams("tuna")).toBe(113);
      expect(grams("white rice")).toBe(158);
      expect(grams("cucumber")).toBe(30);
      expect(grams("edamame")).toBe(40);
      expect(by.get("soy sauce")).toMatchObject({ amount: "1", typical: true });
      expect(grams("soy sauce")).toBe(16);
      expect([...by.values()].every((l) => l.typical)).toBe(true);
    });

    it("an onion on its own is a whole one, also next to a bowl", async () => {
      const [alone] = await describeIt("an onion", [["onion", null, 1, null]]);
      expect(sizedLine(alone!.line!)!.food.servingGrams).toBe(148);
      const f = (name: string, amount: number | null = null, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
      const beside = refineDescribed("poke bowl with tuna and rice, plus an onion", [f("poke bowl", 1), f("tuna"), f("rice"), f("onion", 1)]);
      expect(beside).toMatchObject([{ name: "tuna", amount: 4, unit: "oz" }, { name: "rice", amount: 1, unit: "cup" }, f("onion", 1)]);
    });

    it("amounts that are written stay; two proteins share one serving; foods with their own size are left alone", () => {
      const f = (name: string, amount: number | null = null, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
      const said = [f("salmon", 6, "oz"), f("cucumber", 0.5, "cup"), f("tomato", 2, "slice"), f("shrimp", 5), f("olives", 8), f("egg", 1), f("tortilla", 1)];
      expect(refineDescribed("poke bowl: 6 oz salmon, 1/2 cup cucumber, 2 slices tomato, 5 shrimp, 8 olives, an egg, a tortilla", [f("poke bowl"), ...said])).toEqual(said.map((x) => ({ ...x, dish: "Poke Bowl" })));
      expect(refineDescribed("poke bowl (tuna, salmon, rice)", [f("poke bowl"), f("tuna"), f("salmon"), f("rice")])).toMatchObject([
        { amount: 2, unit: "oz" }, { amount: 2, unit: "oz" }, { amount: 1, unit: "cup" },
      ]);
      const apart = [f("chicken sandwich", 1), f("fries")];
      expect(refineDescribed("chicken sandwich (large) and fries", apart)).toEqual([{ ...apart[0], size: "large" }, apart[1]]);
      expect(refineDescribed("chicken sandwich with a side of fries", apart)).toEqual(apart);
    });

    it("a part USDA doesn't list by volume gets about that weight, never a whole one", () => {
      const onion: FoodItem = { id: "usda:1", source: "usda", sourceId: "1", name: "Onion", servingLabel: "100 g", servingGrams: 100, calories: 40, protein: 1, generic: true };
      const [part] = refineDescribed("salad with chicken and onion", [["chicken"], ["onion"]].map(([name]) => ({ name: name!, brand: null, amount: 1, unit: null, confidence: 0.9 }))).slice(1);
      expect(withPortions(newLine("k", onion, part!), [{ label: "1 whole", grams: 148 }])).toMatchObject({ amount: "20", unit: "g", typical: true });
    });
  });

  describe("S-022 (L10): 42 gram protein shake", () => {
    it.each(["42 gram protein shake", "42g protein shake", "42-gram protein shake", "42 grams of protein shake", "protein shake with 42 g of protein"])("%s asks for the product", (q) => {
      expect(proteinAsk(q)).toEqual({ grams: 42, product: "protein shake" });
    });

    it.each(["protein shake", "42 g chicken", "30 g protein", "30 g protein and rice", "200 g protein pasta", "chicken with 30 g protein"])("%s doesn't", (q) => {
      expect(proteinAsk(q)).toBeNull();
    });

    it("the search shows bottles with about 42 g first, none under about 170 kcal, no powder", async () => {
      const { results } = await searchRemote("42 gram protein shake", "k", usda);
      expect(results.length).toBeGreaterThan(5);
      expect(results.slice(0, 5).every((f) => Math.abs(f.protein - 42) <= 1)).toBe(true);
      expect(results.some((f) => f.brand === "Core Power" && f.servingLabel === "1 Bottle (414 ml)")).toBe(true);
      expect(Math.min(...results.map((f) => f.calories))).toBeGreaterThan(160);
      expect(results.some((f) => f.generic || /scoop|powder|mix/i.test(`${f.name} ${f.servingLabel}`))).toBe(false);
    });

    it.each<[string, Split, string]>([
      ["a 42 g protein shake", ["protein shake", null, 42, "g"], "1"],
      ["a 42 g protein shake", ["42 g protein shake", null, 1, null], "1"],
      ["2 42 g protein shakes", ["protein shakes", null, 42, "g"], "2"],
    ])("described as %s, split as %j: whole bottles", async (text, split, amount) => {
      const [r] = await describeIt(text, [split]);
      expect(r!.line).toMatchObject({ amount });
      expect(r!.line!.food.protein).toBeGreaterThan(40);
      expect(kcal(r!.line!)).toBeGreaterThan(160 * Number(amount));
    });

    it("a food with fewer calories than its protein has is dropped from any search", () => {
      const f = (calories: number, protein: number) => ({ calories, protein });
      expect(impossibleProtein(f(50, 42))).toBe(true);
      expect(impossibleProtein(f(120, 42))).toBe(true);
      expect(impossibleProtein(f(158, 30))).toBe(false);
      expect(impossibleProtein(f(335, 88.3))).toBe(false); // USDA's soy protein isolate
    });

    it("a saved shake with that much protein comes first", () => {
      const mine = (id: string, protein: number, calories: number): FoodItem => ({ id, source: "manual", sourceId: id, name: "Protein shake", servingLabel: "1 bottle", calories, protein });
      expect(searchLocal("42 g protein shake", [mine("a", 20, 130), mine("b", 42, 230)], []).map((x) => x.id)).toEqual(["b"]);
    });
  });

  describe("S-023 (F6, L10): a large, greasy grilled chicken panini from an airport restaurant", () => {
    const text = "large greasy grilled chicken panini sandwich from an airport restaurant";
    const f = (name: string, amount: number | null = 1, unit: string | null = null, brand: string | null = null) => ({ name, brand, amount, unit, confidence: 0.9 });
    const g = (name: string): FoodItem => ({ id: `usda:${name}`, source: "usda", sourceId: name, name, servingLabel: "100 g", servingGrams: 100, calories: 220, protein: 18, generic: true });

    it.each<[string, Split]>([
      ["size as the unit", ["grilled chicken panini sandwich", null, 1, "large"]],
      ["everything in the name", ["large greasy grilled chicken panini sandwich from an airport restaurant", null, 1, null]],
      ["the place as a brand", ["grilled chicken panini sandwich", "airport restaurant", 1, null]],
    ])("offers restaurant entries first, 1.4 of the portion, none far too small (%s)", async (_, split) => {
      const [r] = await describeIt(text, [split]);
      expect(r!.item).toMatchObject({ name: "grilled chicken panini sandwich", brand: null, restaurant: true, size: "large", fat: "greasy" });
      expect(r!.line).toBeNull();
      const offered = readyFirst(r!.item, r!.results);
      const choices = unsureChoices(r!.item, offered);
      expect(choices.map((c) => c.sourceId)).toEqual(["2707005", "2707006", "170368"]);
      for (const c of choices) {
        const line = await row(c, r!.item);
        expect(line).toMatchObject({ amount: "1.4", sizing: { size: "large", regular: 1 }, typical: true });
        expect(kcal(line)).toBeGreaterThan(400);
        expect(kcal(line)).toBeLessThan(700);
        expect(addedFat(r!.item, c)).toEqual({ tbsp: 1, why: "greasy" });
      }
      expect(offered.some((x) => !x.generic && x.calories < 250)).toBe(false);
    });

    it("the row's size choice changes the portion; an amount the user sets is the new Regular", async () => {
      const [r] = await describeIt(text, [["grilled chicken panini sandwich", null, 1, null]]);
      const line = await row(readyFirst(r!.item, r!.results)[0]!, r!.item);
      expect(chooseSize(line, "small").amount).toBe("0.6");
      expect(chooseSize(line, "regular").amount).toBe("1");
      const two = editedLine({ ...line, amount: "2" });
      expect(two).toMatchObject({ typical: false, sizing: { size: "regular", regular: 2 } });
      expect(chooseSize(two, "large").amount).toBe("2.8");
    });

    it("added fat is its own row of about 120 kcal a tablespoon, and nothing asks about oil again", () => {
      const row = addedFatLine("k-fat", 1, "why");
      expect(row).toMatchObject({ note: "why", loading: false, amount: "1" });
      expect(sizedLine(row)!.food.calories).toBe(119);
      expect(asksCookingFat([{ name: "Chicken fillet sandwich, grilled" }, row.food])).toBe(false);
    });

    it("home-style entries get the restaurant allowance; restaurant, uncooked and packaged ones don't", () => {
      const said = { name: "grilled chicken sandwich", restaurant: true };
      expect(addedFat(said, g("Chicken fillet sandwich, grilled"))).toEqual({ tbsp: 1, why: "restaurant" });
      expect(addedFat(said, g("Chicken fillet sandwich, grilled, from fast food"))).toBeNull();
      expect(addedFat(said, { ...g("Grilled Chicken Sandwich"), generic: false })).toBeNull();
      expect(addedFat({ name: "chicken sandwich" }, g("Chicken fillet sandwich, grilled"))).toBeNull();
      for (const n of ["Chicken salad", "Chicken wrap", "Tuna sushi roll"]) expect(addedFat({ name: n, restaurant: true }, g(n))).toBeNull();
      for (const n of ["Coffee, brewed", "Apple, raw", "Bread, white"]) expect(addedFat({ name: n, restaurant: true }, g(n))).toBeNull();
    });

    it("greasy, buttery and fried add fat unless the entry has it", () => {
      expect(addedFat({ name: "fried shrimp", fat: "fried" }, g("Shrimp, fried"))).toBeNull();
      expect(addedFat({ name: "fried tofu", fat: "fried" }, g("Tofu"))).toEqual({ tbsp: 1, why: "fried" });
      expect(addedFat({ name: "croissant", fat: "greasy" }, g("Croissant"))).toBeNull();
      expect(addedFat({ name: "pad thai", restaurant: true, fat: "greasy" }, g("Pad Thai"))).toEqual({ tbsp: 2, why: "restaurant" });
    });

    it.each<[string, string[], object[]]>([
      ["burger with large fries", ["burger", "fries"], [{}, { size: "large" }]],
      ["large burger with fries", ["burger", "fries"], [{ size: "large" }, {}]],
      ["panini (large, greasy) and fries", ["panini", "fries"], [{ size: "large", fat: "greasy" }, {}]],
      ["small fried rice and a coke", ["fried rice", "coke"], [{ size: "small", fat: "fried" }, {}]],
      ["a Big Mac and a large handful of nuts", ["Big Mac", "nuts"], [{}, {}]],
      ["stir-fried beef", ["stir-fried beef"], [{}]],
    ])("%s", (said, names, words) => expect(dishWords(said, names)).toEqual(words));

    it("eggs keep USDA's sizes, a measured amount isn't scaled, and home food isn't restaurant food", async () => {
      expect(refineDescribed("2 large eggs at a diner", [f("eggs", 2, "large")])[0]).toMatchObject({ amount: 2, unit: "large" });
      expect(refineDescribed("2 large eggs", [f("eggs", 2, "large")])).toEqual([f("eggs", 2, "large")]);
      expect(newLine("k", { ...g("Steak"), generic: false }, { amount: 6, unit: "oz", size: "large", restaurant: true })).toMatchObject({ amount: "6" });
      expect(refineDescribed("large grilled chicken sandwich", [f("grilled chicken sandwich")])[0]).not.toHaveProperty("restaurant");
    });

    it("a large bowl's parts are all larger, and share one allowance", () => {
      const parts = refineDescribed("large burrito bowl from a restaurant with chicken, rice and beans", [f("burrito bowl"), f("chicken", null), f("rice", null), f("beans", null)]);
      expect(parts.map((p) => p.name)).toEqual(["chicken", "rice", "beans"]);
      expect(parts.every((p) => p.size === "large" && p.part && p.typical)).toBe(true);
    });

    it("knows a restaurant when it's named", () => {
      for (const s of ["from a restaurant", "airport food", "Thai takeout", "take-out", "McDonald's fries", "a Chick-fil-A sandwich"]) expect(saysRestaurant(s)).toBe(true);
      for (const s of ["homemade chili", "chilis and rice", "grilled chicken panini"]) expect(saysRestaurant(s)).toBe(false);
      expect(plainDishName("large greasy panini from an airport restaurant")).toBe("panini");
      expect(restaurantName("grilled chicken panini sandwich")).toBe("grilled chicken sandwich");
      expect(restaurantFirst("cheeseburger", [g("Cheeseburger"), g("Fast foods, cheeseburger")]).map((x) => x.name)[0]).toBe("Fast foods, cheeseburger");
    });

    it("a sandwich under about 250 kcal is never offered; small ones on purpose are", () => {
      const pack = (calories: number) => ({ generic: false, servingLabel: "1 sandwich (80 g)", calories });
      expect(belowUsualSize("grilled chicken panini sandwich", pack(3))).toBe(true);
      expect(belowUsualSize("grilled chicken panini sandwich", pack(340))).toBe(false);
      for (const q of ["mini chicken sandwich", "breakfast sandwich", "ice cream sandwich", "hamburger bun", "sandwich bread", "yogurt"]) expect(belowUsualSize(q, pack(110))).toBe(false);
      const half = withPortions(newLine("k", g("Chicken sandwich"), { amount: 1, unit: null, name: "chicken sandwich" }), [{ label: "1 sandwich", grams: 60 }]);
      expect(isFarTooSmall({ amount: 1, unit: null, name: "chicken sandwich" }, half)).toBe(true);
      expect(isFarTooSmall({ amount: 1, unit: null, name: "chicken sandwich" }, withPortions(newLine("k", g("Chicken sandwich"), { amount: 1, unit: null, name: "chicken sandwich" }), []))).toBe(false);
    });
  });

  describe("S-025 (L10): smoked salmon bagel", () => {
    type Item = ReturnType<typeof refineDescribed>[number];
    const f = (name: string, amount: number | null = 1, unit: string | null = null, brand: string | null = null) => ({ name, brand, amount, unit, confidence: 0.9 });
    const search = async (q: string) => ({ local: [], remote: (await searchRemote(q, "KEY", usda)).results, offline: false });
    /** As the list does it: each food's entry, or a sandwich's parts looked up in turn. */
    const logged = async (item: Item): Promise<{ item: Item; line: ReturnType<typeof newLine> | null }[]> => {
      const out = describedOutcome(item, mergeResults(await Promise.all(describedQueries(item).map(search))));
      if (out.kind === "build") return (await Promise.all(out.foods.map(logged))).flat();
      return [{ item, line: out.kind === "match" ? await row(out.food, item) : null }];
    };
    const describeAll = async (text: string, split: Item[]) => (await Promise.all(refineDescribed(text, split).map(logged))).flat();
    const parts = (q: string) => searchBuild(q)?.parts.map((p) => [p.name, p.amount, p.unit]);

    it("typed: no entry is all of it, so Build it is offered above the plain bagels", async () => {
      const found = await search("smoked salmon bagel");
      expect(found.remote.some((x) => x.name === "Bagel")).toBe(true);
      // 2 oz of seasoned salmon has all the words, but 70 kcal isn't a bagel.
      expect(found.remote.some((x) => x.name === "Everything Bagel Smoked Nova Salmon")).toBe(true);
      expect(buildLabel(offeredBuild("smoked salmon bagel", found)!)).toBe("Bagel + Smoked salmon + Cream cheese");
      expect(offeredBuild("smoked salmon bagel", { ...found, failed: true })).toBeNull();
      expect(offeredBuild("bagel", await search("bagel"))).toBeNull();
    });

    it("typed: an entry with all the words is used instead", async () => {
      expect(offeredBuild("turkey sandwich", await search("turkey sandwich"))).toBeNull();
      const lox = { ...manualFood({ name: "Bagel with lox and cream cheese", servingLabel: "1 bagel", calories: 430, protein: 22 }), source: "usda" as const };
      expect(offeredBuild("lox bagel", { local: [], remote: [lox], offline: false })).toBeNull();
      expect(offeredBuild("smoked salmon bagel", { local: [], remote: [lox], offline: false })).toBeNull();
    });

    it.each<[string, Item[]]>([
      ["as one food", [f("smoked salmon bagel")]],
      ["split in two", [f("bagel"), f("smoked salmon", null)]],
      ["split the other way", [f("smoked salmon", null), f("bagel")]],
    ])("described, the AI gives it %s: the three parts at typical amounts, marked to check", async (_, split) => {
      const rows = await describeAll("smoked salmon bagel", split);
      expect(rows.map(({ line }) => [line!.food.sourceId, line!.amount, line!.unit, line!.typical])).toEqual([
        ["2707684", "1", "regular", true],
        ["2706292", "2", "oz", true],
        ["2705760", "2", "tbsp", true],
      ]);
      const total = rows.reduce((sum, r) => sum + kcal(r.line!), 0);
      expect(total).toBeGreaterThan(400);
      expect(total).toBeLessThan(500);
    });

    it("described with the spread and another food: no part twice, the other food as it was", () => {
      const coffee = f("coffee");
      const out = refineDescribed("a bagel with smoked salmon and cream cheese and a coffee", [f("bagel"), f("smoked salmon", null), f("cream cheese", null), coffee]);
      expect(out).toHaveLength(2);
      expect(out[1]).toEqual(coffee);
      expect(sandwichBuild(out[0]!.name)!.parts.map((p) => p.name)).toEqual(["bagel", "smoked salmon", "cream cheese"]);
    });

    it("amounts the user wrote are kept, and foods only eaten together stay apart", () => {
      const own = [f("bagel"), f("smoked salmon", 3, "oz")];
      expect(refineDescribed("bagel with 3 oz smoked salmon", own)).toEqual(own);
      const apart = [f("eggs", 2), f("toast", 1, "slice")];
      expect(refineDescribed("2 eggs and toast", apart)).toEqual(apart);
      expect(refineDescribed("turkey, toast", [f("turkey"), f("toast")])).toEqual([f("turkey"), f("toast")]);
    });

    it("a combined entry of USDA's is offered, with the parts as another choice", async () => {
      const out = describedOutcome(f("turkey sandwich"), await search("turkey sandwich"));
      expect(out).toMatchObject({ kind: "choices", build: { bread: "sandwich" } });
      expect(out.kind === "choices" && out.results.slice(0, 2).map((x) => x.name)).toEqual(["Turkey sandwich on wheat", "Turkey sandwich on white"]);
    });

    it("every part of these is found in USDA", async () => {
      for (const name of ["bacon egg and cheese bagel", "roast beef panini"]) {
        const rows = await describeAll(name, [f(name)]);
        expect(rows.length, name).toBe(name.startsWith("bacon") ? 4 : 3);
        expect(rows.every((r) => r.line?.typical && sizedLine(r.line)), name).toBe(true);
      }
    });

    it.each<[string, unknown[] | undefined]>([
      ["turkey bagel", [["bagel", 1, null], ["deli turkey", 2, "oz"], ["mayonnaise", 1, "tbsp"]]],
      ["roast beef panini", [["sandwich bread", 2, "slice"], ["deli roast beef", 2, "oz"], ["mayonnaise", 1, "tbsp"]]],
      ["chicken wrap", [["flour tortilla", 1, null], ["grilled chicken", 3, "oz"]]],
      ["steak sandwich on rye", [["rye bread", 2, "slice"], ["steak", 3, "oz"]]],
      ["avocado toast", [["toast", 1, "slice"], ["avocado", 3, "slice"]]],
      ["peanut butter toast", [["toast", 1, "slice"], ["peanut butter", 2, "tbsp"]]],
      ["peanut butter sandwich", [["sandwich bread", 2, "slice"], ["peanut butter", 2, "tbsp"]]],
      ["turkey sandwich with mustard", [["sandwich bread", 2, "slice"], ["deli turkey", 2, "oz"], ["mustard", 1, "tbsp"]]],
      ["ham sandwich without mayo", [["sandwich bread", 2, "slice"], ["ham", 2, "oz"]]],
      ["lox on a bagel", [["bagel", 1, null], ["smoked salmon", 2, "oz"], ["cream cheese", 2, "tbsp"]]],
      ["rice and beans", [["rice", 1, "cup"], ["beans", 0.25, "cup"]]],
      ...["bagel", "everything bagel", "egg bagel", "whole wheat toast", "french toast", "ice cream sandwich", "breakfast sandwich", "mac and cheese", "smoked salmon", "kodiak toast"].map((q): [string, undefined] => [q, undefined]),
    ])("%s", (q, want) => expect(parts(q)).toEqual(want));

    it("two sandwiches are twice the parts; only cooked meat takes a restaurant's oil", () => {
      const turkey = sandwichBuild("turkey sandwich")!;
      expect(buildFoods(turkey, f("turkey sandwich", 2)).map((p) => p.amount)).toEqual([4, 4, 2]);
      expect(buildFoods(turkey, { ...f("x"), restaurant: true }).some((p) => "restaurant" in p)).toBe(false);
      expect(buildFoods(sandwichBuild("chicken panini")!, { ...f("x"), restaurant: true })[1]).toMatchObject({ name: "grilled chicken", restaurant: true });
    });

    it("crackers, seasonings and other sandwiches aren't the combined entry", () => {
      const food = (name: string, calories = 300): FoodItem => ({ id: name, source: "usda", sourceId: name, name, servingLabel: "1 pack (90 g)", servingGrams: 90, calories, protein: 5, generic: false });
      expect(isCombined(sandwichBuild("peanut butter toast")!, food("Toast & Peanut Butter Sandwich Crackers"))).toBe(false);
      expect(isCombined(sandwichBuild("avocado toast")!, food("Avocado Toast Seasoning Blend", 0))).toBe(false);
      expect(isCombined(sandwichBuild("ham sandwich")!, food("Turkey and ham sandwich"))).toBe(false);
      expect(isCombined(sandwichBuild("avocado toast")!, food("Avocado Toast", 260))).toBe(true);
    });
  });

  describe("S-027 (B1–B5, F6): a BBQ chicken restaurant sandwich with avocado, veggies and buttered bread", () => {
    const text = "bbq chicken restaurant sandwich with avocado, veggies, and bread that was buttered";
    const f = (name: string, amount: number | null = null, unit: string | null = null) => ({ name, brand: null, amount, unit, confidence: 0.9 });
    // The live AI's split (Jan 1, 2027).
    const split = [f("barbecue chicken sandwich"), f("avocado"), f("vegetables"), f("buttered bread")];
    /** The list, with a sandwich kept as one food built into its parts. */
    const made = (t: string, foods: ReturnType<typeof f>[]) =>
      refineDescribed(t, foods).flatMap((x) => {
        const out = x.split ? describedOutcome(x, { local: [], remote: [] }) : null;
        return out?.kind === "build" ? out.foods : [x];
      });
    const amounts = (t: string, foods: ReturnType<typeof f>[]) => made(t, foods).map((x) => [x.name, x.amount, x.unit]);
    /** The row for a food, with USDA's everyday entries as what the search found. */
    const rowFor = (x: ReturnType<typeof refineDescribed>[number], food = describedMatch(x, { local: [], remote: everydayForms(x.name).map((c) => c.food) })!) =>
      withPortions(newLine("k", food, { ...x, typical: x.typical }), knownPortions(food) ?? []);
    const SANDWICH = [
      ["barbecue chicken", 4, "oz"],
      ["avocado", 3, "slice"],
      ["lettuce", 0.5, "cup"],
      ["tomato", 2, "slice"],
      ["onion", 2, "ring"],
      ["sandwich bread", 2, "slice"],
      ["butter", 1, "tbsp"],
    ];

    it.each([
      ["as the live AI split it", split],
      ["with the chicken on its own", [f("bbq chicken"), f("avocado", 1), f("veggies"), f("bread")]],
      ["with the butter on its own", [...split.slice(0, 3), f("bread"), f("butter")]],
    ])("B2, B3: a sandwich's amounts, %s, each marked to check", (_, foods) => {
      const out = refineDescribed(text, foods);
      expect(out.map((x) => [x.name.replace("bbq", "barbecue"), x.amount, x.unit])).toEqual(SANDWICH);
      expect(out.every((x) => x.typical)).toBe(true);
      expect(out.find((x) => x.name === "butter")!.offers).toEqual([1, 2]);
    });

    it("the rows: USDA's entries and weights, about 530 kcal; the butter named replaces the restaurant's oil (F6)", () => {
      const out = refineDescribed(text, split);
      const rows = out.map((x) => rowFor(x));
      expect(rows.map((l) => [l.food.name, kcal(l)])).toEqual([
        ["Barbecue chicken", 189],
        ["Avocado, raw", 72],
        ["Lettuce, raw", 4],
        ["Tomatoes, raw", 8],
        ["Onions, raw", 4],
        ["Bread, white", 150],
        ["Butter", 104],
      ]);
      expect(rows.every((l) => l.typical)).toBe(true);
      expect(out.map((x, i) => addedFat(x, rows[i]!.food)?.tbsp ?? 0)).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(rows.reduce((a, l) => a + kcal(l), 0)).toBe(531);
      expect(rows.at(-1)!.offers).toEqual({ amounts: [1, 2], unit: "tbsp" });
    });

    it("F6: without a fat named, the restaurant's oil stays; oil named replaces it", () => {
      const fat = (t: string, foods: ReturnType<typeof f>[]) => {
        const list = refineDescribed(t, foods);
        return list.reduce((a, x) => a + (addedFat(x, { ...rowFor(split[0]!, everydayForms("barbecue chicken")[0]!.food).food, name: x.name })?.tbsp ?? 0), 0);
      };
      expect(fat("restaurant bbq chicken", [f("bbq chicken")])).toBe(1);
      expect(fat("restaurant bbq chicken with oil", [f("bbq chicken"), f("olive oil")])).toBe(0);
      expect(fat("restaurant bbq chicken with peanut butter", [f("bbq chicken"), f("peanut butter")])).toBeGreaterThan(0);
    });

    it.each([
      ["as one food", [f("steak"), f("buttered toast")]],
      ["with the butter on its own", [f("steak"), f("toast"), f("butter")]],
      ["with the butter left out", [f("steak"), f("toast")]],
    ])("F6: restaurant steak and buttered toast, %s: the steak keeps its oil, the toast gets only butter", (_, foods) => {
      const g = (name: string): FoodItem => ({ id: name, source: "usda", sourceId: name, name, servingLabel: "100 g", servingGrams: 100, calories: 200, protein: 20, generic: true });
      const out = refineDescribed("restaurant steak and buttered toast", foods);
      expect(out.map((x) => x.name)).toEqual(["steak", "toast", "butter"]);
      expect(out[2]).toMatchObject({ amount: 1, unit: "tbsp", typical: true, offers: [1, 2] });
      const entries = ["Beef, steak, grilled", "Bread, white, toasted", "Butter"];
      expect(out.map((x, i) => addedFat(x, g(entries[i]!)))).toEqual([{ tbsp: 1, why: "restaurant" }, null, null]);
    });

    it.each<[string, string[], string[]]>([
      ["buttered toast and a restaurant steak", ["buttered toast", "steak"], []],
      ["restaurant steak, toast and butter", ["steak", "toast", "butter"], []],
      ["restaurant steak with butter and toast", ["steak", "butter", "toast"], ["steak"]],
      ["restaurant salmon, cooked in butter", ["salmon", "butter"], ["salmon"]],
      ["restaurant steak with mushrooms in butter", ["steak", "mushrooms", "butter"], ["steak", "mushrooms"]],
      ["restaurant salmon and chicken with olive oil", ["salmon", "chicken", "olive oil"], ["chicken"]],
      ["restaurant chicken sandwich with avocado and butter; shrimp from a restaurant", ["chicken sandwich", "avocado", "butter", "shrimp"], ["grilled chicken"]],
      ["restaurant steak in oil", ["steak"], []],
    ])("F6: %s: the fat replaces the oil of %s only", (t, names, want) => {
      expect(refineDescribed(t, names.map((n) => f(n))).filter((x) => x.fatNamed).map((x) => x.name)).toEqual(want);
    });

    it("B3: deli meat is 3 oz at a restaurant, 2 oz at home; thick spreads 2 tbsp, thin ones 1", () => {
      const foods = [f("turkey"), f("hummus"), f("mustard"), f("bread")];
      const rest = [["hummus", 2, "tbsp"], ["mustard", 1, "tbsp"], ["sandwich bread", 2, "slice"]];
      expect(amounts("restaurant turkey sandwich with hummus and mustard", foods)).toEqual([["deli turkey", 3, "oz"], ...rest]);
      expect(amounts("turkey sandwich with hummus and mustard", foods)).toEqual([["deli turkey", 2, "oz"], ...rest]);
      expect(buildFoods(sandwichBuild("ham sandwich")!, { ...f("x"), restaurant: true })[1]).toMatchObject({ name: "ham", amount: 3 });
      expect(buildFoods(sandwichBuild("lox on a bagel")!, { ...f("x"), restaurant: true })[1]).toMatchObject({ name: "smoked salmon", amount: 2 });
    });

    it("B1: distinct chicken choices; repeats, whole sandwiches and chips aren't among them", () => {
      const g = (name: string): FoodItem => ({ id: name, source: "usda", sourceId: name, name, servingLabel: "100 g", servingGrams: 100, calories: 180, protein: 25, generic: true });
      const parts = ["back, meat only", "breast, meat only", "thigh, meat only", "wing, meat and skin"];
      const found = [...parts.map((p) => g(`Chicken, broiler, rotisserie, BBQ, ${p}`)), g("Barbecue chicken sandwich, on white bun"), g("Barbecue Chicken Skin Chips"), g("Chicken Barbecue Sauce")];
      expect(distinctChoices(f("bbq chicken"), found).map((c) => c.label).slice(0, 5)).toEqual(["BBQ chicken", "Pulled chicken breast", "Grilled chicken breast", "Rotisserie chicken breast", "Breaded chicken fillet"]);
      expect(distinctChoices(f("bbq chicken"), found)).toHaveLength(6);
      // Foods without a list of their own: one of each form.
      const pork = ["Pork, loin, roasted", "Pork, shoulder, roasted", "Pork loin, cooked, roasted", "Pork, loin, fried"].map(g);
      expect(distinctChoices(f("pork"), pork).map((c) => c.food.name)).toEqual(["Pork, loin, roasted", "Pork, shoulder, roasted", "Pork, loin, fried"]);
    });

    it("B1: every choice is at the dish's amount, also where USDA's only slice is huge", () => {
      const bread = refineDescribed(text, split).find((x) => x.name === "sandwich bread")!;
      for (const c of everydayForms("sandwich bread")) {
        const k = kcal(rowFor(bread, c.food));
        expect(k, c.label).toBeGreaterThan(120);
        // USDA's medium slice of sourdough is a big one (B1: always the middle size).
        expect(k, c.label).toBeLessThan(/sourdough/i.test(c.label) ? 350 : 220);
      }
    });

    it("B3 wins over L10's general sizes in a sandwich; a bowl keeps L10's", () => {
      const foods = [f("chicken"), f("avocado"), f("tomato"), f("onion")];
      expect(amounts("chicken sandwich with avocado, tomato and onion", [f("chicken sandwich"), ...foods.slice(1)])).toEqual([["sandwich bread", 2, "slice"], ["grilled chicken", 3, "oz"], ["avocado", 3, "slice"], ["tomato", 2, "slice"], ["onion", 2, "ring"]]);
      expect(amounts("bowl with chicken, avocado, tomato and onion", foods)).toEqual([["chicken", 4, "oz"], ["avocado", 0.25, "cup"], ["tomato", 0.25, "cup"], ["onion", 2, "tbsp"]]);
    });

    it("B3: 3 oz at home, a roll or wrap is one, two meats share, and amounts the user wrote are kept (P3)", () => {
      const home = amounts("bbq chicken sandwich with veggies and american cheese", [f("bbq chicken sandwich"), f("veggies"), f("american cheese")]);
      expect(home).toEqual([["sandwich bread", 2, "slice"], ["bbq chicken", 3, "oz"], ["lettuce", 0.5, "cup"], ["tomato", 2, "slice"], ["onion", 2, "ring"], ["american cheese", 1, "slice"]]);
      expect(amounts("teriyaki chicken wrap with veggies", [f("teriyaki chicken wrap"), f("veggies")])[0]).toEqual(["flour tortilla", 1, null]);
      expect(amounts("bbq chicken sandwich with avocado on the side", [f("bbq chicken sandwich"), f("avocado", 2, "slices")])[1]).toEqual(["avocado", 2, "slices"]);
      expect(amounts("2 bbq chicken sandwiches with avocado", [f("bbq chicken sandwich", 2), f("avocado")])).toEqual([["sandwich bread", 4, "slice"], ["bbq chicken", 6, "oz"], ["avocado", 6, "slice"]]);
      const shared = amounts("sandwich with bbq chicken, pulled pork and a coffee", [f("sandwich"), f("bbq chicken"), f("pulled pork"), f("coffee", 1)]);
      expect(shared).toEqual([["sandwich bread", 2, "slice"], ["bbq chicken", 1.5, "oz"], ["pulled pork", 1.5, "oz"], ["coffee", 1, null]]);
      const restaurant = buildFoods(sandwichBuild("chicken panini")!, { ...f("x"), restaurant: true });
      expect(restaurant[1]).toMatchObject({ name: "grilled chicken", amount: 4, unit: "oz" });
    });

    it("B3: butter only when the bread is buttered", () => {
      const butter = (t: string) => made(t, [f("bbq chicken sandwich"), f("avocado")]).some((x) => x.name === "butter");
      for (const t of ["bread that was buttered", "buttered bread", "a toasted with butter bun", "buttery bread"]) expect(butter(`bbq chicken sandwich with avocado, ${t}`), t).toBe(true);
      for (const t of ["bread", "unbuttered bread", "peanut butter", "butter lettuce"]) expect(butter(`bbq chicken sandwich with avocado, ${t}`), t).toBe(false);
    });

    it("B4: bread and cheese in a sandwich are the everyday kinds; rye only when named", () => {
      expect(everydayForms("sandwich bread").slice(0, 2).map((c) => c.food.name)).toEqual(["Bread, white", "Bread, whole wheat"]);
      expect(everydayForms("cheddar cheese").slice(0, 2).map((c) => c.label)).toEqual(["Cheddar", "American"]);
      expect(searchBuild("ham and cheese sandwich")!.parts.map((p) => p.name)).toEqual(["sandwich bread", "ham", "cheddar cheese", "mayonnaise"]);
      expect(amounts("bbq chicken sandwich with avocado and rye bread", [f("bbq chicken sandwich"), f("avocado"), f("rye bread")]).at(-1)).toEqual(["rye bread", 2, "slice"]);
    });

    it("B5: 2 tbsp of the sauce when the entry has none", () => {
      const sauce = (name: string, entry: string, tbsp?: number) => {
        const s = addedSauce({ name, sauce: tbsp }, { name: entry });
        return s && [s.food.name, s.tbsp];
      };
      expect(sauce("bbq chicken", "Chicken, broilers or fryers, breast, meat only, cooked, grilled")).toEqual(["Barbecue sauce", 2]);
      expect(sauce("bbq chicken", "Chicken, broiler, rotisserie, BBQ, breast, meat only")).toEqual(["Barbecue sauce", 2]);
      expect(sauce("teriyaki chicken", "Chicken breast, grilled without sauce")).toEqual(["Teriyaki sauce", 2]);
      expect(sauce("buffalo chicken", "Chicken fillet, breaded")).toEqual(["Buffalo sauce", 2]);
      for (const has of ["Barbecue chicken", "Shredded Chicken In BBQ Sauce", "Chicken breast, grilled with sauce"]) expect(sauce("bbq chicken", has), has).toBeNull();
      for (const other of ["chicken", "barbecue sauce", "bbq rub chicken"]) expect(sauce(other, "Chicken, grilled"), other).toBeNull();
      // Listed by the user: counted once, 2 tbsp.
      const out = refineDescribed("bbq chicken sandwich with avocado and bbq sauce", [f("bbq chicken sandwich"), f("avocado"), f("bbq sauce")]);
      expect(out.map((x) => [x.name, x.amount, x.sauce])).toEqual([["bbq chicken", 3, 0], ["avocado", 3, undefined], ["bbq sauce", 2, undefined], ["sandwich bread", 2, undefined]]);
    });
  });

  describe("S-018: 2 sushi rolls", () => {
    it("2 whole rolls of 8 pieces, about 500 kcal for a California roll, marked to check", async () => {
      const [r] = await describeIt("2 california rolls", [["california roll", null, 2, null]]);
      const line = await row(r!.results.find((f) => f.name === "Sushi roll, California")!, r!.item);
      expect(line).toMatchObject({ amount: "2", unit: "roll, 8 pieces", typical: true });
      expect(kcal(line)).toBeGreaterThan(400);
      expect(kcal(line)).toBeLessThan(550);
    });

    it.each<[string, Split]>([
      ["the unit in the name", ["sushi roll", null, 2, null]],
      ["the unit apart", ["sushi", null, 2, "roll"]],
    ])("every USDA sushi roll offered counts whole rolls (%s)", async (_, split) => {
      const [r] = await describeIt("2 sushi rolls", [split]);
      const rolls = r!.results.filter((f) => f.generic && /^Sushi roll/.test(f.name)).slice(0, 3);
      expect(rolls).toHaveLength(3);
      for (const f of rolls) expect(kcal(await row(f, r!.item))).toBeGreaterThan(350);
    });

    it("2 pieces are 2 pieces, and USDA's own roll is used when it lists one", async () => {
      const [r] = await describeIt("2 pieces of sushi roll", [["sushi roll", null, 2, "piece"]]);
      const food = r!.results.find((f) => /^Sushi roll/.test(f.name))!;
      expect(await row(food, r!.item)).toMatchObject({ amount: "2", unit: "piece", typical: false });
      const listed = withPortions(newLine("k", food, { amount: 2, unit: null, name: "sushi roll" }), [{ label: "1 piece", grams: 30 }, { label: "1 roll", grams: 200 }]);
      expect(listed).toMatchObject({ amount: "2", unit: "roll", typical: false });
    });

    const generic = (name: string): FoodItem => ({ id: "usda:1", source: "usda", sourceId: "1", name, servingLabel: "100 g", servingGrams: 100, calories: 250, protein: 8, generic: true });
    const p = (label: string, grams: number) => ({ label, grams });
    // USDA's real portions, in its order.
    it.each([
      ["bagel", "Bagel", [p("1 Bagel Thin", 46), p("1 miniature", 26), p("1 small", 69), p("1 regular", 105), p("1 large", 131)], 105],
      ["burrito", "Burrito", [p("1 cup", 120), p("1 miniature", 95), p("1 small/regular", 190), p("1 large", 285)], 190],
      ["turkey sandwich", "Turkey sandwich on wheat", [p("1 large", 175), p('1 regular or 6" submarine', 175), p("1 miniature/slider", 60), p("1 regular", 115)], 115],
      ["blueberry muffin", "Muffins, blueberry, commercially prepared", [p("1 extra large", 168), p("1 muffin", 31), p('1 mini (1-1/4" dia)', 17), p("1 medium", 113)], 113],
    ])("a %s is a whole regular one, not a mini", (name, food, portions, grams) => {
      for (const unit of [null, name.split(" ").at(-1)!]) {
        const line = withPortions(newLine("k", generic(food), { amount: 1, unit, name }), portions);
        expect(line.units.find((o) => o.unit === line.unit)!.grams).toBe(grams);
        expect(line).toMatchObject({ amount: "1", typical: false });
      }
      const large = portions.find((x) => /^1 (extra )?large$/.test(x.label))!;
      expect(withPortions(newLine("k", generic(food), { amount: 1, unit: "large", name }), portions).units.find((o) => o.grams === large.grams)).toBeTruthy();
    });

    it.each([
      ["pizza", "Pizza, cheese", [p('1 pizza (12" dia)', 1188), p("1 piece", 108)], "piece"],
      ["chocolate cake", "Cake, chocolate", [p("1 cake", 900), p("1 piece/slice, any size", 109)], "piece/slice, any size"],
    ])("a %s is asked in slices, starting at 2, never logged whole (L6)", (name, food, portions, unit) => {
      expect(withPortions(newLine("k", generic(food), { amount: 1, unit: null, name }), portions)).toMatchObject({ amount: "2", unit, typical: true });
      expect(withPortions(newLine("k", generic(food), { amount: 3, unit: "slice", name }), portions)).toMatchObject({ amount: "3", unit, typical: false });
    });
  });
});

describe("S-020 (N1, P1): pizza slices and milk", () => {
  it("Day details shows their sodium and saturated fat; what USDA doesn't report is partial data", async () => {
    const { default: fx } = await import("./__fixtures__/nutrients74.json");
    const { addedMealEntry } = await import("@/utils/addedMeal");
    const { applyPortion } = await import("@/utils/foodSearch");
    const { dayNutrients } = await import("@/utils/dayNutrients");
    const food = (id: "2708640" | "2705386", grams: number, label: string) => ({ food: applyPortion(normalizeUsda(fx.search[id] as Parameters<typeof normalizeUsda>[0])!, { label, grams }), servings: 1 });
    const entry = addedMealEntry({ dateKey: "2026-12-27", name: "", lines: [food("2708640", 176, "2 slices"), food("2705386", 244, "1 cup")], made: 1, ate: 1 });
    const rows = dayNutrients({ meals: [], tracking: undefined, snackLogs: [entry], targets: { calories: 2000, protein: 125, carbs: 200, fat: 67 }, age: 35, sex: "male" });
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect(row("sodium").logged).toBeCloseTo(620 * 1.76 + 39 * 2.44, 0);
    expect(row("saturatedFat").logged).toBeCloseTo(5.092 * 1.76 + 1.11 * 2.44, 1);
    expect([row("sodium").partial, row("saturatedFat").partial, row("fiber").partial]).toEqual([false, false, false]);
    expect(row("addedSugar")).toMatchObject({ partial: true, status: null });
  });
});

describe("S-024 (P8, D7): only dinner left, 926 kcal left for the day", () => {
  it("names the meal and shows the change, bigger or smaller", () => {
    expect(rebalanceOffer([{ slot: "dinner", before: 650, after: 926 }], { target: 2200, eaten: 1274 })).toEqual({
      text: "Only dinner left. Make it bigger? Dinner: 650 → 926 kcal",
      yes: "Make it bigger",
      no: "Keep it",
    });
    expect(rebalanceOffer([{ slot: "dinner", before: 1436, after: 926 }], { target: 2200, eaten: 1274 })!.text).toBe("Only dinner left. Make it smaller? Dinner: 1,436 → 926 kcal");
  });

  const rest = (dinner: number, snack: number) => [{ slot: "dinner" as const, before: 650, after: dinner }, { slot: "snack" as const, before: 200, after: snack }];

  it("D7: 538 + 768 eaten, dinner and snack cover the rest: no message, up to 100 kcal either way", () => {
    const eaten = 538 + 768;
    for (const off of [0, 100, -100]) {
      expect(dayGap(eaten + 850 + off, eaten, 850)).toBe(off);
      expect(rebalanceOffer(rest(650 + off, 200), { target: eaten + 850 + off, eaten })).toBeNull();
    }
    expect(rebalanceOffer([], { target: 2200, eaten })).toBeNull();
  });

  it("D7: a real 300 kcal gap: one offer that names dinner and snack", () => {
    expect(rebalanceOffer(rest(880, 270), { target: 2456, eaten: 1306 })).toEqual({
      text: "Dinner and snack left. Make them bigger? Dinner 650 → 880, snack 200 → 270 kcal",
      yes: "Make them bigger",
      no: "Keep them",
    });
    expect(rebalanceOffer(rest(430, 120), { target: 1856, eaten: 1306 })!.text).toBe("Dinner and snack left. Make them smaller? Dinner 650 → 430, snack 200 → 120 kcal");
    expect(rebalanceOffer(rest(950, 200), { target: 2456, eaten: 1306 })!.text).toBe("Dinner and snack left. Make dinner bigger? Dinner 650 → 950 kcal");
    // The meals can't move that way: nothing to offer.
    expect(rebalanceOffer(rest(650, 200), { target: 2456, eaten: 1306 })).toBeNull();
    expect(rebalanceOffer(rest(600, 180), { target: 2456, eaten: 1306 })).toBeNull();
  });

  it("a locked lunch keeps its calories, so dinner isn't the only meal left", () => {
    expect(rebalanceOffer([{ slot: "dinner", before: 600, after: 800 }], { target: 2000, eaten: 600, fixed: 600 })!.text).toBe("Make dinner bigger? Dinner: 600 → 800 kcal");
  });

  it("D7: a meal's own note follows the day: silent within 100 kcal, never more than the day is missing", () => {
    const m = { ...meal("dinner", byName("Turkey & Black Bean Chili")), portion: { multipliers: {}, target: { calories: 1300 }, kcalGap: -720, fits: false } } as unknown as PlannedMeal;
    expect(fitNotice(m)).toBe("This meal is about 720 kcal under your target.");
    expect(fitNotice(m, 100)).toBeNull();
    expect(fitNotice(m, -400)).toBeNull();
    expect(fitNotice(m, 300)).toBe("This meal is about 300 kcal under your target.");
  });

  it("D7 on a real day: meals logged as planned and eaten instead; a Yes closes the gap by shares, Undo puts it back", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { previewRebalance } = await import("@/store/useAppStore");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const today = toDateKey(new Date());
    const get = () => useAppStore.getState();
    useAppStore.setState({ todayDateKey: today, lockedMeals: [], lockedDays: [] });
    expect(get().generateDay(today).ok).toBe(true);
    const at = (slot: MealSlotId, meals = get().dailyPlans[today]!) => meals.find((m) => m.slot === slot)!;
    const share = (slot: MealSlotId, meals?: PlannedMeal[]) => at(slot, meals).portion!.target.calories;
    const before = get().dailyPlans[today]!;
    // The same plates; a packaged snack's whole units leave a few kcal of rounding in the targets.
    const unchanged = () => {
      for (const slot of ["dinner", "snack"] as const) {
        expect(at(slot).recipe.id).toBe(at(slot, before).recipe.id);
        expect(Math.abs(share(slot) - share(slot, before))).toBeLessThanOrEqual(5);
      }
    };
    const planned = share("breakfast") + share("lunch");
    for (const [slot, calories] of [["breakfast", 300], ["lunch", planned - 600]] as const) {
      get().ateSomethingElse(today, slot, { status: "custom", note: "Something", loggedAt: new Date().toISOString(), date: today, slot, source: "manual", portionMultiplier: 1, calories, protein: 20, carbs: 20, fat: 10, fiber: 2 });
    }
    unchanged();
    const preview = previewRebalance(get(), today, get().dailyPlans[today]!);
    expect(share("dinner", preview.meals)).toBeGreaterThan(share("dinner"));
    for (const t of preview.targets) get().setRebalance(today, t, true);
    expect(share("dinner")).toBe(share("dinner", preview.meals));
    for (const t of preview.targets) get().setRebalance(today, t, false);
    unchanged();
  });

  it("the numbers are what a Yes really does, in both directions; Keep it and Undo change nothing", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { previewRebalance } = await import("@/store/useAppStore");
    const { useAppStore, reset } = await loadStore({ snacksPerDay: 0, assumeMeals: false });
    const today = toDateKey(new Date());
    const get = () => useAppStore.getState();
    const dinner = (meals = get().dailyPlans[today]!) => Math.round(mealMacrosWithBeverage(meals.find((m) => m.slot === "dinner")!).calories);
    for (const [calories, extra, way] of [[1600, 674, "bigger"], [2701, 2351, "smaller"]] as const) {
      reset();
      useAppStore.setState({ targets: { ...get().targets, calories } });
      useAppStore.setState({ todayDateKey: today, lockedMeals: [], lockedDays: [] });
      expect(get().generateDay(today).ok).toBe(true);
      get().replaceMealSlot(today, "dinner", allRecipes(null).find((r) => r.name === "Chicken Burrito Bowl")!.id);
      for (const slot of ["breakfast", "lunch"] as const) get().setMealTracking(today, slot, { status: "skipped", loggedAt: new Date().toISOString() });
      get().addSnackLog(today, { status: "custom", note: "Extra", loggedAt: "2026-12-31T15:00:00.000Z", calories: extra, protein: 5 });
      const before = dinner();
      const preview = previewRebalance(get(), today, get().dailyPlans[today]!);
      const after = dinner(preview.meals);
      expect(dinner()).toBe(before); // asking changes nothing
      expect(rebalanceOffer([{ slot: "dinner", before, after }], { target: calories, eaten: extra })!.text).toContain(`Make it ${way}?`);
      for (const t of preview.targets) get().setRebalance(today, t, true);
      expect(dinner()).toBe(after);
      for (const t of preview.targets) get().setRebalance(today, t, false);
      expect(dinner()).toBe(before);
    }
  });
});

describe("S-026 (L9): a meal saved for tracking only", () => {
  /** Found in USDA as the list does it, at the amounts eaten. */
  const bagel = async () => {
    const { savedMealFrom } = await import("@/utils/savedMeals");
    const { usdaRows } = await import("@/utils/__tests__/savedMealFixture");
    return { rows: usdaRows, saved: savedMealFrom({ name: "Smoked salmon bagel with cream cheese", slot: "breakfast", lines: usdaRows }, "m1", "2027-01-01T08:00:00.000Z") };
  };

  it("keeps its foods, amounts and nutrients, and logs them in one tap", async () => {
    const { savedMealEntry } = await import("@/utils/savedMeals");
    const { addedMealEntry } = await import("@/utils/addedMeal");
    const { rows, saved } = await bagel();
    const entry = savedMealEntry("2027-01-01", "breakfast", saved);
    const first = addedMealEntry({ dateKey: "2027-01-01", slot: "breakfast", name: saved.name, lines: rows, made: 1, ate: 1 });
    expect({ ...entry, loggedAt: "" }).toEqual({ ...first, loggedAt: "" });
    expect(entry.foods!.map((f) => [f.name, f.amount, f.unit])).toEqual([["Bagel", 1, "regular"], ["Salmon, smoked", 2, "oz"], ["Cream cheese", 2, "tbsp"]]);
    expect(entry.micros!.sodium).toBeGreaterThan(500);
  });

  it("comes up first by its name, typed in part or described in full", async () => {
    const { matchingSavedMeals, takeSavedMeal } = await import("@/utils/savedMeals");
    const { saved } = await bagel();
    const meals = [saved];
    for (const q of ["smok", "salmon bagel", "Smoked salmon bagel", "bagel with smoked salmon and cream cheese", "I had a smoked salmon bagel with cream cheese for breakfast"]) {
      expect(matchingSavedMeals(q, meals), q).toEqual(meals);
    }
    for (const q of ["", "a", "blueberry bagel", "2 smoked salmon bagels with cream cheese"]) expect(takeSavedMeal(q, meals), q).toBeNull();
    for (const q of ["", "blueberry bagel"]) expect(matchingSavedMeals(q, meals), q).toEqual([]);
    expect(takeSavedMeal("my smoked salmon bagel with cream cheese", meals)!.rest).toBe("");
    expect(takeSavedMeal("smoked salmon bagel with cream cheese and a coffee", meals)!.rest).toBe("a coffee");
    expect(takeSavedMeal("2 eggs, a smoked salmon bagel with cream cheese, and milk", meals)!.rest).toBe("2 eggs, milk");
    // Part of another food.
    expect(takeSavedMeal("chicken salad", [{ ...saved, name: "Salad" }])).toBeNull();
    expect(takeSavedMeal("salad without dressing", [{ ...saved, name: "Salad" }])).toBeNull();
  });

  it("is never planned: not by a day, a month, a swap or the automatic plan, and not bought", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { groceriesFromMeals } = await import("@/utils/grocery");
    const { recipesForSwap, searchSwapRecipes } = await import("@/utils/swapRecipes");
    const { useAppStore } = await loadStore();
    const today = toDateKey(new Date());
    const get = () => useAppStore.getState();
    const { rows, saved } = await bagel();
    useAppStore.setState({ todayDateKey: today, savedSnacks: [], userRecipes: [], autoPlannedDateKey: null });
    const plans = () => {
      expect(get().planTodayIfEmpty()).toBe(true);
      get().generateMonth(new Date());
      get().regenerateSlot("breakfast", today);
      return Object.values(get().dailyPlans).flat();
    };
    // One for every meal, so it would fit anywhere a recipe does.
    for (const slot of ["breakfast", "lunch", "dinner", "snack"] as const) get().saveTrackingMeal({ name: `${saved.name} ${slot}`, slot, lines: rows });
    expect(get().savedSnacks).toHaveLength(4);
    expect(get().userRecipes).toEqual([]);
    const planned = plans();
    expect(planned.length).toBeGreaterThan(20);
    expect(planned.filter((m) => m.recipe.name.startsWith(saved.name))).toEqual([]);
    expect(groceriesFromMeals(planned).filter((g) => /salmon, smoked/i.test(g.name))).toEqual([]);
    const pool = allRecipes(get().userRecipes);
    expect(pool.some((r) => r.name.startsWith(saved.name))).toBe(false);
    for (const m of planned.slice(0, 4)) {
      expect(recipesForSwap(pool, m).some((r) => r.name.startsWith(saved.name))).toBe(false);
      expect(searchSwapRecipes(pool, m, saved.name)).toEqual([]);
    }
  });

  it("can be renamed, changed, switched to Can be planned, or deleted", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore();
    const get = () => useAppStore.getState();
    const { rows, saved } = await bagel();
    useAppStore.setState({ savedSnacks: [{ id: "s1", name: "My bar", calories: 210, protein: 20 }], userRecipes: [] });
    const { id } = get().saveTrackingMeal({ name: saved.name, slot: "breakfast", lines: rows });
    // The same name again replaces it; other snacks stay.
    expect(get().saveTrackingMeal({ name: saved.name.toUpperCase(), slot: "breakfast", lines: rows }).id).toBe(id);
    expect(get().savedSnacks.map((s) => s.id)).toEqual(["s1", id]);
    get().editTrackingMeal(id, { name: "Deli bagel", lines: rows.slice(0, 2) });
    const edited = get().savedSnacks[1]!;
    expect(edited).toMatchObject({ id, name: "Deli bagel", meal: { slot: "breakfast" } });
    expect(edited.calories).toBeLessThan(saved.calories);
    const recipe = get().planTrackingMeal(id)!;
    expect(recipe).toMatchObject({ name: "Deli bagel", mealSlots: ["breakfast"], calories: edited.calories, isUserRecipe: true });
    expect(get().userRecipes).toEqual([recipe]);
    expect(get().savedSnacks.map((s) => s.id)).toEqual(["s1"]);
    const again = get().saveTrackingMeal({ name: "Deli bagel", slot: "lunch", lines: rows });
    get().deleteSavedSnack(again.id);
    expect(get().savedSnacks.map((s) => s.id)).toEqual(["s1"]);
  });

  it("starts on For tracking only for a restaurant or a bought meal", async () => {
    const { tracksByDefault } = await import("@/utils/savedMeals");
    const { rows } = await bagel();
    const of = (over: Partial<Parameters<typeof tracksByDefault>[0]>) => tracksByDefault({ bought: false, restaurant: false, name: "", foods: rows.map((r) => r.food), ...over });
    expect(of({})).toBe(false);
    expect([of({ bought: true }), of({ restaurant: true }), of({ name: "Panera bagel" })]).toEqual([true, true, true]);
    expect(of({ foods: [{ ...rows[0]!.food, generic: true, name: "Fast foods, hamburger" }] })).toBe(true);
  });

  it("edited without a change, every food keeps its amount and nutrition", async () => {
    const { scannedLine } = await import("@/utils/mealBuilder");
    const { rows } = await bagel();
    for (const r of rows) {
      const back = sizedLine(scannedLine("k", r))!;
      expect([back.amount, back.unit]).toEqual([r.amount, r.unit]);
      expect(Math.abs(back.food.calories * back.servings - r.food.calories * r.servings), r.food.name).toBeLessThanOrEqual(1);
    }
  });
});
