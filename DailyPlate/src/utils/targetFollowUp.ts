/**
 * Follow-ups from logs, asked through the question queue:
 *   T6  targets missed on most logged days this week → one proposal (reconfirm a hand-set
 *       protein minimum per T5, protein-first recipes, or a check-in for the calorie target).
 *   D2  a main meal eaten consistently bigger or smaller than planned → offer a matching split.
 * Wording follows P6: how it's been going "most days", never a count of misses.
 */
import type { DailyTargets, MealSlotId } from "@/types";
import type { UserProfile } from "@/types/profile";
import { eatenAtSlot, type DayLog } from "@/utils/nextBestStep";
import { balanceShares, currentSplit, MAIN_MEALS, type CustomShares } from "@/utils/mealTargets";
import { goalLinkedProteinGrams } from "@/utils/proteinMinimum";
import type { Question } from "@/utils/questionQueue";
import { SLOT_LABELS } from "@/utils/planningPrefs";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days looked back: one week. */
export const FOLLOW_UP_DAYS = 7;
/** Complete days needed before anything is proposed. */
export const MIN_COMPLETE_DAYS = 4;
/** A day misses when calories are off by more than this share, or protein is short by more. */
export const MISS_SHARE = 0.1;
/** D2: a meal's eaten share must differ from its planned share by at least this many points. */
export const SHARE_SHIFT_POINTS = 5;

const round = (n: number, step: number) => Math.round(n / step) * step;

/**
 * Days in the week before today where every planned main meal has a log the user made (eaten,
 * partial, skipped or something else). Assumed meals (D11) don't count, so such a day isn't complete.
 */
export function completeDays(days: DayLog[], todayKey: string): DayLog[] {
  const today = new Date(`${todayKey}T12:00:00`).getTime();
  return days
    .filter((d) => {
      const t = new Date(`${d.dateKey}T12:00:00`).getTime();
      if (!(t < today && t >= today - FOLLOW_UP_DAYS * DAY_MS)) return false;
      const mains = d.meals.filter((m) => (MAIN_MEALS as MealSlotId[]).includes(m.slot));
      if (mains.length === 0) return false;
      const entries = Object.values(d.tracking ?? {});
      if (entries.some((e) => e?.assumed)) return false;
      return mains.every((m) => {
        const e = d.tracking?.[m.slot];
        return e != null && !e.assumed;
      });
    })
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));
}

/** What was eaten on a day: logged meals plus logged snacks. */
export function dayTotals(d: DayLog): { calories: number; protein: number; bySlot: Partial<Record<MealSlotId, number>> } {
  let calories = 0;
  let protein = 0;
  const bySlot: Partial<Record<MealSlotId, number>> = {};
  for (const meal of d.meals) {
    const e = d.tracking?.[meal.slot];
    if (!e || e.status === "skipped" || e.assumed) continue;
    const eaten = eatenAtSlot(meal, e);
    calories += eaten.calories;
    protein += eaten.protein;
    bySlot[meal.slot] = eaten.calories;
  }
  for (const s of d.snacks ?? []) {
    calories += s.calories ?? 0;
    protein += s.protein ?? 0;
  }
  return { calories, protein, bySlot };
}

const most = (n: number, of: number) => n > of / 2;

/** T6: one follow-up proposal, or null. */
export function targetFollowUp(input: {
  days: DayLog[];
  todayKey: string;
  targets: Pick<DailyTargets, "calories" | "protein">;
  profile: UserProfile;
  now: Date;
}): Question | null {
  const { profile, targets, now } = input;
  const complete = completeDays(input.days, input.todayKey);
  if (complete.length < MIN_COMPLETE_DAYS || !(targets.calories > 0)) return null;
  const totals = complete.map(dayTotals);
  const at = now.toISOString();
  const base = { source: "follow-up" as const, addedAt: at };

  const proteinShort = totals.filter((t) => t.protein < targets.protein * (1 - MISS_SHARE));
  if (most(proteinShort.length, totals.length)) {
    const gap = Math.max(5, round(proteinShort.reduce((a, t) => a + (targets.protein - t.protein), 0) / proteinShort.length, 5));
    const typed = profile.minimumProteinCustom && profile.minimumProteinGrams ? profile.minimumProteinGrams : null;
    const recommended = goalLinkedProteinGrams({
      goal: profile.goal,
      preference: profile.proteinPreference,
      weightKg: profile.weightKg,
      heightCm: profile.heightCm,
    });
    // T5: a hand-set value is never recalculated, but the user can be asked to reconfirm it.
    if (typed != null && recommended < typed) {
      return {
        ...base,
        id: `t6:protein-reconfirm:${typed}`,
        text: `Your protein has been about ${gap} g under your ${typed} g minimum most days this week. Switch to the recommended ${recommended} g?`,
        why: "Protein came in under the minimum you set most days this week.",
        change: {
          kind: "profile",
          set: { minimumProteinGrams: recommended, minimumProteinCustom: false },
          what: `Protein minimum set to the recommended ${recommended} g`,
        },
      };
    }
    if (!profile.prioritizeMinProtein) {
      return {
        ...base,
        id: "t6:protein-first",
        text: `Your protein has been about ${gap} g under your target most days this week. Want plans to put protein first?`,
        why: "Protein came in under target most days this week.",
        change: { kind: "planSettings", set: { prioritizeMinProtein: true }, what: "Plans put protein first" },
      };
    }
  }

  const under = totals.filter((t) => t.calories < targets.calories * (1 - MISS_SHARE));
  const over = totals.filter((t) => t.calories > targets.calories * (1 + MISS_SHARE));
  const side = most(under.length, totals.length) ? "under" : most(over.length, totals.length) ? "over" : null;
  if (side) {
    const list = side === "under" ? under : over;
    const kcal = Math.max(50, round(list.reduce((a, t) => a + Math.abs(t.calories - targets.calories), 0) / list.length, 50));
    return {
      ...base,
      // T1: only a check-in recommends a new target. Asked again at most once a month.
      id: `t6:calories-${side}:${input.todayKey.slice(0, 7)}`,
      text: `Your days have been about ${kcal} kcal ${side} your target most days this week. A check-in can update your target to match. Open a check-in?`,
      why: `Calories came in ${side} target most days this week.`,
      change: { kind: "openCheckIn" },
    };
  }
  return null;
}

