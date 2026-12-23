/**
 * D11: using the phone's local time, breakfast and lunch that aren't marked by a set time
 * (default 11:00 and 16:00) are assumed eaten as planned, so Today shows the right amount left.
 * Assumed meals are computed when read and never stored: follow-ups (T6) and the next best step
 * (Q6) only see what the user logged. Tapping "Assumed" unmarks one for that day. Today only;
 * past days never change (D8).
 */
import type { DayMealTracking, MealSlotId, MealTrackingEntry, PlannedMeal } from "@/types";
import type { UserProfile } from "@/types/profile";
import { fromDateKey } from "@/utils/date";
import { macrosForMeal } from "@/utils/mealTracking";

/** Only times the user changed are saved, so changing a default here never overrides theirs. */
export const DEFAULT_ASSUME_TIMES = { breakfast: "11:00", lunch: "16:00" } as const;
/** Settings → How I eat: the D11 switch. */
export const ASSUME_MEALS_LABEL = "Count meals as eaten after set times";
/** D11: the label on an assumed (greyed-out) meal, and what a screen reader hears for its row. */
export const ASSUMED_LABEL = "Assumed";
export function assumedRowLabel(slotLabel: string): string {
  return `${slotLabel}, assumed eaten. Tap to unmark it for today.`;
}
export type AssumedSlot = keyof typeof DEFAULT_ASSUME_TIMES;
export const ASSUMED_SLOTS: AssumedSlot[] = ["breakfast", "lunch"];

export type AssumeSettings = Pick<UserProfile, "assumeMeals" | "assumeTimes">;

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** "HH:MM" → minutes after midnight; falls back to the default when the value isn't a time. */
export function cutoffMinutes(settings: AssumeSettings | null | undefined, slot: AssumedSlot): number {
  const raw = settings?.assumeTimes?.[slot];
  const m = TIME.exec(raw ?? "") ?? TIME.exec(DEFAULT_ASSUME_TIMES[slot])!;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function assumeOn(settings: AssumeSettings | null | undefined): boolean {
  return settings?.assumeMeals !== false;
}

/** Slots assumed eaten today at `now` (local time). */
export function assumedSlots(input: {
  dateKey: string;
  todayKey: string;
  meals: PlannedMeal[];
  tracking: DayMealTracking | undefined;
  now: Date;
  settings: AssumeSettings | null | undefined;
  unassumed?: MealSlotId[];
}): MealSlotId[] {
  if (input.dateKey !== input.todayKey || !assumeOn(input.settings)) return [];
  // Minutes since the start of that day's date, so after midnight (D14: still the same day until
  // 2 am) the meals stay assumed.
  const start = fromDateKey(input.dateKey);
  const sameDate = (d: Date) =>
    d.getFullYear() === start.getFullYear() && d.getMonth() === start.getMonth() && d.getDate() === start.getDate();
  const minutes = input.now.getHours() * 60 + input.now.getMinutes() + (sameDate(input.now) ? 0 : 24 * 60);
  const off = new Set(input.unassumed ?? []);
  return ASSUMED_SLOTS.filter(
    (slot) =>
      minutes >= cutoffMinutes(input.settings, slot) &&
      input.meals.some((m) => m.slot === slot) &&
      input.tracking?.[slot] == null &&
      !off.has(slot),
  );
}

/** The virtual entry for an assumed meal: eaten as planned. */
export function assumedEntry(meal: PlannedMeal, dateKey: string, now: Date): MealTrackingEntry {
  const m = macrosForMeal(meal);
  return {
    status: "all",
    assumed: true,
    loggedAt: now.toISOString(),
    date: dateKey,
    slot: meal.slot,
    source: "recipe",
    recipeId: meal.recipe.id,
    portionMultiplier: 1,
    calories: m.calories,
    protein: m.protein,
    carbs: m.carbs,
    fat: m.fat,
    fiber: m.fiber,
  };
}

/** The day's tracking with assumed meals filled in (for Today's progress, rows and groceries only). */
export function withAssumed(input: Parameters<typeof assumedSlots>[0]): DayMealTracking | undefined {
  const slots = assumedSlots(input);
  if (slots.length === 0) return input.tracking;
  const out: DayMealTracking = { ...(input.tracking ?? {}) };
  for (const slot of slots) {
    const meal = input.meals.find((m) => m.slot === slot)!;
    out[slot] = assumedEntry(meal, input.dateKey, input.now);
  }
  return out;
}
