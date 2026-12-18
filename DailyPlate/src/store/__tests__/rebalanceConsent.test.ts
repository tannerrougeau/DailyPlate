import "@/test/pinnedClock";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealSlotId, PlannedMeal } from "@/types";
import { toDateKey } from "@/utils/date";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toDateKey(d);
};
const today = day(0);
const tomorrow = day(1);

type Store = typeof import("@/store/useAppStore").useAppStore;
let useAppStore: Store;

const baseProfile = {
  // D11 (assumed meals) depends on the clock; these tests are about other rules.
  assumeMeals: false,
  age: 35,
  sex: "male",
  heightCm: 178,
  weightKg: 80,
  activityLevel: "moderate",
  goal: "lose",
  proteinPreference: "recommended",
  macroSplitPreference: "balanced",
  mealTiming: null,
  householdAdults: 1,
  householdChildren: 0,
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 1,
  dislikedFoodChips: [],
  favoriteFoodChips: [],
};

async function reset(over: Record<string, unknown> = {}) {
  const { withPlanningDefaults } = await import("@/utils/planningPrefs");
  const { computeDailyTargets } = await import("@/utils/tdee");
  const p = withPlanningDefaults({ ...baseProfile, ...over } as never);
  useAppStore.setState({
    userProfile: p,
    targets: computeDailyTargets(p),
    onboardingComplete: true,
    todayDateKey: today,
    dailyPlans: {},
    plannedMeals: [],
    mealTracking: {},
    snackLogs: {},
    lockedMeals: [],
    lockedDays: [],
  });
}

beforeAll(async () => {
  const storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
  ({ useAppStore } = await import("@/store/useAppStore"));
});

const mealsOn = (key: string): PlannedMeal[] => useAppStore.getState().dailyPlans[key] ?? [];
const target = (key: string, slot: MealSlotId) => mealsOn(key).find((m) => m.slot === slot)!.portion!.target.calories;
const skipped = { status: "skipped" as const, loggedAt: new Date().toISOString() };

describe("D10: logging a meal as Skipped (store)", () => {
  beforeEach(() => reset());

  it("nothing moves without a Yes; Yes moves its calories to the open meals; No/Undo puts them back", () => {
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const dinnerBefore = target(today, "dinner");
    const lunchBefore = mealsOn(today).find((m) => m.slot === "lunch")!;
    useAppStore.getState().setMealTracking(today, "lunch", skipped);
    expect(target(today, "dinner")).toBe(dinnerBefore);

    useAppStore.getState().setRebalance(today, { kind: "slot", slot: "lunch" }, true);
    expect(target(today, "dinner")).toBeGreaterThan(dinnerBefore);
    // The skipped meal itself is left as it was.
    expect(mealsOn(today).find((m) => m.slot === "lunch")!.portion).toEqual(lunchBefore.portion);

    useAppStore.getState().setRebalance(today, { kind: "slot", slot: "lunch" }, false);
    expect(target(today, "dinner")).toBe(dinnerBefore);
  });
});

describe("D7: adding a snack (store)", () => {
  // No planned snacks: a packaged snack is sized in whole units, which blurs the exact 200 kcal check.
  beforeEach(() => reset({ snacksPerDay: 0 }));

  it("a logged snack changes nothing until Yes; Yes makes the open meals smaller; removing the snack undoes it", () => {
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const sum = () => mealsOn(today).reduce((a, m) => a + m.portion!.target.calories, 0);
    const before = sum();
    const entry = { status: "custom" as const, note: "Granola bar", loggedAt: "2026-11-28T15:00:00.000Z", calories: 200, protein: 4 };
    useAppStore.getState().addSnackLog(today, entry);
    expect(sum()).toBe(before);

    useAppStore.getState().setRebalance(today, { kind: "snack", loggedAt: entry.loggedAt }, true);
    expect(before - sum()).toBe(200);

    useAppStore.getState().removeSnackLog(today, entry.loggedAt);
    expect(sum()).toBe(before);
  });
});

