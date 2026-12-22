import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MealSlotId } from "@/types";
import type { DayPattern, MealSizes, UserProfile } from "@/types/profile";
import {
  currentSplit,
  DAY_PATTERNS,
  mealAboveCeiling,
  mealSetupKey,
  shouldAskMealCeiling,
  slotShares,
  splitInWords,
  splitMealTargets,
  splitPrefs,
  splitPreview,
  splitSaveFields,
} from "@/utils/mealTargets";
import { mealCeilingText } from "@/components/DayBalanceNotes";
import { loadStore } from "@/store/__tests__/storeHelpers";

const slots: MealSlotId[] = ["breakfast", "lunch", "dinner", "snack"];
const daily = { calories: 2000, protein: 150, carbs: 200, fat: 70, fiber: 30 };
const cooked = (list: MealSlotId[]) => list.map((slot) => ({ slot, kind: "cooked" as const }));
const kcalOf = (list: MealSlotId[], pattern: DayPattern, sizes: MealSizes = {}) => {
  const t = splitMealTargets({ daily, slots: cooked(list), pattern, sizes });
  return Object.fromEntries(list.map((s) => [s, t[s]!.calories]));
};
const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

describe("D2: day patterns", () => {
  it("2,000 kcal, three meals and one snack, all Regular", () => {
    expect(kcalOf(slots, "standard")).toEqual({ breakfast: 500, lunch: 650, dinner: 650, snack: 200 });
    expect(kcalOf(slots, "even")).toEqual({ breakfast: 600, lunch: 600, dinner: 600, snack: 200 });
    expect(kcalOf(slots, "bigger_breakfast")).toEqual({ breakfast: 800, lunch: 500, dinner: 500, snack: 200 });
    expect(kcalOf(slots, "bigger_lunch")).toEqual({ breakfast: 500, lunch: 800, dinner: 500, snack: 200 });
    expect(kcalOf(slots, "bigger_dinner")).toEqual({ breakfast: 500, lunch: 500, dinner: 800, snack: 200 });
  });

  it("Light and Large stack on the pattern and the day still adds up", () => {
    const big = kcalOf(slots, "bigger_dinner", { dinner: "large" });
    expect(big.dinner).toBe(1120);
    expect(big.breakfast).toBe(340);
    expect(big.lunch).toBe(340);
    expect(total(big)).toBe(2000);

    const light = kcalOf(slots, "even", { breakfast: "light" });
    expect(light).toEqual({ breakfast: 391, lunch: 705, dinner: 704, snack: 200 });
    expect(total(light)).toBe(2000);
  });

  it("every pattern and size mix adds up, with two snacks or a skipped lunch", () => {
    const setups: MealSlotId[][] = [slots, ["breakfast", "lunch", "dinner", "snack", "snack_2"], ["breakfast", "dinner", "snack"]];
    const sizes: MealSizes[] = [{}, { breakfast: "light" }, { dinner: "large" }, { breakfast: "large", lunch: "light" }];
    for (const list of setups)
      for (const p of DAY_PATTERNS)
        for (const sz of sizes) expect(total(kcalOf(list, p.id, sz))).toBe(2000);
  });

  it("Standard gives exactly what it gave before patterns", () => {
    for (const sz of [{}, { breakfast: "light" }, { dinner: "large" }] as MealSizes[]) {
      expect(slotShares(slots, { sizes: sz, pattern: "standard", dailyKcal: 2000 })).toEqual(
        slotShares(slots, { sizes: sz, dailyKcal: 2000 }),
      );
    }
  });

  it("fine-tuned shares replace the pattern", () => {
    const custom = { breakfast: 20, lunch: 30, dinner: 40, snack: 10 };
    expect(slotShares(slots, { custom, pattern: "bigger_breakfast" }).breakfast).toBeCloseTo(0.2);
  });

  it("Fine-tune starts from the pattern the user sees", () => {
    expect(currentSplit({ dayPattern: "even", mealTiming: null }, slots)).toEqual({ breakfast: 30, lunch: 30, dinner: 30, snack: 10 });
  });

  it("the D9 setup key is unchanged for Standard and includes other patterns", () => {
    expect(mealSetupKey(slots, {}, "standard")).toBe(mealSetupKey(slots, {}));
    expect(mealSetupKey(slots, {}, "even")).not.toBe(mealSetupKey(slots, {}));
  });

  it("the split in words", () => {
    expect(splitInWords("bigger_dinner", { breakfast: "light" })).toBe("Bigger dinner, light breakfast");
    expect(splitInWords("standard", {})).toBe("Standard");
  });
});

