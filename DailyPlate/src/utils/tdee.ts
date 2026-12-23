import type { ActivityLevel, BiologicalSex, MainGoal, UserProfile } from "@/types/profile";
import { splitRemainingMacros } from "@/utils/macroSplit";
import { resolvedProteinGrams } from "@/utils/proteinMinimum";

const ACTIVITY_MULT: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
};

function bmrMifflinStJeor(kg: number, cm: number, age: number, sex: BiologicalSex): number {
  const base = 10 * kg + 6.25 * cm - 5 * age;
  if (sex === "male") return base + 5;
  if (sex === "female") return base - 161;
  return base - 78;
}

export function goalCalorieDelta(goal: MainGoal): number {
  switch (goal) {
    case "lose":
      return -450;
    case "maintain":
      return 0;
    case "gain":
      return 320;
    case "health":
      return -200;
    default:
      return 0;
  }
}

function proteinGramsForProfile(profile: UserProfile): number {
  return resolvedProteinGrams(profile);
}

/**
 * T8: never plan below 1,200 kcal a day for women or 1,500 for men. "Unspecified" uses the midpoint
 * (1,350), the same way the BMR formula takes the midpoint between the two.
 */
export function calorieFloor(sex: BiologicalSex | null | undefined): number {
  if (sex === "male") return 1500;
  if (sex === "female") return 1200;
  return 1350;
}

/** Goal calories before the floor (maintenance TDEE + goal adjustment). */
export function goalCaloriesBeforeFloor(profile: UserProfile): number {
  const maintenanceTdee =
    profile.knownTdeeKcal != null && profile.knownTdeeKcal > 0
      ? profile.knownTdeeKcal
      : computeFormulaTdee(profile);
  return Math.round(maintenanceTdee + goalCalorieDelta(profile.goal));
}

/** T8: the calories the user typed, when they did (T5: never recalculated automatically). */
export function customCalories(profile: Pick<UserProfile, "customCaloriesKcal">): number | null {
  const n = profile.customCaloriesKcal;
  return n != null && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** T8: a typed target under the floor, not yet confirmed. */
export function belowFloor(calories: number, sex: BiologicalSex | null | undefined): boolean {
  return calories < calorieFloor(sex);
}

/**
 * Daily calories: the typed value if any, otherwise goal calories. The floor applies unless the
 * user confirmed a lower typed value (T8).
 */
export function plannedCalories(profile: UserProfile): number {
  const typed = customCalories(profile);
  const floor = calorieFloor(profile.sex);
  if (typed != null) return typed < floor && !profile.customCaloriesBelowFloorOk ? floor : typed;
  return Math.max(floor, goalCaloriesBeforeFloor(profile));
}

/** True when the floor raised these calories (so the app says so, once). */
export function calorieFloorApplies(profile: UserProfile, calories: number): boolean {
  const floor = calorieFloor(profile.sex);
  // A lower target the user confirmed (T8) isn't the floor applying.
  if (customCalories(profile) != null && profile.customCaloriesBelowFloorOk) return false;
  const wanted = customCalories(profile) ?? goalCaloriesBeforeFloor(profile);
  return calories <= floor && wanted < floor;
}

export interface ComputedTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/** Maintenance TDEE from Mifflin–St Jeor × activity (no goal adjustment). */
export function computeFormulaTdee(profile: UserProfile): number {
  const activity: ActivityLevel = profile.activityLevel ?? "moderate";
  const bmr = bmrMifflinStJeor(profile.weightKg, profile.heightCm, profile.age, profile.sex);
  return Math.round(bmr * ACTIVITY_MULT[activity]);
}

/**
 * Uses Mifflin–St Jeor × activity (defaults to moderate if activity unknown).
 */
export function computeDailyTargets(profile: UserProfile): ComputedTargets {
  const calories = plannedCalories(profile);

  const proteinG = proteinGramsForProfile(profile);
  const proteinKcal = proteinG * 4;
  const remainingKcal = Math.max(0, calories - proteinKcal);
  const { carbKcal, fatKcal } = splitRemainingMacros(
    remainingKcal,
    profile.macroSplitPreference,
  );
  const fatG = Math.round(fatKcal / 9);
  const carbsG = Math.round(carbKcal / 4);
  const fiberG = Math.round((calories / 1000) * 14);

  return {
    calories,
    protein: proteinG,
    carbs: carbsG,
    fat: fatG,
    fiber: fiberG,
  };
}

/** Profile fields that feed calorie and macro targets. */
const TARGET_INPUTS = [
  "age",
  "sex",
  "heightCm",
  "weightKg",
  "goal",
  "activityLevel",
  "knownTdeeKcal",
  "proteinPreference",
  "minimumProteinGrams",
  "macroSplitPreference",
  "customCaloriesKcal",
  "customCaloriesBelowFloorOk",
] as const satisfies readonly (keyof UserProfile)[];

export function targetInputsChanged(prev: UserProfile | null | undefined, next: UserProfile): boolean {
  if (!prev) return true;
  return TARGET_INPUTS.some((key) => (prev[key] ?? null) !== (next[key] ?? null));
}

/**
 * Targets after a profile save: recalculated only when a target input changed (weight, goal,
 * activity, protein…). Otherwise the current targets stay, including an applied recommendation.
 */
export function targetsAfterProfileChange(
  prev: UserProfile | null | undefined,
  next: UserProfile,
  current: import("@/types").DailyTargets,
): import("@/types").DailyTargets {
  return targetInputsChanged(prev, next) ? computeDailyTargets(next) : current;
}
