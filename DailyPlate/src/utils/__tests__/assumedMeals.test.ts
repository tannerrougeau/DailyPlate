import "@/test/pinnedClock";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MealSlotId, PlannedMeal } from "@/types";
import type { UserProfile } from "@/types/profile";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { assumedSlots, cutoffMinutes, withAssumed } from "@/utils/assumedMeals";
import { macrosForMeal, sumTrackedMacros } from "@/utils/mealTracking";
import { groceryMealsForDay } from "@/utils/grocery";
import { isLoggedDay } from "@/utils/nextBestStep";
import { completeDays } from "@/utils/targetFollowUp";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const today = "2026-12-14";
const at = (hh: number, mm = 0) => new Date(2026, 11, 14, hh, mm);
const slots: MealSlotId[] = ["breakfast", "lunch", "dinner"];
const meals: PlannedMeal[] = slots.map((slot) =>
  createPlannedMeal(slot, recipeLibrary.find((r) => r.mealSlots.includes(slot as "breakfast"))!),
);
const base = { dateKey: today, todayKey: today, meals, tracking: undefined, settings: {} as Partial<UserProfile> };

describe("D11: meals not marked by a set time are assumed eaten", () => {
  it("breakfast after 11 am, lunch after 4 pm, local time; dinner never", () => {
    expect(assumedSlots({ ...base, now: at(10, 59) })).toEqual([]);
    expect(assumedSlots({ ...base, now: at(11, 0) })).toEqual(["breakfast"]);
    expect(assumedSlots({ ...base, now: at(15, 59) })).toEqual(["breakfast"]);
    expect(assumedSlots({ ...base, now: at(16, 0) })).toEqual(["breakfast", "lunch"]);
    expect(assumedSlots({ ...base, now: at(23, 30) })).toEqual(["breakfast", "lunch"]);
  });

  it("a lunch time the user changed is kept (the 4 pm default only fills in when none was set)", () => {
    expect(assumedSlots({ ...base, settings: { assumeTimes: { lunch: "15:00" } }, now: at(15, 30) })).toEqual(["breakfast", "lunch"]);
    expect(assumedSlots({ ...base, settings: { assumeTimes: { breakfast: "09:00" } }, now: at(15, 30) })).toEqual(["breakfast"]);
  });

  it("D14: after midnight (still the same day until 2 am) the meals stay assumed", () => {
    expect(assumedSlots({ ...base, now: new Date(2026, 11, 15, 1, 30) })).toEqual(["breakfast", "lunch"]);
  });

  it("times are adjustable; a bad value falls back to the default", () => {
    const settings = { assumeTimes: { breakfast: "09:30", lunch: "nope" } };
    expect(cutoffMinutes(settings, "breakfast")).toBe(9 * 60 + 30);
    expect(cutoffMinutes(settings, "lunch")).toBe(16 * 60);
    expect(assumedSlots({ ...base, settings, now: at(9, 45) })).toEqual(["breakfast"]);
  });

  it("a marked meal is never assumed; turned off → nothing; past days untouched", () => {
    const tracking = { breakfast: { status: "skipped" as const, loggedAt: "x" } };
    expect(assumedSlots({ ...base, tracking, now: at(16) })).toEqual(["lunch"]);
    expect(assumedSlots({ ...base, settings: { assumeMeals: false }, now: at(16) })).toEqual([]);
    expect(assumedSlots({ ...base, dateKey: "2026-12-13", now: at(16) })).toEqual([]);
  });

  it("assumed meals count in progress as eaten as planned; unmarking removes them", () => {
    const withAll = withAssumed({ ...base, now: at(16) })!;
    expect(withAll.breakfast?.assumed).toBe(true);
    const eaten = sumTrackedMacros(meals, withAll).eaten.calories;
    const expected = macrosForMeal(meals[0]!).calories + macrosForMeal(meals[1]!).calories;
    expect(eaten).toBeCloseTo(expected, 0);
    const unmarked = withAssumed({ ...base, now: at(16), unassumed: ["lunch"] })!;
    expect(unmarked.lunch).toBeUndefined();
    expect(sumTrackedMacros(meals, unmarked).eaten.calories).toBeCloseTo(macrosForMeal(meals[0]!).calories, 0);
  });

  it("the grocery list leaves out an assumed meal today", () => {
    const tracking = withAssumed({ ...base, now: at(16) });
    expect(groceryMealsForDay(today, today, meals, tracking).map((m) => m.slot)).toEqual(["dinner"]);
  });

  it("assumed meals don't count as logged for T6 or Q6", () => {
    const entry = { status: "all" as const, loggedAt: "x", assumed: true };
    expect(isLoggedDay({ dateKey: "2026-12-13", meals, tracking: { breakfast: entry } })).toBe(false);
    expect(
      completeDays(
        [{ dateKey: "2026-12-13", meals, tracking: { breakfast: entry, lunch: entry, dinner: { status: "all", loggedAt: "x" } } }],
        today,
      ),
    ).toEqual([]);
  });

  describe("in the store", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore();
    });
    beforeEach(() => store.reset(baseProfile));

    it("unmarking is kept for that day only, and Settings can turn it off with a checkpoint", () => {
      const s = store.useAppStore.getState;
      s().unassumeMeal("2026-12-13", "breakfast");
      s().unassumeMeal(today, "lunch");
      s().unassumeMeal(today, "lunch");
      expect(s().unassumedMeals).toEqual({ [today]: ["lunch"] });
      const cp = s().setProfileFields({ assumeMeals: false }, "off")!;
      expect(s().userProfile!.assumeMeals).toBe(false);
      s().restoreCheckpoint(cp.id);
      expect(s().userProfile!.assumeMeals ?? null).toBeNull();
    });
  });
});

describe("D11: a re-balance never shrinks an assumed meal", () => {
  it("a logged snack with a Yes shrinks only the open meals", async () => {
    const { vi } = await import("vitest");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 16, 0));
    try {
      const { useAppStore } = await loadStore();
      const { toDateKey } = await import("@/utils/date");
      const key = toDateKey(new Date());
      useAppStore.setState({ todayDateKey: key, unassumedMeals: {}, plannedMeals: [], dailyPlans: { [key]: meals.map((m) => ({ ...m })) } });
      const before = useAppStore.getState().dailyPlans[key]!;
      const kcal = (slot: MealSlotId, list: PlannedMeal[]) => list.find((m) => m.slot === slot)!.portion?.target.calories ?? 0;
      useAppStore.getState().addSnackLog(key, {
        status: "custom",
        loggedAt: new Date().toISOString(),
        calories: 400,
        protein: 10,
        carbs: 50,
        fat: 15,
        rebalance: true,
      });
      const after = useAppStore.getState().dailyPlans[key]!;
      expect(kcal("breakfast", after)).toBe(kcal("breakfast", before));
      expect(kcal("lunch", after)).toBe(kcal("lunch", before));
      expect(kcal("dinner", after)).toBeLessThan(kcal("dinner", before));
    } finally {
      vi.useRealTimers();
    }
  });
});
