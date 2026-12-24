import "@/test/pinnedClock";
import { describe, expect, it } from "vitest";
import type { MealSlotId, PlannedMeal } from "@/types";
import type { UserProfile } from "@/types/profile";
import { completeDays, targetFollowUp } from "@/utils/targetFollowUp";
import type { DayLog } from "@/utils/nextBestStep";
import { goalLinkedProteinGrams } from "@/utils/proteinMinimum";
import { baseProfile } from "@/store/__tests__/storeHelpers";

const todayKey = "2026-12-14";
const now = new Date(`${todayKey}T08:00:00Z`);
const targets = { calories: 2000, protein: 150 };
const slots: MealSlotId[] = ["breakfast", "lunch", "dinner"];

const meal = (slot: MealSlotId) => ({ slot, recipe: { id: slot, name: slot }, scale: 1 }) as unknown as PlannedMeal;
function day(offset: number, kcal: number, protein: number, opts: { assumed?: MealSlotId; missing?: MealSlotId } = {}): DayLog {
  const d = new Date(`${todayKey}T12:00:00`);
  d.setDate(d.getDate() - offset);
  const dateKey = d.toISOString().slice(0, 10);
  const tracking: DayLog["tracking"] = {};
  for (const slot of slots) {
    if (slot === opts.missing) continue;
    tracking[slot] = {
      status: "all",
      loggedAt: `${dateKey}T20:00:00Z`,
      calories: kcal / 3,
      protein: protein / 3,
      ...(slot === opts.assumed ? { assumed: true } : {}),
    };
  }
  return { dateKey, meals: slots.map(meal), tracking };
}
const week = (rows: [number, number][]) => rows.map(([k, p], i) => day(i + 1, k, p));
const ask = (days: DayLog[], profile: Partial<UserProfile> = {}, t = targets) =>
  targetFollowUp({ days, todayKey, targets: t, profile: { ...baseProfile, ...profile } as UserProfile, now });

const NO_TALLY = /\d+ of \d+|\d+ (logged )?days|missed/;

