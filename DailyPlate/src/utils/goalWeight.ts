import type { DailyTargets } from "@/types";
import type { MainGoal, UserProfile } from "@/types/profile";
import { calorieFloor, calorieFloorApplies, computeDailyTargets, customCalories } from "@/utils/tdee";
import { goalLinkedProteinGrams, isCustomProteinOverride, migrateProteinPreference } from "@/utils/proteinMinimum";

export type GoalWeightChange = { goal?: MainGoal; weightKg?: number };

export type GoalWeightPreview = {
  /** Profile fields to save on Yes (P5). */
  fields: Partial<Pick<UserProfile, "goal" | "weightKg" | "minimumProteinGrams" | "minimumProteinCustom">>;
  current: { calories: number; protein: number };
  next: { calories: number; protein: number };
  /** T5: hand-set values that stay, in plain words. */
  kept: string[];
  /** T8: the floor sets the new calories; the note to show, or null. */
  floorNote: string | null;
};

const fmt = (n: number) => Math.round(n).toLocaleString();

/** T9: what changing the goal or current weight would do to the targets, before the Yes. */
export function goalWeightChange(
  profile: UserProfile,
  currentTargets: Pick<DailyTargets, "calories" | "protein">,
  change: GoalWeightChange,
): GoalWeightPreview {
  const preference = migrateProteinPreference(profile.proteinPreference);
  // Decide "protein set by hand" from the old goal and weight, so an automatic value from before
  // isn't mistaken for a typed one once the formula's inputs change.
  const proteinCustom =
    profile.minimumProteinCustom ??
    isCustomProteinOverride(profile.minimumProteinGrams, {
      goal: profile.goal,
      preference,
      weightKg: profile.weightKg,
      heightCm: profile.heightCm,
    });
  const fields: GoalWeightPreview["fields"] = {};
  if (change.goal && change.goal !== profile.goal) fields.goal = change.goal;
  if (change.weightKg != null && change.weightKg > 0 && change.weightKg !== profile.weightKg) fields.weightKg = change.weightKg;
  const goal = fields.goal ?? profile.goal;
  const weightKg = fields.weightKg ?? profile.weightKg;
  fields.minimumProteinCustom = proteinCustom;
  if (!proteinCustom) {
    fields.minimumProteinGrams = goalLinkedProteinGrams({ goal, preference, weightKg, heightCm: profile.heightCm });
  }
  const nextProfile: UserProfile = { ...profile, ...fields };
  const t = computeDailyTargets(nextProfile);

  const kept: string[] = [];
  const typedKcal = customCalories(profile);
  if (typedKcal != null) kept.push(`Calorie target you set (${fmt(typedKcal)} kcal)`);
  if (proteinCustom && profile.minimumProteinGrams != null && profile.minimumProteinGrams > 0) {
    kept.push(`Protein minimum you set (${fmt(profile.minimumProteinGrams)} g)`);
  }
  if (fields.weightKg != null && typedKcal == null && profile.knownTdeeKcal != null && profile.knownTdeeKcal > 0) {
    kept.push(`Maintenance calories you entered (${fmt(profile.knownTdeeKcal)} kcal)`);
  }

  const who = profile.sex === "male" ? " for men" : profile.sex === "female" ? " for women" : "";
  const floorNote = calorieFloorApplies(nextProfile, t.calories)
    ? `This uses ${fmt(calorieFloor(profile.sex))} kcal, the lowest DailyPlate plans${who}.`
    : null;

  return {
    fields,
    current: { calories: Math.round(currentTargets.calories), protein: Math.round(currentTargets.protein) },
    next: { calories: t.calories, protein: t.protein },
    kept,
    floorNote,
  };
}
