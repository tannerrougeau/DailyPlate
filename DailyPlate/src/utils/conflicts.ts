/**
 * T7: when a request clashes with a hand-set value or stated tastes, show the trade-off and let
 * the user choose. T8: a typed target below the calorie floor is explained and confirmed, never blocked.
 */
import type { Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import { splitRemainingMacros } from "@/utils/macroSplit";
import { goalLinkedProteinGrams } from "@/utils/proteinMinimum";
import { avoidConflictQuestions, type QuestionChange } from "@/utils/questionQueue";
import { calorieFloor } from "@/utils/tdee";

/** A hand-set protein minimum above this share of calories leaves too little for carbs and fat. */
export const PROTEIN_CLASH_SHARE = 0.4;

export type ProteinClash = {
  calories: number;
  proteinG: number;
  /** Protein's share of the calories, in whole percent. */
  sharePct: number;
  recommendedG: number;
  carbsG: number;
  fatG: number;
  /** kcal left for carbs and fat. */
  leftKcal: number;
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** T7: the user's typed protein minimum vs a new calorie target. Null when there's no clash. */
export function proteinClash(
  profile: Pick<
    UserProfile,
    "minimumProteinCustom" | "minimumProteinGrams" | "goal" | "proteinPreference" | "weightKg" | "heightCm" | "macroSplitPreference"
  >,
  calories: number,
): ProteinClash | null {
  const proteinG = profile.minimumProteinGrams;
  if (!profile.minimumProteinCustom || proteinG == null || !(proteinG > 0) || !(calories > 0)) return null;
  const share = (proteinG * 4) / calories;
  if (share <= PROTEIN_CLASH_SHARE) return null;
  const leftKcal = Math.max(0, calories - proteinG * 4);
  const { carbKcal, fatKcal } = splitRemainingMacros(leftKcal, profile.macroSplitPreference);
  return {
    calories,
    proteinG,
    sharePct: Math.round(share * 100),
    recommendedG: goalLinkedProteinGrams({
      goal: profile.goal,
      preference: profile.proteinPreference,
      weightKg: profile.weightKg,
      heightCm: profile.heightCm,
    }),
    carbsG: Math.round(carbKcal / 4),
    fatG: Math.round(fatKcal / 9),
    leftKcal: Math.round(leftKcal),
  };
}

export function proteinClashText(c: ProteinClash): string {
  return (
    `Your protein minimum of ${c.proteinG} g would be ${c.sharePct}% of ${fmt(c.calories)} kcal, ` +
    `leaving ${fmt(c.leftKcal)} kcal for carbs and fat (about ${c.carbsG} g carbs, ${c.fatG} g fat).`
  );
}

export type TasteClash = {
  text: string;
  /** "Take X off my avoid list" for each avoided food the recipe has. */
  unavoid: Extract<QuestionChange, { kind: "unavoid" }>[];
  /** The recipe itself was marked "not for me". */
  disliked: boolean;
};

/** T7: a recipe the user picked vs their avoid list and dislikes. Null when nothing clashes. */
export function tasteClash(
  recipe: Pick<Recipe, "id" | "name" | "ingredients">,
  profile: UserProfile | null,
  dislikedIds: string[],
): TasteClash | null {
  if (!profile) return null;
  const unavoid = avoidConflictQuestions(recipe, profile, new Date())
    .map((q) => q.change)
    .filter((c): c is Extract<QuestionChange, { kind: "unavoid" }> => c.kind === "unavoid");
  const disliked = dislikedIds.includes(recipe.id);
  if (unavoid.length === 0 && !disliked) return null;
  const labels = unavoid.map((c) => c.label);
  const avoidText =
    labels.length > 0
      ? `${recipe.name} has ${joinAnd(labels)}, which you asked to avoid.`
      : "";
  const dislikeText = disliked ? `You marked ${recipe.name} as not for you.` : "";
  return { text: [avoidText, dislikeText].filter(Boolean).join(" "), unavoid, disliked };
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** T8: the explanation shown before a typed target below the floor is used. */
export function belowFloorText(calories: number, sex: UserProfile["sex"] | null | undefined): string {
  const floor = calorieFloor(sex);
  const who = sex === "male" ? " for men" : sex === "female" ? " for women" : "";
  return (
    `${fmt(calories)} kcal is below the ${fmt(floor)} kcal a day we normally plan${who}. ` +
    "Eating this little makes it hard to get enough protein, vitamins and minerals, and is best done with medical guidance."
  );
}