describe("T6: consistent misses get a follow-up", () => {
  it("D11: a day with an assumed meal isn't a logged day", () => {
    expect(completeDays([day(1, 2000, 150, { assumed: "lunch" })], todayKey)).toHaveLength(0);
    expect(completeDays([day(1, 2000, 150, { missing: "lunch" })], todayKey)).toHaveLength(0);
    expect(completeDays([day(1, 2000, 150)], todayKey)).toHaveLength(1);
    expect(completeDays([day(0, 2000, 150)], todayKey)).toHaveLength(0); // today isn't over
  });

  it("nothing with fewer than 4 complete days", () => {
    expect(ask(week([[1500, 150], [1500, 150], [1500, 150]]))).toBeNull();
  });

  it("assumed days don't count toward 'most days'", () => {
    const days = [...week([[1500, 150], [1500, 150], [1500, 150]]), day(4, 1500, 150, { assumed: "dinner" }), day(5, 1500, 150, { assumed: "lunch" })];
    expect(ask(days)).toBeNull();
  });

  it("misses on half the days → nothing; on most days → a proposal", () => {
    expect(ask(week([[1500, 150], [1500, 150], [1500, 150], [2000, 150], [2000, 150], [2000, 150]]))).toBeNull();
    expect(ask(week([[1500, 150], [1500, 150], [1500, 150], [1500, 150], [2000, 150], [2000, 150]]))).not.toBeNull();
  });

  it("calories under most days → a check-in (T1), in P6 wording", () => {
    const q = ask(week([[1600, 150], [1550, 150], [1650, 150], [1600, 150], [2000, 150]]))!;
    expect(q.change.kind).toBe("openCheckIn");
    expect(q.text).toBe("Open a check-in to update your target?");
    expect(q.why).toBe("Most days this week were about 400 kcal under your target.");
    expect(q.why).not.toMatch(NO_TALLY);
    expect(q.source).toBe("follow-up");
  });

  it("calories over most days → a check-in", () => {
    const q = ask(week([[2400, 150], [2400, 150], [2400, 150], [2400, 150]]))!;
    expect(q.why).toBe("Most days this week were about 400 kcal over your target.");
  });

  it("protein short with a hand-set minimum → reconfirm it first (T5), no tallies", () => {
    const recommended = goalLinkedProteinGrams({ goal: baseProfile.goal, preference: baseProfile.proteinPreference, weightKg: baseProfile.weightKg, heightCm: baseProfile.heightCm });
    const typed = recommended + 40;
    // With a typed minimum, the day's protein target is that minimum.
    const q = ask(
      week([[2000, typed - 30], [2000, typed - 30], [2000, typed - 30], [2000, typed - 30]]),
      { minimumProteinGrams: typed, minimumProteinCustom: true },
      { calories: 2000, protein: typed },
    );
    expect(q!.id).toMatch(/^t6:protein-reconfirm/);
    expect(q!.text).toBe(`Switch to the recommended ${recommended} g of protein?`);
    expect(q!.why).toBe(`Most days this week were about 30 g under your ${typed} g minimum.`);
    expect(q!.why).not.toMatch(NO_TALLY);
    expect(q!.change).toMatchObject({ kind: "profile", set: { minimumProteinGrams: recommended, minimumProteinCustom: false } });
  });

  it("protein short without a hand-set minimum → recipes (protein first), before calories", () => {
    const q = ask(week([[1600, 100], [1600, 100], [1600, 100], [1600, 100]]))!;
    expect(q.id).toBe("t6:protein-first");
    expect(q.text).toBe("Want plans to put protein first?");
    expect(q.why).toBe("Most days this week were about 50 g under your protein target.");
    // Already protein-first: the calorie follow-up comes next.
    const next = ask(week([[1600, 100], [1600, 100], [1600, 100], [1600, 100]]), { prioritizeMinProtein: true })!;
    expect(next.change.kind).toBe("openCheckIn");
  });

  it("on target most days → nothing", () => {
    expect(ask(week([[2000, 150], [1950, 148], [2080, 160], [1990, 150], [1500, 100]]))).toBeNull();
  });
});

describe("T6 through the question queue", () => {
  it("refreshQuestions queues the follow-up; Basic mode queues nothing", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore, reset } = await loadStore();
    const { toDateKey } = await import("@/utils/date");
    const { recipeLibrary } = await import("@/recipes/recipeLibrary");
    const { createPlannedMeal } = await import("@/utils/recipeDisplay");
    const today = toDateKey(new Date());
    const rows = [1, 2, 3, 4, 5].map((o) => {
      const d = new Date(`${today}T12:00:00`);
      d.setDate(d.getDate() - o);
      return { dateKey: toDateKey(d) };
    });
    const seed = () => {
      const target = useAppStore.getState().targets;
      const dailyPlans: Record<string, PlannedMeal[]> = {};
      const mealTracking: Record<string, NonNullable<DayLog["tracking"]>> = {};
      for (const { dateKey } of rows) {
        dailyPlans[dateKey] = slots.map((slot) => createPlannedMeal(slot, recipeLibrary.find((r) => r.mealSlots.includes(slot as "breakfast"))!));
        mealTracking[dateKey] = Object.fromEntries(
          slots.map((slot) => [slot, { status: "all", loggedAt: `${dateKey}T20:00:00Z`, calories: (target.calories * 0.7) / 3, protein: target.protein / 3 }]),
        );
      }
      useAppStore.setState({ dailyPlans, mealTracking, todayDateKey: today });
    };
    seed();
    useAppStore.getState().refreshQuestions();
    const q = useAppStore.getState().questionQueue.find((x) => x.source === "follow-up");
    expect(q?.id).toMatch(/^t6:calories-under/);

    reset({ ...baseProfile, basicMode: true } as UserProfile);
    seed();
    useAppStore.getState().refreshQuestions();
    expect(useAppStore.getState().questionQueue.some((x) => x.source === "follow-up")).toBe(false);
  });
});
