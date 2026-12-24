import type { PlannedMeal } from "@/types";
import { sumMicros } from "@/utils/dayNutrients";
import { mealFoodParts } from "@/utils/mealNutrients";
import { MICROS, type MicroId } from "@/utils/nutrientTargets";

export type MicronutrientHit = { id: MicroId; label: string; amountLabel: string };

/** Amounts worth listing on a recipe. */
const THRESHOLDS: Partial<Record<MicroId, number>> = {
  vitaminD: 0.5,
  calcium: 40,
  iron: 0.4,
  potassium: 80,
  vitaminC: 5,
};

function formatAmount(id: MicroId, value: number, unit: string): string {
  const n = (id === "iron" || id === "vitaminD") && value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `~${n} ${unit}`;
}

/** Notable nutrients in the user's serving, from the same USDA data as Day details (P1). */
export function notableMicronutrients(meal: PlannedMeal): MicronutrientHit[] {
  const totals = sumMicros(mealFoodParts(meal));
  return MICROS.flatMap(({ id, label, unit }) => {
    const min = THRESHOLDS[id];
    const value = totals[id];
    return min == null || value == null || value < min ? [] : [{ id, label, amountLabel: formatAmount(id, value, unit) }];
  });
}
