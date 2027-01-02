/**
 * B6: other foods had with a described dish (a coffee at dinner) are logs of their own in the same meal. They're kept
 * with the day's added foods and carry their meal's slot; a snack or an extra meal there has "snack" or none. They never
 * mark a planned meal or snack as eaten (D11): only the meal's own log does.
 */
import type { MealSlotId, MealTrackingEntry, PlannedMeal } from "@/types";

export const isMealLine = (e: MealTrackingEntry): boolean => e.slot != null && e.slot !== "snack";

/** The separate foods logged with one meal. */
export const linesOfMeal = (logs: MealTrackingEntry[] | undefined, slot: MealSlotId): MealTrackingEntry[] =>
  (logs ?? []).filter((e) => isMealLine(e) && e.slot === slot);

/** What Today lists under Snacks: everything but the foods shown with a meal that's on the day. */
export const logsOutsideMeals = (logs: MealTrackingEntry[], meals: Pick<PlannedMeal, "slot">[]): MealTrackingEntry[] =>
  logs.filter((e) => !isMealLine(e) || !meals.some((m) => m.slot === e.slot));
