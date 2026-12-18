import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/types/profile";
import { goalWeightChange } from "@/utils/goalWeight";
import { GOAL_OPTIONS, goalLabel } from "@/utils/goals";
import { computeDailyTargets } from "@/utils/tdee";
import { goalLinkedProteinGrams } from "@/utils/proteinMinimum";
import { withPlanningDefaults } from "@/utils/planningPrefs";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";
import { addDays, fromDateKey, toDateKey } from "@/utils/date";

// Pinned to 6 am, before any meal's set time: later in the day D11 counts earlier meals as eaten, so
// they aren't re-sized and today's total no longer equals the new target.
vi.hoisted(() => vi.useFakeTimers({ now: new Date(2026, 11, 14, 6, 0), toFake: ["Date"] }));
afterAll(() => vi.useRealTimers());

const addDaysToDateKey = (key: string, n: number) => toDateKey(addDays(fromDateKey(key), n));

const profileOf = (over: Partial<UserProfile> = {}) =>
  withPlanningDefaults({ ...baseProfile, goal: "lose", ...over } as UserProfile);
const preview = (p: UserProfile, change: Parameters<typeof goalWeightChange>[2]) =>
  goalWeightChange(p, computeDailyTargets(p), change);

describe("T9: changing goal or weight", () => {
  it("goal lose → maintain: calories rise by 450, protein follows the goal, nothing hand-set", () => {
    const p = profileOf();
    const r = preview(p, { goal: "maintain" });
    expect(r.next.calories - r.current.calories).toBe(450);
    expect(r.next.protein).toBe(computeDailyTargets({ ...p, goal: "maintain" }).protein);
    expect(r.fields).toMatchObject({ goal: "maintain", minimumProteinCustom: false });
    expect(r.kept).toEqual([]);
    expect(r.floorNote).toBeNull();
  });

  it("a weight change recalculates calories and protein", () => {
    const p = profileOf({ weightKg: 90 });
    const r = preview(p, { weightKg: 80 });
    expect(r.fields.weightKg).toBe(80);
    expect(r.next.calories).toBeLessThan(r.current.calories);
    expect(r.next.protein).toBeLessThanOrEqual(r.current.protein);
  });

  it("T5: a calorie target set by hand stays and is named", () => {
    const p = profileOf({ customCaloriesKcal: 2100 });
    const r = preview(p, { goal: "gain" });
    expect(r.next.calories).toBe(2100);
    expect(r.current.calories).toBe(2100);
    expect(r.kept).toContain("Calorie target you set (2,100 kcal)");
  });

  it("T5: a protein minimum set by hand stays and is named", () => {
    const p = profileOf({ minimumProteinGrams: 175, minimumProteinCustom: true });
    const r = preview(p, { weightKg: 70 });
    expect(r.next.protein).toBe(175);
    expect(r.fields).toMatchObject({ minimumProteinCustom: true });
    expect(r.fields).not.toHaveProperty("minimumProteinGrams");
    expect(r.kept).toContain("Protein minimum you set (175 g)");
  });

  it("T5: maintenance calories the user entered are named on a weight change", () => {
    const p = profileOf({ knownTdeeKcal: 2600 });
    const r = preview(p, { weightKg: 75 });
    expect(r.next.calories).toBe(r.current.calories);
    expect(r.kept).toContain("Maintenance calories you entered (2,600 kcal)");
  });

  it("an older profile's automatic protein follows the new weight instead of freezing as hand-set", () => {
    const old = { goal: "lose" as const, preference: "recommended" as const, weightKg: 80, heightCm: 178 };
    const p = profileOf({ minimumProteinGrams: goalLinkedProteinGrams(old), minimumProteinCustom: undefined });
    const r = preview(p, { weightKg: 100 });
    expect(r.fields.minimumProteinCustom).toBe(false);
    expect(r.next.protein).toBe(goalLinkedProteinGrams({ ...old, weightKg: 100 }));
    expect(r.kept).toEqual([]);
  });

  it("T8: the floor still applies, and says so", () => {
    const p = profileOf({ sex: "female", age: 60, heightCm: 150, weightKg: 48, activityLevel: "sedentary", goal: "maintain" } as Partial<UserProfile>);
    const r = preview(p, { goal: "lose" });
    expect(r.next.calories).toBe(1200);
    expect(r.floorNote).toBe("This uses 1,200 kcal, the lowest DailyPlate plans for women.");
  });

  it("goal labels match onboarding's four choices", () => {
    expect(GOAL_OPTIONS.map((g) => g.label)).toEqual(["Lose weight", "Maintain weight", "Gain muscle", "Improve energy & health"]);
    expect(goalLabel("maintain")).toBe("Maintain weight");
  });
});

describe("T9 in the store", () => {
  let store: Awaited<ReturnType<typeof loadStore>>;
  beforeAll(async () => {
    store = await loadStore({ goal: "lose" });
  });
  beforeEach(() => store.reset({ goal: "lose", snacksPerDay: 0 }));

  it("a Yes re-sizes today and future days; past days and logs don't change; Undo restores", () => {
    const { useAppStore } = store;
    const s0 = useAppStore.getState();
    const today = s0.todayDateKey;
    const tomorrow = addDaysToDateKey(today, 1);
    const yesterday = addDaysToDateKey(today, -1);
    expect(s0.generateDay(today).ok).toBe(true);
    expect(useAppStore.getState().generateDay(tomorrow).ok).toBe(true);
    // A past day as it was planned and logged.
    const past = useAppStore.getState().dailyPlans[today]!.map((m) => ({ ...m }));
    const log = { status: "all" as const, loggedAt: "2026-01-01T12:00:00.000Z", source: "manual" as const, calories: 640, protein: 40 };
    useAppStore.setState((s) => ({
      dailyPlans: { ...s.dailyPlans, [yesterday]: past },
      mealTracking: { ...s.mealTracking, [yesterday]: { lunch: log } },
    }));
    const pastBefore = JSON.stringify(useAppStore.getState().dailyPlans[yesterday]);
    const sum = (key: string) =>
      useAppStore.getState().dailyPlans[key]!.reduce((a, m) => a + (m.portion?.target.calories ?? 0), 0);
    const before = { today: sum(today), tomorrow: sum(tomorrow), kcal: useAppStore.getState().targets.calories };

    const p = useAppStore.getState().userProfile!;
    const r = goalWeightChange(p, useAppStore.getState().targets, { goal: "maintain" });
    const cp = useAppStore.getState().setProfileFields(r.fields, "Goal: Maintain weight")!;

    const after = useAppStore.getState();
    expect(after.userProfile!.goal).toBe("maintain");
    expect(after.targets.calories).toBe(r.next.calories);
    expect(after.targets.calories).toBe(before.kcal + 450);
    expect(sum(today)).toBe(after.targets.calories);
    expect(sum(tomorrow)).toBe(after.targets.calories);
    expect(sum(today)).toBeGreaterThan(before.today);
    expect(JSON.stringify(after.dailyPlans[yesterday])).toBe(pastBefore);
    expect(after.mealTracking[yesterday]!.lunch).toEqual(log);

    useAppStore.getState().restoreCheckpoint(cp.id);
    expect(useAppStore.getState().userProfile!.goal).toBe("lose");
    expect(useAppStore.getState().targets.calories).toBe(before.kcal);
    expect(sum(today)).toBe(before.today);
  });
});
