/**
 * Personal nutrient targets and limits for Day details (N1).
 *
 * Vitamins and minerals: Dietary Reference Intakes, National Academies of Sciences, Engineering, and Medicine,
 * summary tables "Recommended Dietary Allowances and Adequate Intakes" (Vitamins; Elements), reprinted in
 * Dietary Reference Intakes for Sodium and Potassium (2019), Appendix J: https://nap.nationalacademies.org/read/25353
 * RDA, or AI where there is no RDA (potassium and vitamin K). Potassium uses the 2019 AIs, read from Health
 * Canada's copy of the tables:
 * https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables.html
 * Pregnancy and breastfeeding have their own values; the app doesn't ask, so they aren't included.
 *
 * Sodium and saturated fat: Dietary Guidelines for Americans, 2025–2030: https://realfood.gov/documents/DGA.pdf
 * Added sugar, under 10% of calories: Dietary Guidelines for Americans, 2020–2025, Table 1-1 and Chapter 1:
 * https://www.dietaryguidelines.gov (the 2025–2030 edition gives an amount per meal, not a daily share).
 */
import type { DailyTargets } from "@/types";
import type { BiologicalSex } from "@/types/profile";

export type VitaminMineralId =
  | "calcium" | "iron" | "potassium" | "magnesium" | "zinc"
  | "vitaminA" | "vitaminC" | "vitaminD" | "vitaminE" | "vitaminK" | "vitaminB12" | "folate";
export type LimitId = "sodium" | "saturatedFat" | "addedSugar";
export type MicroId = VitaminMineralId | LimitId;

export const MICROS: { id: MicroId; label: string; unit: string }[] = [
  { id: "calcium", label: "Calcium", unit: "mg" },
  { id: "iron", label: "Iron", unit: "mg" },
  { id: "potassium", label: "Potassium", unit: "mg" },
  { id: "magnesium", label: "Magnesium", unit: "mg" },
  { id: "zinc", label: "Zinc", unit: "mg" },
  { id: "vitaminA", label: "Vitamin A", unit: "mcg" },
  { id: "vitaminC", label: "Vitamin C", unit: "mg" },
  { id: "vitaminD", label: "Vitamin D", unit: "mcg" },
  { id: "vitaminE", label: "Vitamin E", unit: "mg" },
  { id: "vitaminK", label: "Vitamin K", unit: "mcg" },
  { id: "vitaminB12", label: "Vitamin B12", unit: "mcg" },
  { id: "folate", label: "Folate", unit: "mcg" },
  { id: "sodium", label: "Sodium", unit: "mg" },
  { id: "saturatedFat", label: "Saturated fat", unit: "g" },
  { id: "addedSugar", label: "Added sugar", unit: "g" },
];

/** Ages 9–13, 14–18, 19–30, 31–50, 51–70, over 70. */
type ByAge = [number, number, number, number, number, number];

const DRI: Record<VitaminMineralId, { male: ByAge; female: ByAge }> = {
  calcium: { male: [1300, 1300, 1000, 1000, 1000, 1200], female: [1300, 1300, 1000, 1000, 1200, 1200] },
  iron: { male: [8, 11, 8, 8, 8, 8], female: [8, 15, 18, 18, 8, 8] },
  potassium: { male: [2500, 3000, 3400, 3400, 3400, 3400], female: [2300, 2300, 2600, 2600, 2600, 2600] }, // AI
  magnesium: { male: [240, 410, 400, 420, 420, 420], female: [240, 360, 310, 320, 320, 320] },
  zinc: { male: [8, 11, 11, 11, 11, 11], female: [8, 9, 8, 8, 8, 8] },
  vitaminA: { male: [600, 900, 900, 900, 900, 900], female: [600, 700, 700, 700, 700, 700] }, // RAE
  vitaminC: { male: [45, 75, 90, 90, 90, 90], female: [45, 65, 75, 75, 75, 75] },
  vitaminD: { male: [15, 15, 15, 15, 15, 20], female: [15, 15, 15, 15, 15, 20] },
  vitaminE: { male: [11, 15, 15, 15, 15, 15], female: [11, 15, 15, 15, 15, 15] },
  vitaminK: { male: [60, 75, 120, 120, 120, 120], female: [60, 75, 90, 90, 90, 90] }, // AI
  vitaminB12: { male: [1.8, 2.4, 2.4, 2.4, 2.4, 2.4], female: [1.8, 2.4, 2.4, 2.4, 2.4, 2.4] },
  folate: { male: [300, 400, 400, 400, 400, 400], female: [300, 400, 400, 400, 400, 400] }, // DFE
};

function ageBand(age: number): number {
  if (age <= 13) return 0;
  if (age <= 18) return 1;
  if (age <= 30) return 2;
  if (age <= 50) return 3;
  return age <= 70 ? 4 : 5;
}

/** RDA or AI for this age and sex; with the sex not given, the higher of the two. */
export function vitaminMineralTarget(id: VitaminMineralId, age: number, sex: BiologicalSex): number {
  const band = ageBand(age);
  const { male, female } = DRI[id];
  if (sex === "male") return male[band]!;
  if (sex === "female") return female[band]!;
  return Math.max(male[band]!, female[band]!);
}

/** Daily limit: sodium in mg, saturated fat and added sugar in g (10% of the day's calorie target). */
export function nutrientLimit(id: LimitId, age: number, dailyKcal: number): number {
  if (id === "sodium") return age <= 13 ? 1800 : 2300;
  return (dailyKcal * 0.1) / (id === "saturatedFat" ? 9 : 4);
}

export function isLimit(id: MicroId): id is LimitId {
  return id === "sodium" || id === "saturatedFat" || id === "addedSugar";
}

/** Fiber target: 14 g per 1,000 kcal (the DRI basis) unless the targets carry one. */
export function fiberTarget(targets: Pick<DailyTargets, "calories" | "fiber">): number {
  if (targets.fiber != null && Number.isFinite(targets.fiber)) return targets.fiber;
  return Math.round((targets.calories / 1000) * 14);
}
