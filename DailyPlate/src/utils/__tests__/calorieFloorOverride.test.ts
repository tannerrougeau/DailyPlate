import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { UserProfile } from "@/types/profile";
import { calorieFloorApplies, computeDailyTargets } from "@/utils/tdee";
import { belowFloorText } from "@/utils/conflicts";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const woman = { ...baseProfile, sex: "female", weightKg: 60, heightCm: 165, goal: "lose" } as UserProfile;

describe("T8: a typed target below the floor", () => {
  it("without confirmation the floor holds", () => {
    expect(computeDailyTargets({ ...woman, customCaloriesKcal: 1100 }).calories).toBe(1200);
  });

  it("once confirmed, the typed value is used as-is and carbs and fat re-split (T4)", () => {
    const t = computeDailyTargets({ ...woman, customCaloriesKcal: 1100, customCaloriesBelowFloorOk: true });
    const auto = computeDailyTargets({ ...woman, customCaloriesKcal: 1300 });
    expect(t.calories).toBe(1100);
    expect(t.protein).toBe(auto.protein);
    expect(t.carbs).toBeLessThan(auto.carbs);
    expect(t.fat).toBeLessThan(auto.fat);
    expect(t.protein * 4 + t.carbs * 4 + t.fat * 9).toBeGreaterThan(1080);
  });

  it("a typed value above the floor is used without asking", () => {
    expect(computeDailyTargets({ ...woman, customCaloriesKcal: 1750 }).calories).toBe(1750);
  });

  it("the one-time floor note doesn't show for a confirmed lower target", () => {
    expect(calorieFloorApplies({ ...woman, customCaloriesKcal: 1100 }, 1200)).toBe(true);
    expect(calorieFloorApplies({ ...woman, customCaloriesKcal: 1100, customCaloriesBelowFloorOk: true }, 1100)).toBe(false);
  });

  it("the explanation names the number and the floor", () => {
    expect(belowFloorText(1100, "female")).toMatch(/^1,100 kcal is below the 1,200 kcal a day we normally plan for women\./);
    expect(belowFloorText(1300, "male")).toMatch(/1,500 kcal a day we normally plan for men/);
  });

  describe("in the store", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore(woman);
    });
    beforeEach(() => store.reset(woman));

    it("setting and clearing go through checkpoints; Clear restores automatic targets", () => {
      const s = store.useAppStore.getState;
      const auto = s().targets.calories;
      s().setProfileFields({ customCaloriesKcal: 1100, customCaloriesBelowFloorOk: true }, "Daily calories set to 1,100 kcal");
      expect(s().targets.calories).toBe(1100);
      expect(s().checkpoints[0].what).toBe("Daily calories set to 1,100 kcal");
      s().setProfileFields({ customCaloriesKcal: null, customCaloriesBelowFloorOk: false }, "Daily calories back to automatic");
      expect(s().targets.calories).toBe(auto);
    });

    it("Restore puts the earlier target back", () => {
      const s = store.useAppStore.getState;
      const auto = s().targets.calories;
      const cp = s().setProfileFields({ customCaloriesKcal: 1800 }, "x")!;
      expect(s().targets.calories).toBe(1800);
      s().restoreCheckpoint(cp.id);
      expect(s().targets.calories).toBe(auto);
    });

    it("T5: a typed target isn't recalculated by later profile edits", () => {
      const s = store.useAppStore.getState;
      s().setProfileFields({ customCaloriesKcal: 1800 }, "x");
      s().setProfileFields({ customShares: null }, "unrelated");
      expect(s().targets.calories).toBe(1800);
    });

    it("check-in Apply updates a typed target, since the user chose it", () => {
      const s = store.useAppStore.getState;
      s().setProfileFields({ customCaloriesKcal: 1800 }, "x");
      s().applyCalorieRecommendation(1650);
      expect(s().userProfile!.customCaloriesKcal).toBe(1650);
      expect(s().targets.calories).toBe(1650);
    });
  });
});