describe("D2/D9: a split the user picks counts as kept", () => {
  const two: MealSlotId[] = ["breakfast", "dinner", "snack"];
  const big = { pattern: "bigger_dinner" as const, sizes: { breakfast: "light", dinner: "large" } as MealSizes };

  it("the preview names a meal above 60% in kcal", () => {
    const p = splitPreview({ dayPattern: big.pattern, mealSizes: big.sizes, mealTiming: null } as UserProfile, two, 2000);
    expect(p.over?.slot).toBe("dinner");
    expect(p.over!.kcal).toBeGreaterThan(1200);
    expect(splitPreview({ mealTiming: null } as UserProfile, slots, 2000).over).toBeNull();
  });

  it("saving it records Keep for this setup, so the note doesn't ask; a 10-point rise asks again", () => {
    const fields = splitSaveFields(null, two, 2000, big);
    expect(fields).toMatchObject({ dayPattern: "bigger_dinner", customShares: null, mealTiming: null });
    expect(fields.mealCeiling).toMatchObject({ slot: "dinner", choice: "keep", setup: mealSetupKey(two, big.sizes, big.pattern) });
    const profile = { ...fields, mealTiming: null } as UserProfile;
    const prefs = splitPrefs(profile, two);
    const over = mealAboveCeiling(two, prefs, 2000);
    expect(over).not.toBeNull();
    const setup = mealSetupKey(two, prefs.sizes, prefs.pattern);
    expect(shouldAskMealCeiling(over, profile.mealCeiling, setup)).toBe(false);
    expect(shouldAskMealCeiling({ ...over!, share: over!.share + 0.11 }, profile.mealCeiling, setup)).toBe(true);
  });

  it("a split under the ceiling leaves the remembered answer alone", () => {
    expect(splitSaveFields(null, slots, 2000, { pattern: "even", sizes: {} })).not.toHaveProperty("mealCeiling");
  });

  it("the ceiling note says kcal, not percent", () => {
    const text = mealCeilingText("dinner", 0.64, 2000);
    expect(text).toBe("Dinner is about 1,280 of today's 2,000 kcal. Keep it that way, or spread some into a snack?");
    expect(text).not.toContain("%");
  });
});

describe("D2: day pattern in the store", () => {
  let store: Awaited<ReturnType<typeof loadStore>>;
  beforeAll(async () => {
    // Noon test clock: without this, D11 holds breakfast as assumed eaten and it isn't re-sized.
    store = await loadStore({ assumeMeals: false });
  });
  beforeEach(() => store.reset());

  it("saving a pattern re-sizes today's plan, and Undo puts it back", () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const target = (slot: MealSlotId) =>
      useAppStore.getState().dailyPlans[today]!.find((m) => m.slot === slot)!.portion!.target.calories;
    const before = target("breakfast");
    const kcal = useAppStore.getState().targets.calories;
    const cp = useAppStore
      .getState()
      .setProfileFields(splitSaveFields(useAppStore.getState().userProfile, slots, kcal, { pattern: "bigger_breakfast", sizes: {} }), "Meal split: Bigger breakfast")!;
    expect(useAppStore.getState().userProfile!.dayPattern).toBe("bigger_breakfast");
    expect(target("breakfast")).toBeGreaterThan(before);
    useAppStore.getState().restoreCheckpoint(cp.id);
    expect(useAppStore.getState().userProfile!.dayPattern ?? null).toBeNull();
    expect(target("breakfast")).toBe(before);
  });
});