describe("D4: Decline (store)", () => {
  beforeEach(() => reset({ eatenMeals: ["breakfast", "dinner"], mealSizes: { breakfast: "light" } }));

  it("Decline keeps each meal at its own size (the day ends lower); allowing again restores it", () => {
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const dinner = target(today, "dinner");
    useAppStore.getState().setDeclineFreedShare(true);
    expect(useAppStore.getState().userProfile!.declineFreedShare).toBe(true);
    expect(target(today, "dinner")).toBeLessThan(dinner);
    useAppStore.getState().setDeclineFreedShare(false);
    expect(target(today, "dinner")).toBe(dinner);
  });
});

describe("D9: Keep or Spread out (store)", () => {
  beforeEach(() => reset({ eatenMeals: ["breakfast", "dinner"], mealSizes: { breakfast: "light" } }));

  it("Keep is remembered for this setup; Reset clears it", async () => {
    const { mealSetupKey } = await import("@/utils/mealTargets");
    const r = useAppStore.getState().setMealCeiling("keep")!;
    const c = useAppStore.getState().userProfile!.mealCeiling!;
    expect(c).toMatchObject({ slot: "dinner", choice: "keep", setup: mealSetupKey(["breakfast", "dinner", "snack"], { breakfast: "light" }) });
    expect(c.share).toBeGreaterThan(0.6);
    useAppStore.getState().setMealCeiling(null);
    expect(useAppStore.getState().userProfile!.mealCeiling).toBeNull();
    useAppStore.getState().undoMealCeiling(r);
    expect(useAppStore.getState().userProfile!.mealCeiling).toBeNull();
  });

  it("Spread out adds a snack when the snack is at its cap, fills it into today and tomorrow; Undo removes it", () => {
    const s = useAppStore.getState();
    expect(s.generateDay(today).ok).toBe(true);
    expect(s.generateDay(tomorrow).ok).toBe(true);
    const dinnerBefore = target(today, "dinner");
    const r = useAppStore.getState().setMealCeiling("spread")!;
    expect(r.addedSnack).toBe("snack_2");
    expect(useAppStore.getState().userProfile!.snacksPerDay).toBe(2);
    expect(r.addedDays).toEqual(expect.arrayContaining([today, tomorrow]));
    expect(mealsOn(today).some((m) => m.slot === "snack_2")).toBe(true);
    expect(target(today, "dinner")).toBeLessThan(dinnerBefore);
    expect(target(today, "snack_2")).toBeLessThanOrEqual(400);

    useAppStore.getState().undoMealCeiling(r);
    expect(useAppStore.getState().userProfile!.snacksPerDay).toBe(1);
    expect(useAppStore.getState().userProfile!.mealCeiling ?? null).toBeNull();
    expect(mealsOn(today).some((m) => m.slot === "snack_2")).toBe(false);
    expect(target(today, "dinner")).toBe(dinnerBefore);
  });

  it("nothing applies when no meal is above 60%", async () => {
    await reset();
    expect(useAppStore.getState().setMealCeiling("keep")).toBeNull();
  });
});

describe("T1: answering the targets question later (store)", () => {
  beforeEach(() => reset());

  it("keeps an applied target when nothing changed; recalculates when an input changed", async () => {
    const { refineValuesFromProfile, householdCardValueFromProfile } = await import("@/components/ProfileRefineCards");
    const { effectiveMealSizes } = await import("@/utils/mealTargets");
    useAppStore.getState().applyCalorieRecommendation(2050);
    expect(useAppStore.getState().targets.calories).toBe(2050);
    const p = useAppStore.getState().userProfile!;
    const draft = {
      refine: refineValuesFromProfile(p),
      fit: {},
      mealSizes: effectiveMealSizes(p),
      household: householdCardValueFromProfile(p),
    };
    useAppStore.getState().applyTopicAnswer("targets", draft);
    expect(useAppStore.getState().targets.calories).toBe(2050);

    useAppStore.getState().applyTopicAnswer("targets", { ...draft, refine: { ...draft.refine, macroSplitPreference: "higher_carb" } });
    expect(useAppStore.getState().targets.calories).not.toBe(2050);
  });
});
