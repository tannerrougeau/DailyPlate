/**
 * Each food's detail is kept for the last 90 days, so a device's storage and the account stay small. Older logs
 * keep everything else: the meal's name, calories, macros, fiber and all other nutrient totals.
 */
import type { DayMealTracking, MealTrackingEntry, PlannedMeal } from "@/types";
import { addDays, fromDateKey, toDateKey } from "@/utils/date";
import { isEatenInstead } from "@/utils/mealActions";

export const FOOD_DETAIL_DAYS = 90;

/** The oldest day that keeps its foods: today and the 89 days before it. */
export function foodDetailCutoff(todayDateKey: string): string {
  return toDateKey(addDays(fromDateKey(todayDateKey), 1 - FOOD_DETAIL_DAYS));
}

function withoutFoods<T extends { foods?: unknown }>(x: T): T {
  if (!("foods" in x)) return x;
  const { foods: _foods, ...rest } = x;
  return rest as T;
}

/** The same list when nothing changes. Only meals eaten instead of the plan: the user's own recipes keep their foods. */
function trimMeals(meals: PlannedMeal[]): PlannedMeal[] {
  const old = (m: PlannedMeal) => "foods" in m.recipe && isEatenInstead(m.recipe);
  return meals.some(old) ? meals.map((m) => (old(m) ? { ...m, recipe: withoutFoods(m.recipe) } : m)) : meals;
}

/** One synced unit (syncDoc.ts) without foods older than 90 days; the same value when nothing changes. */
export function trimUnitFoods(key: string, value: unknown, todayDateKey: string): unknown {
  const [kind, date] = key.split("|");
  if (value == null || !date || date >= foodDetailCutoff(todayDateKey)) return value;
  if (kind === "log" || kind === "snack") return withoutFoods(value as MealTrackingEntry);
  if (kind !== "plan") return value;
  const plan = value as { meals: PlannedMeal[] };
  const meals = trimMeals(plan.meals);
  return meals === plan.meals ? value : { ...plan, meals };
}

type Logs = {
  mealTracking: Record<string, DayMealTracking>;
  snackLogs: Record<string, MealTrackingEntry[]>;
  dailyPlans: Record<string, PlannedMeal[]>;
};

/** The same for a device's own data; null when there is nothing to trim. */
export function trimOldFoods(s: Logs, todayDateKey: string): Logs | null {
  const cutoff = foodDetailCutoff(todayDateKey);
  let changed = false;
  const days = <T>(all: Record<string, T>, trim: (day: T) => T): Record<string, T> =>
    Object.fromEntries(
      Object.entries(all ?? {}).map(([date, day]) => {
        const next = date < cutoff ? trim(day) : day;
        if (next !== day) changed = true;
        return [date, next];
      }),
    );
  const out: Logs = {
    mealTracking: days(s.mealTracking, (day) =>
      Object.values(day).some((e) => e && "foods" in e)
        ? (Object.fromEntries(Object.entries(day).map(([slot, e]) => [slot, e && withoutFoods(e)])) as DayMealTracking)
        : day,
    ),
    snackLogs: days(s.snackLogs, (day) => (day.some((e) => "foods" in e) ? day.map(withoutFoods) : day)),
    dailyPlans: days(s.dailyPlans, trimMeals),
  };
  return changed ? out : null;
}
