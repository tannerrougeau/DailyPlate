/**
 * The profile onboarding builds from its answers. Pure, so the app, the Onboarding lab and tests all
 * build it the same way. (Moved unchanged out of OnboardingFlow.)
 */
import type { BiologicalSex, MainGoal, UserProfile } from "@/types/profile";
import { profilePatchFromRefine } from "@/components/ProfileRefineCards";
import {
  HEIGHT_CM_MAX,
  HEIGHT_CM_MIN,
  WEIGHT_KG_MAX,
  WEIGHT_KG_MIN,
  heightCmFromFeetInches,
  weightKgFromInput,
} from "@/utils/bodyMeasurements";
import { applyFitAnswers } from "@/utils/fitYourLife";
import {
  clampAdults,
  clampChildren,
  householdPresetFromCounts,
  syncHouseholdMembers,
} from "@/utils/household";
import { mealsPerDayFromSelections, planningDefaultsForNewProfile } from "@/utils/planningPrefs";
import type { OnboardingAnswers } from "@/onboarding/onboardingResult";

export type BodyStats = { age: number; sex: BiologicalSex; heightCm: number; weightKg: number };

/** Age 13–120, or null. */
export function parsedAge(a: OnboardingAnswers): number | null {
  const n = Number(a.age);
  return Number.isFinite(n) && n >= 13 && n <= 120 ? Math.round(n) : null;
}

/** All four stats filled in and in range. */
export function statsComplete(a: OnboardingAnswers): boolean {
  return (
    parsedAge(a) != null &&
    heightCmFromFeetInches(a.heightFeet, a.heightInches) != null &&
    weightKgFromInput(a.weightValue, a.weightUnit) != null
  );
}

/** Age, gender, height and weight, with height and weight held to their limits. */
export function bodyStatsFrom(a: OnboardingAnswers): BodyStats | null {
  const age = parsedAge(a);
  const heightCm = heightCmFromFeetInches(a.heightFeet, a.heightInches);
  const weightKg = weightKgFromInput(a.weightValue, a.weightUnit);
  if (age == null || heightCm == null || weightKg == null) return null;
  return {
    age,
    sex: a.sex,
    heightCm: Math.min(HEIGHT_CM_MAX, Math.max(HEIGHT_CM_MIN, heightCm)),
    weightKg: Math.min(WEIGHT_KG_MAX, Math.max(WEIGHT_KG_MIN, weightKg)),
  };
}

/** Everything onboarding needs before it can finish. */
export function canFinishOnboarding(a: OnboardingAnswers): boolean {
  return Boolean(a.goal && a.eatenMeals.length >= 1 && a.householdAdults >= 1 && statsComplete(a));
}

/** The profile from the steps everyone answers (used for the targets preview too). */
export function onboardingBaseProfile(a: OnboardingAnswers, goalId: MainGoal): UserProfile {
  const body = bodyStatsFrom(a);
  if (!body) {
    throw new Error("Body stats are required before building a plan.");
  }
  const meals = mealsPerDayFromSelections(a.eatenMeals, a.snacksPerDay);
  const patch = profilePatchFromRefine(a.refine, {
    weightKg: body.weightKg,
    heightCm: body.heightCm,
    goal: goalId,
    proteinPreference: a.proteinPreference,
  });
  return {
    age: body.age,
    sex: body.sex,
    heightCm: body.heightCm,
    weightKg: body.weightKg,
    goal: goalId,
    mealTiming: null,
    ...planningDefaultsForNewProfile(),
    ...patch,
    favoriteFoodChips: patch.favoriteFoodChips ?? [],
    dislikedFoodChips: patch.dislikedFoodChips ?? [],
    proteinPreference: a.proteinPreference,
    eatenMeals: a.eatenMeals,
    snacksPerDay: a.snacksPerDay,
    mealsPerDay: meals,
    activityLevel: a.activity,
    householdPreset: householdPresetFromCounts(a.householdAdults, a.householdChildren),
    householdCustomCount: null,
    householdAdults: clampAdults(a.householdAdults),
    householdChildren: clampChildren(a.householdChildren),
    householdMembers: syncHouseholdMembers(a.householdAdults, a.householdChildren, a.householdMembers),
    householdFoodAvoidChips: a.householdAvoidChips,
    householdFoodAvoidCustom: a.householdAvoidCustom,
  };
}

/**
 * The profile onboarding saves: the base profile with the "fit your life" answers and meal sizes
 * applied, and the mode chosen. Null until onboarding can finish.
 */
export function onboardingProfile(a: OnboardingAnswers, basic: boolean): UserProfile | null {
  if (!canFinishOnboarding(a) || !a.goal) return null;
  const withFit = applyFitAnswers(onboardingBaseProfile(a, a.goal), a.fitAnswers);
  return {
    ...withFit,
    basicMode: basic,
    ...(Object.keys(a.mealSizes).length > 0 ? { mealSizes: a.mealSizes } : {}),
  };
}