const PLURAL: Record<string, string> = { breakfast: "breakfasts", lunch: "lunches", dinner: "dinners" };

/** D2: a split that matches how the user actually eats, offered when a shift shows most days. */
export function splitFollowUp(input: {
  days: DayLog[];
  todayKey: string;
  profile: UserProfile;
  slots: MealSlotId[];
  now: Date;
  /** The day's calorie target, so the offer can name kcal instead of percentages. */
  dailyKcal: number;
}): Question | null {
  const complete = completeDays(input.days, input.todayKey);
  if (complete.length < MIN_COMPLETE_DAYS) return null;
  const mains = MAIN_MEALS.filter((m) => input.slots.includes(m));
  if (mains.length < 2) return null;
  const diffs = new Map<MealSlotId, number[]>();
  for (const d of complete) {
    const { bySlot } = dayTotals(d);
    const eatenTotal = mains.reduce((a, m) => a + (bySlot[m] ?? 0), 0);
    const plannedTotal = mains.reduce((a, m) => a + (d.meals.find((x) => x.slot === m)?.portion?.target.calories ?? 0), 0);
    if (!(eatenTotal > 0) || !(plannedTotal > 0)) continue;
    for (const m of mains) {
      const planned = d.meals.find((x) => x.slot === m)?.portion?.target.calories ?? 0;
      const diff = ((bySlot[m] ?? 0) / eatenTotal - planned / plannedTotal) * 100;
      diffs.set(m, [...(diffs.get(m) ?? []), diff]);
    }
  }
  const avg = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
  const bigger = mains.filter((m) => (diffs.get(m) ?? []).filter((x) => x >= SHARE_SHIFT_POINTS).length >= MIN_COMPLETE_DAYS);
  const smaller = mains.filter((m) => (diffs.get(m) ?? []).filter((x) => x <= -SHARE_SHIFT_POINTS).length >= MIN_COMPLETE_DAYS);
  if (bigger.length === 0 || smaller.length === 0) return null;

  const now = currentSplit(input.profile, input.slots);
  const proposed: CustomShares = { ...now };
  for (const m of [...bigger, ...smaller]) proposed[m] = Math.max(5, round((now[m] ?? 0) + avg(diffs.get(m)!), 5));
  const balanced = balanceShares(proposed, input.slots);
  const moved = [...bigger, ...smaller];
  if (moved.every((m) => balanced[m] === now[m])) return null;

  const describe = `Your ${bigger.map((m) => PLURAL[m]).join(" and ")} have been bigger and ${smaller.map((m) => PLURAL[m]).join(" and ")} smaller than planned most days this week.`;
  const kcalOf = (s: MealSlotId) => (Math.round(((balanced[s] ?? 0) / 100) * input.dailyKcal / 10) * 10).toLocaleString();
  const plan = moved.map((m) => `${m} at about ${kcalOf(m)} kcal`).join(" and ");
  const key = input.slots.map((s) => `${s}${balanced[s]}`).join("-");
  return {
    id: `d2:split:${key}`,
    text: `${describe} Plan ${plan}?`,
    why: "How you've been eating this week.",
    source: "feedback",
    change: {
      kind: "profile",
      set: { customShares: balanced },
      what: `Meal split: ${input.slots.map((s) => `${SLOT_LABELS[s]} about ${kcalOf(s)} kcal`).join(", ")}`,
    },
    addedAt: input.now.toISOString(),
  };
}
