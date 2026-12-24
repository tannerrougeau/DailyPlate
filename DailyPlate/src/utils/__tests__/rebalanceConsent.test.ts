import "@/test/pinnedClock";
import { describe, expect, it } from "vitest";
import type { DailyTargets, MealSlotId, PlannedMeal, Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import { allRecipes } from "@/recipes/recipePool";
import { buildCalorieRecommendation, targetsWithCalories } from "@/utils/adaptiveTdee";
import {
  generateDayPlan,
  maxEventsInAnyWindow,
  pickRecipeForSlot,
  type GenerateOptions,
} from "@/utils/generateDayPlan";
import { batchAlreadyCooked } from "@/utils/grocery";
import { MACRO_SPLIT_OPTIONS, splitRemainingMacros } from "@/utils/macroSplit";
import { applyGoalPortions } from "@/utils/mealPortions";
import {
  MEAL_CEILING_SHARE,
  freedShareMoves,
  freedShareNote,
  mealAboveCeiling,
  mealSetupKey,
  shouldAskMealCeiling,
  slotShares,
  splitMealTargets,
  type MealTargetSlot,
} from "@/utils/mealTargets";
import { analyzePersonalizationSignals } from "@/utils/personalizationEngine";
import { buildRecipePreferenceInsight } from "@/utils/recipePreferenceSync";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { calorieFloor, calorieFloorApplies, computeDailyTargets } from "@/utils/tdee";

const mySetup: DailyTargets = { calories: 2263, protein: 170, carbs: 220, fat: 78, fiber: 32 };
const cooked = (...slots: MealSlotId[]): MealTargetSlot[] => slots.map((slot) => ({ slot, kind: "cooked" }));
const kcalSum = (parts: Partial<Record<MealSlotId, DailyTargets>>) =>
  Object.values(parts).reduce((a, t) => a + (t?.calories ?? 0), 0);
const light = { breakfast: "light" as const };

describe("A1 / D4: a filled snack keeps its fill when other items count first", () => {
  const base = splitMealTargets({ daily: mySetup, slots: cooked("breakfast", "dinner", "snack"), sizes: light });

  it("a 150 kcal drink: snack stays at 400, the main meals absorb it", () => {
    const withDrink = splitMealTargets({
      daily: mySetup,
      slots: cooked("breakfast", "dinner", "snack"),
      sizes: light,
      drinks: { calories: 150 },
    });
    expect(base.snack!.calories).toBe(400);
    expect(withDrink.snack!.calories).toBe(400);
    expect(withDrink.breakfast!.calories + withDrink.dinner!.calories).toBe(mySetup.calories - 150 - 400);
  });

  it("a logged 700 kcal breakfast: snack stays at 400, dinner gets the rest", () => {
    const parts = splitMealTargets({
      daily: mySetup,
      slots: [
        { slot: "breakfast", kind: "fixed", nutrition: { calories: 700, protein: 40, carbs: 60, fat: 30, fiber: 5 } },
        ...cooked("dinner", "snack"),
      ],
      sizes: light,
    });
    expect(parts.snack!.calories).toBe(400);
    expect(parts.dinner!.calories).toBe(mySetup.calories - 700 - 400);
  });

  it("a snack not filled (no main meal skipped) is unchanged: 10% of what's left", () => {
    const parts = splitMealTargets({
      daily: { ...mySetup, calories: 2000 },
      slots: cooked("breakfast", "lunch", "dinner", "snack"),
      drinks: { calories: 200 },
    });
    expect(parts.snack!.calories).toBe(180);
    expect(kcalSum(parts)).toBe(1800);
  });
});

describe("D4: where freed calories went, and Decline", () => {
  const slots: MealSlotId[] = ["breakfast", "dinner", "snack"];

  it("the note names the meals and amounts", () => {
    const { moves, total } = freedShareMoves(slots, light, mySetup.calories);
    expect(total).toBeGreaterThan(0);
    expect(moves.map((m) => m.slot)).toEqual(expect.arrayContaining(["snack", "dinner"]));
    // The Light breakfast gets part of lunch's share itself; that isn't calories moved to it.
    expect(moves.map((m) => m.slot)).not.toContain("breakfast");
    expect(moves.reduce((a, m) => a + m.kcal, 0)).toBeLessThan(total);
    const note = freedShareNote(slots, light, mySetup.calories, false)!;
    expect(note).toMatch(/^Light breakfast and no lunch: about [\d,]+ kcal moved to your /);
    expect(note).toMatch(/snack \(\+[\d,]+\)/);
    expect(note).toMatch(/dinner \(\+[\d,]+\)/);
  });

  it("declined: each meal keeps its own size and the day ends lower", () => {
    const parts = splitMealTargets({ daily: mySetup, slots: cooked(...slots), sizes: light, declineFreed: true });
    expect(Math.abs(parts.breakfast!.calories - 0.15 * mySetup.calories)).toBeLessThanOrEqual(1);
    expect(Math.abs(parts.dinner!.calories - 0.325 * mySetup.calories)).toBeLessThanOrEqual(1);
    expect(Math.abs(parts.snack!.calories - 0.1 * mySetup.calories)).toBeLessThanOrEqual(1);
    expect(kcalSum(parts)).toBeLessThan(mySetup.calories - 900);
    expect(freedShareNote(slots, light, mySetup.calories, true)).toMatch(/aren't planned, so today ends about [\d,]+ kcal lower\.$/);
  });

  it("no note when nothing is freed (every meal eaten at normal size, or only a Large meal)", () => {
    expect(freedShareNote(["breakfast", "lunch", "dinner", "snack"], {}, 2000, false)).toBeNull();
    expect(freedShareNote(["breakfast", "lunch", "dinner", "snack"], { dinner: "large" }, 2000, false)).toBeNull();
  });
});

describe("D3: a Large meal's extra comes from the other main meals first", () => {
  it("snacks keep their share; breakfast and lunch give up the extra; the day adds up", () => {
    const normal = splitMealTargets({ daily: { ...mySetup, calories: 2000 }, slots: cooked("breakfast", "lunch", "dinner", "snack") });
    const large = splitMealTargets({
      daily: { ...mySetup, calories: 2000 },
      slots: cooked("breakfast", "lunch", "dinner", "snack"),
      sizes: { dinner: "large" },
    });
    expect(large.snack!.calories).toBe(normal.snack!.calories);
    expect(large.dinner!.calories).toBe(910);
    expect(large.breakfast!.calories).toBeLessThan(normal.breakfast!.calories);
    expect(large.lunch!.calories).toBeLessThan(normal.lunch!.calories);
    expect(kcalSum(large)).toBe(2000);
  });

  it("extra snacks still scale everything evenly", () => {
    const shares = slotShares(["breakfast", "lunch", "dinner", "snack", "snack_2", "snack_3"]);
    expect(shares.snack! / shares.breakfast!).toBeCloseTo(0.1 / 0.25, 6);
  });
});

describe("D9: a single meal above 60% of the day", () => {
  const slots: MealSlotId[] = ["breakfast", "dinner", "snack"];
  const prefs = { sizes: light, declineFreed: false };
  const setup = mealSetupKey(slots, light);

  it("my setup puts dinner just above 60%, so the notice shows", () => {
    const over = mealAboveCeiling(slots, prefs, mySetup.calories)!;
    expect(over.slot).toBe("dinner");
    expect(over.share).toBeGreaterThan(MEAL_CEILING_SHARE);
    expect(shouldAskMealCeiling(over, null, setup)).toBe(true);
  });

  it("Keep is remembered for this setup; asked again on a setup change or a rise of more than 10 points", () => {
    const over = mealAboveCeiling(slots, prefs, mySetup.calories)!;
    const kept = { setup, slot: over.slot, share: over.share, choice: "keep" as const };
    expect(shouldAskMealCeiling(over, kept, setup)).toBe(false);
    expect(shouldAskMealCeiling({ ...over, share: over.share + 0.09 }, kept, setup)).toBe(false);
    expect(shouldAskMealCeiling({ ...over, share: over.share + 0.11 }, kept, setup)).toBe(true);
    expect(shouldAskMealCeiling(over, kept, mealSetupKey(["breakfast", "dinner", "snack", "snack_2"], light))).toBe(true);
    expect(shouldAskMealCeiling(over, kept, mealSetupKey(slots, { breakfast: "normal" }))).toBe(true);
  });

  it("no notice at or below 60%", () => {
    expect(mealAboveCeiling(["breakfast", "lunch", "dinner", "snack"], { sizes: {}, declineFreed: false }, 2000)).toBeNull();
  });

  it("Spread out: snacks already at 400 can't take more, so the excess stays until a snack is added", () => {
    const kcal = mySetup.calories;
    const before = slotShares(slots, { sizes: light, dailyKcal: kcal });
    const spread = slotShares(slots, { sizes: light, dailyKcal: kcal, spread: "dinner" });
    expect(Math.round(before.snack! * kcal)).toBe(400);
    expect(spread).toEqual(before);
    // With the snack Spread out adds, dinner drops to 60% or less and each snack stays at most 400.
    const withSnack: MealSlotId[] = [...slots, "snack_2"];
    const after = slotShares(withSnack, { sizes: light, dailyKcal: kcal, spread: "dinner" });
    expect(after.dinner!).toBeLessThanOrEqual(MEAL_CEILING_SHARE);
    for (const s of ["snack", "snack_2"] as const) expect(after[s]! * kcal).toBeLessThanOrEqual(400 + 1e-6);
    expect(withSnack.reduce((a, s) => a + after[s]!, 0)).toBeCloseTo(1, 9);
  });
});

describe("D10: a skipped meal's calories move only after a Yes", () => {
  it("moved: the open meals share the skipped meal's calories; the day adds up", () => {
    const daily = { ...mySetup, calories: 2000 };
    const before = splitMealTargets({ daily, slots: cooked("breakfast", "lunch", "dinner", "snack") });
    const after = splitMealTargets({ daily, slots: cooked("breakfast", "dinner", "snack"), movedSlots: ["lunch"] });
    expect(after.breakfast!.calories).toBeGreaterThan(before.breakfast!.calories);
    expect(after.dinner!.calories).toBeGreaterThan(before.dinner!.calories);
    // A one-day skip isn't a skipped meal in the setup: no snack fill to 400.
    expect(after.snack!.calories).toBeLessThan(400);
    expect(kcalSum(after)).toBe(2000);
  });

  it("with freed share declined, the Yes still moves that meal's calories to the open meals", () => {
    const daily = { ...mySetup, calories: 2000 };
    const parts = splitMealTargets({
      daily,
      slots: cooked("breakfast", "dinner", "snack"),
      movedSlots: ["lunch"],
      declineFreed: true,
    });
    expect(kcalSum(parts)).toBeGreaterThanOrEqual(1998);
  });

  it("applyGoalPortions leaves the skipped meal as it is", () => {
    const lib = allRecipes([]);
    const pick = (slot: MealSlotId) => lib.find((r) => r.mealSlots.includes(slot as never) && !r.tags.includes("packaged"))!;
    const meals = (["breakfast", "lunch", "dinner"] as const).map((s) => createPlannedMeal(s, pick(s), { scale: 1 }));
    const daily = { ...mySetup, calories: 2000 };
    const sized = applyGoalPortions(meals, daily);
    const moved = applyGoalPortions(sized, daily, { movedSlots: new Set<MealSlotId>(["lunch"]) });
    expect(moved.find((m) => m.slot === "lunch")).toBe(sized.find((m) => m.slot === "lunch"));
    const t = (ms: PlannedMeal[], slot: MealSlotId) => ms.find((m) => m.slot === slot)!.portion!.target.calories;
    expect(t(moved, "dinner")).toBeGreaterThan(t(sized, "dinner"));
  });
});

describe("D7: re-balancing around an added snack", () => {
  it("with a Yes, the logged snack counts first and the open meals get smaller by about that much", () => {
    const lib = allRecipes([]);
    const pick = (slot: MealSlotId) => lib.find((r) => r.mealSlots.includes(slot as never) && !r.tags.includes("packaged"))!;
    const meals = (["breakfast", "lunch", "dinner"] as const).map((s) => createPlannedMeal(s, pick(s), { scale: 1 }));
    const daily = { ...mySetup, calories: 2000 };
    const total = (ms: PlannedMeal[]) => ms.reduce((a, m) => a + m.portion!.target.calories, 0);
    const plain = applyGoalPortions(meals, daily);
    const rebalanced = applyGoalPortions(meals, daily, { extraFixed: { calories: 250, protein: 10 } });
    expect(total(plain) - total(rebalanced)).toBe(250);
  });
});

describe("T8: calorie floor", () => {
  const small = {
    age: 70, sex: "female", heightCm: 150, weightKg: 45, goal: "lose", activityLevel: "sedentary",
    proteinPreference: "recommended", macroSplitPreference: "balanced",
  } as unknown as UserProfile;

  it("never plans below 1,200 kcal for women or 1,500 for men", () => {
    expect(calorieFloor("female")).toBe(1200);
    expect(calorieFloor("male")).toBe(1500);
    expect(computeDailyTargets(small).calories).toBe(1200);
    expect(computeDailyTargets({ ...small, sex: "male" }).calories).toBe(1500);
    expect(calorieFloorApplies(small, 1200)).toBe(true);
    expect(calorieFloorApplies({ ...small, weightKg: 90, heightCm: 180, age: 30, activityLevel: "moderate" }, 2000)).toBe(false);
  });

  it("an applied check-in target and a recommendation never go below the floor either", () => {
    expect(targetsWithCalories({ ...small, sex: "male" }, 1300).calories).toBe(1500);
    const entry = { submittedAt: new Date().toISOString(), weightKg: 45 } as never;
    const rec = buildCalorieRecommendation(small, [entry], 1200, null);
    expect(rec.suggestedCalories).toBeGreaterThanOrEqual(1200);
  });
});

describe("T3: Lower carb label matches the math", () => {
  it("40% carbs and 60% fat of the calories left after protein", () => {
    const opt = MACRO_SPLIT_OPTIONS.find((o) => o.id === "lower_carb")!;
    expect(opt.label).toBe("40/60 Carbs to Fat");
    expect(splitRemainingMacros(1000, "lower_carb")).toEqual({ carbKcal: 400, fatKcal: 600 });
  });
});

describe("G3: a skipped cook day doesn't count as cooked", () => {
  const TODAY = "2026-11-28";
  const skipped = { status: "skipped" as const, loggedAt: "2026-11-28T08:00:00Z" };
  it("today or a past cook day logged as Skipped keeps the batch's groceries", () => {
    expect(batchAlreadyCooked({ dateKey: TODAY, slot: "dinner" }, TODAY, { dinner: skipped })).toBe(false);
    expect(batchAlreadyCooked({ dateKey: "2026-11-27", slot: "dinner" }, TODAY, { dinner: skipped })).toBe(false);
    expect(batchAlreadyCooked({ dateKey: TODAY, slot: "dinner" }, TODAY, { dinner: { ...skipped, status: "all" } })).toBe(true);
    expect(batchAlreadyCooked({ dateKey: "2026-11-27", slot: "dinner" }, TODAY, undefined)).toBe(true);
  });
});

describe("Q3: like message", () => {
  it("says the recipe will be planned more often, nothing broader", () => {
    const recipe = allRecipes([])[0]!;
    const p = { favoriteFoodChips: [], preferredCuisines: [] } as unknown as UserProfile;
    expect(buildRecipePreferenceInsight(recipe, "favorite", p, p).message).toBe("We'll plan this recipe more often.");
  });
});

describe("Q4: at most 2 days in any 7 days", () => {
  const D = "2026-11-28";
  const key = (offset: number) => {
    const d = new Date(`${D}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  it("counts the busiest 7-day window that contains the day", () => {
    expect(maxEventsInAnyWindow([key(-6), key(-1)], D)).toBe(2);
    expect(maxEventsInAnyWindow([key(-7), key(-1)], D)).toBe(1);
    expect(maxEventsInAnyWindow([key(-3), key(3)], D)).toBe(2);
    expect(maxEventsInAnyWindow([key(-4), key(3)], D)).toBe(1);
    expect(maxEventsInAnyWindow([D, key(1)], D)).toBe(1);
  });

  const lib = allRecipes([]);
  const dinner = lib.filter((r) => r.mealSlots.includes("dinner") && !r.tags.includes("packaged"));
  const target = dinner[0]!;
  const base = (over: Partial<GenerateOptions> = {}, dailyPlans: Record<string, PlannedMeal[]> = {}): GenerateOptions => {
    const signals = analyzePersonalizationSignals({ mealTracking: {}, dailyPlans, plannedMeals: [], todayDateKey: key(-10) });
    return {
      dislikedIds: [], dislikedChips: [], dislikedCustom: "", favoriteIds: [], favoriteChips: [], favoriteCustom: "",
      slots: ["dinner"], mealTiming: null, prioritizeMinProtein: false, minimumProteinGrams: null,
      personalization: { profile: { mealTiming: null } as unknown as UserProfile, signals },
      dateKey: D,
      ...over,
    } as GenerateOptions;
  };
  const planned = (offsets: number[], r: Recipe = target) =>
    Object.fromEntries(offsets.map((o) => [key(o), [createPlannedMeal("dinner", r)]]));
  const picks = (opts: GenerateOptions, pool: Recipe[] = dinner, n = 200) => {
    let hits = 0;
    for (let i = 0; i < n; i++) if (pickRecipeForSlot(pool, "dinner", opts, new Set())?.id === target.id) hits++;
    return hits;
  };

  it("2 days in a 7-day window: left out; 2 days spread over 8 days: allowed", () => {
    expect(picks(base({}, planned([-6, -1])))).toBe(0);
    expect(picks(base({}, planned([-7, -1])), [target, dinner[1]!])).toBeGreaterThan(0);
    // Days ahead count too.
    expect(picks(base({}, planned([2, 5])))).toBe(0);
  });

  it("favorites get 3", () => {
    expect(picks(base({ favoriteIds: [target.id] }, planned([-6, -1])), [target, dinner[1]!])).toBeGreaterThan(0);
    expect(picks(base({ favoriteIds: [target.id] }, planned([-6, -3, -1])))).toBe(0);
  });

  it("one batch over 4 days counts as one cook event", () => {
    const batch = Object.fromEntries(
      [-4, -3, -2, -1].map((o, i) => [
        key(o),
        [{ ...createPlannedMeal("dinner", target), mealPrep: { batchId: "b1", portionsCooked: 4, portionIndex: i + 1, source: "weekly_prep" as const } }],
      ]),
    );
    expect(picks(base({}, batch), [target, dinner[1]!])).toBeGreaterThan(0);
  });

  it("loosened only when no other recipe fits", () => {
    expect(picks(base({}, planned([-6, -1])), [target], 5)).toBe(5);
  });

  it("generateDayPlan still builds a day with these options", () => {
    expect(generateDayPlan(lib, base({ slots: ["breakfast", "lunch", "dinner"] }, planned([-6, -1]))).length).toBe(3);
  });
});
