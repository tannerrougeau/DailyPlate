import "@/test/pinnedClock";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MealSlotId, PlannedMeal } from "@/types";
import type { UserProfile } from "@/types/profile";
import {
  balanceShares,
  currentSplit,
  customSharesFor,
  mealAboveCeiling,
  slotShares,
  splitMealTargets,
  splitPrefs,
} from "@/utils/mealTargets";
import { splitFollowUp } from "@/utils/targetFollowUp";
import type { DayLog } from "@/utils/nextBestStep";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const slots: MealSlotId[] = ["breakfast", "lunch", "dinner", "snack"];
const daily = { calories: 2000, protein: 150, carbs: 200, fat: 70, fiber: 30 };
const sum = (o: Partial<Record<MealSlotId, number>>) => Object.values(o).reduce((a, b) => a + (b ?? 0), 0);

describe("D2: custom meal shares", () => {
  it("always total 100% (random inputs)", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const raw: Partial<Record<MealSlotId, number>> = {};
      for (const s of slots) raw[s] = 5 + rand() * 60;
      const b = balanceShares(raw, slots);
      expect(sum(b)).toBe(100);
      expect(slots.every((s) => (b[s] ?? 0) >= 5)).toBe(true);
    }
  });

  it("replace base shares and Light/Large", () => {
    const custom = { breakfast: 15, lunch: 25, dinner: 50, snack: 10 };
    const shares = slotShares(slots, { sizes: { breakfast: "large" }, custom });
    expect(shares.breakfast).toBeCloseTo(0.15);
    expect(shares.dinner).toBeCloseTo(0.5);
    expect(sum(shares)).toBeCloseTo(1);
    const t = splitMealTargets({ daily, slots: slots.map((slot) => ({ slot, kind: "cooked" as const })), custom });
    expect(t.dinner!.calories + t.lunch!.calories + t.breakfast!.calories + t.snack!.calories).toBe(2000);
    expect(t.dinner!.calories).toBe(1000);
  });

  it("a meal skipped today still frees its share to the open meals (D4/D10)", () => {
    const custom = { breakfast: 20, lunch: 30, dinner: 40, snack: 10 };
    const t = splitMealTargets({
      daily,
      slots: (["breakfast", "dinner", "snack"] as const).map((slot) => ({ slot, kind: "cooked" as const })),
      movedSlots: ["lunch"],
      custom,
    });
    expect(t.breakfast!.calories + t.dinner!.calories + t.snack!.calories).toBe(2000);
    expect(t.dinner!.calories).toBeGreaterThan(800);
  });

  it("apply only to the meal setup they were made for", () => {
    const p = { customShares: { breakfast: 20, lunch: 30, dinner: 40, snack: 10 } };
    expect(customSharesFor(p, slots)).not.toBeNull();
    expect(customSharesFor(p, ["breakfast", "lunch", "dinner"])).toBeNull();
    expect(customSharesFor({ customShares: { breakfast: 20, lunch: 30, dinner: 40, snack: 5 } }, slots)).toBeNull();
  });

  it("D9: a share the user set counts as kept, so the ceiling note doesn't fire", () => {
    const big = { ...baseProfile, customShares: { breakfast: 10, lunch: 15, dinner: 65, snack: 10 } } as UserProfile;
    const prefs = splitPrefs(big, slots);
    expect(prefs.custom).not.toBeNull();
    expect(mealAboveCeiling(slots, prefs, 2000)).toBeNull();
    expect(prefs.spread).toBeNull();
    // The same 65% from sizes alone would get the note.
    expect(mealAboveCeiling(["dinner", "snack"], { sizes: { dinner: "large" }, declineFreed: false }, 2000)).not.toBeNull();
  });

  it("the default split, shown in Settings, adds to 100", () => {
    expect(sum(currentSplit(baseProfile, slots))).toBe(100);
    expect(currentSplit(baseProfile, slots)).toMatchObject({ breakfast: 25, snack: 10 });
  });
});

describe("D2: offered from feedback", () => {
  const todayKey = "2026-12-14";
  const meal = (slot: MealSlotId, kcal: number) =>
    ({ slot, recipe: { id: slot, name: slot }, scale: 1, portion: { target: { ...daily, calories: kcal } } }) as unknown as PlannedMeal;
  const day = (offset: number, eaten: Partial<Record<MealSlotId, number>>): DayLog => {
    const d = new Date(`${todayKey}T12:00:00`);
    d.setDate(d.getDate() - offset);
    const dateKey = d.toISOString().slice(0, 10);
    const meals = [meal("breakfast", 500), meal("lunch", 650), meal("dinner", 650)];
    const tracking: DayLog["tracking"] = {};
    for (const m of meals) {
      tracking[m.slot] = { status: "all", loggedAt: `${dateKey}T20:00:00Z`, calories: eaten[m.slot] ?? 0, protein: 40 };
    }
    return { dateKey, meals, tracking };
  };
  const profile = { ...baseProfile, snacksPerDay: 0 } as UserProfile;
  const mains: MealSlotId[] = ["breakfast", "lunch", "dinner"];

  it("a consistent shift (dinner bigger, lunch smaller) on most days → a proposal adding to 100", () => {
    const days = [1, 2, 3, 4, 5].map((o) => day(o, { breakfast: 500, lunch: 400, dinner: 900 }));
    const q = splitFollowUp({ days, todayKey, profile, slots: mains, now: new Date(`${todayKey}T08:00:00Z`), dailyKcal: 2000 })!;
    expect(q.why).toBe("Most days this week, dinners were bigger and lunches smaller than planned.");
    expect(q.text).toMatch(/^Plan /);
    expect(q.text).not.toMatch(/\d+ of \d+|\d+ days/);
    // D2 in words: kcal, never percentages.
    expect(q.text).toMatch(/dinner at about [\d,]+ kcal/);
    expect(q.text).not.toContain("%");
    expect((q.change as { what: string }).what).not.toContain("%");
    const set = (q.change as { set: { customShares: Partial<Record<MealSlotId, number>> } }).set.customShares;
    expect(sum(set)).toBe(100);
    expect(set.dinner!).toBeGreaterThan(36);
    expect(set.lunch!).toBeLessThan(36);
  });

  it("no proposal for a shift on only some days, or with fewer than 4 complete days", () => {
    const mixed = [
      ...[1, 2, 3].map((o) => day(o, { breakfast: 500, lunch: 400, dinner: 900 })),
      ...[4, 5].map((o) => day(o, { breakfast: 500, lunch: 650, dinner: 650 })),
    ];
    expect(splitFollowUp({ days: mixed, todayKey, profile, slots: mains, now: new Date(), dailyKcal: 2000 })).toBeNull();
    const few = [1, 2, 3].map((o) => day(o, { breakfast: 500, lunch: 400, dinner: 900 }));
    expect(splitFollowUp({ days: few, todayKey, profile, slots: mains, now: new Date(), dailyKcal: 2000 })).toBeNull();
  });

  describe("Yes and Undo", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore(profile);
    });
    beforeEach(() => store.reset(profile));

    it("Yes sets the split as a checkpoint; Restore puts the old one back", () => {
      const s = store.useAppStore.getState;
      const cp = s().applyQuestionChange(
        { kind: "profile", set: { customShares: { breakfast: 25, lunch: 30, dinner: 45 } }, what: "Meal split" },
        "How you've been eating this week.",
        "feedback",
      )!;
      expect(s().userProfile!.customShares).toEqual({ breakfast: 25, lunch: 30, dinner: 45 });
      s().restoreCheckpoint(cp.id);
      expect(s().userProfile!.customShares ?? null).toBeNull();
    });
  });
});
