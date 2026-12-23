import type { MealSizes, UserProfile } from "@/types/profile";
import { applyFitAnswers, type FitAnswers } from "@/utils/fitYourLife";
import type { Question } from "@/utils/questionQueue";
import {
  profilePatchFromRefine,
  type HouseholdCardValue,
  type RefineCardValues,
} from "@/components/ProfileRefineCards";
import { migrateProteinPreference } from "@/utils/proteinMinimum";

import {
  PERSONALIZED_TOPICS,
  stepConfig,
  topicsFor as topicsForContext,
  type PersonalizeTopic,
} from "@/onboarding/onboardingConfig";

/**
 * Personalization questions, asked one at a time after "Personalized" in onboarding. Their order,
 * wording and branching live in src/onboarding/onboardingConfig.ts; this file keeps the names other
 * screens use. "avoid" is asked of everyone right after meals, so it's not in this list.
 */
export type { PersonalizeTopic };

export type TopicId = PersonalizeTopic | "avoid";

export const TOPIC_ORDER: PersonalizeTopic[] = PERSONALIZED_TOPICS.map((t) => t.id);

export const TOPIC_TITLE: Record<TopicId, string> = {
  avoid: stepConfig("avoid").title!,
  ...(Object.fromEntries(PERSONALIZED_TOPICS.map((t) => [t.id, t.title])) as Record<PersonalizeTopic, string>),
};

/** The question-queue card for a topic skipped or not reached in onboarding. */
export const TOPIC_ASK: Record<PersonalizeTopic, string> = Object.fromEntries(
  PERSONALIZED_TOPICS.map((t) => [t.id, t.ask]),
) as Record<PersonalizeTopic, string>;

/** The topics asked for this household (branching from the config). */
export function topicsFor(householdPeople: number): PersonalizeTopic[] {
  return topicsForContext({ householdPeople });
}

/** Skipped, or not reached before "I'm done for now". */
export function unansweredTopics(asked: PersonalizeTopic[], answered: ReadonlySet<PersonalizeTopic>): PersonalizeTopic[] {
  return asked.filter((t) => !answered.has(t));
}

export function topicQuestionId(topic: PersonalizeTopic): string {
  return `topic:${topic}`;
}

/** Queue cards for unanswered topics. Yes opens that same question on Today. */
export function topicQuestions(topics: PersonalizeTopic[], now: Date): Question[] {
  return topics.map((topic) => ({
    id: topicQuestionId(topic),
    text: TOPIC_ASK[topic],
    why: "You skipped this during setup.",
    source: "onboarding",
    change: { kind: "askTopic", topic },
    addedAt: now.toISOString(),
  }));
}

/** Everything a topic screen edits. */
export type PersonalizeDraft = {
  refine: RefineCardValues;
  fit: FitAnswers;
  mealSizes: MealSizes;
  household: HouseholdCardValue | null;
};

const FIT_KEYS: Partial<Record<TopicId, keyof FitAnswers>> = {
  mealSources: "mealSources",
  cookingAmount: "cookingAmount",
  cookingLimits: "cookingLimits",
  budget: "budget",
};

/** The profile with one topic's answer applied; nothing else changes. */
export function applyTopic(profile: UserProfile, topic: TopicId, draft: PersonalizeDraft): UserProfile {
  // F3: the cooking topic also asks whether sides may be added automatically.
  if (topic === "cookingAmount") {
    return applyFitAnswers(profile, { cookingAmount: draft.fit.cookingAmount, autoAddSides: draft.fit.autoAddSides === true });
  }
  const fitKey = FIT_KEYS[topic];
  if (fitKey) return applyFitAnswers(profile, { [fitKey]: draft.fit[fitKey] } as FitAnswers);
  if (topic === "sizes") return { ...profile, mealSizes: draft.mealSizes, mealTiming: null };
  if (topic === "household") {
    const h = draft.household;
    if (!h) return profile;
    return {
      ...profile,
      householdMembers: h.members,
      householdFoodAvoidChips: h.avoidChips,
      householdFoodAvoidCustom: h.avoidCustom,
    };
  }
  const full = profilePatchFromRefine(draft.refine, {
    weightKg: profile.weightKg,
    heightCm: profile.heightCm,
    goal: profile.goal,
    proteinPreference: migrateProteinPreference(profile.proteinPreference),
  });
  const {
    favoriteFoodChips,
    dislikedFoodChips,
    favoriteFoodCustom,
    dislikedFoodCustom,
    preferredCuisines,
    avoidedProteinSources,
    knownTdeeKcal,
    macroSplitPreference,
    prioritizeMinProtein,
    minimumProteinCustom,
    minimumProteinGrams,
    ...rhythm
  } = full;
  switch (topic) {
    case "love":
      return { ...profile, favoriteFoodChips: favoriteFoodChips ?? [], favoriteFoodCustom };
    case "avoid":
      return { ...profile, dislikedFoodChips: dislikedFoodChips ?? [], dislikedFoodCustom, avoidedProteinSources };
    case "cuisines":
      return { ...profile, preferredCuisines };
    case "rhythm":
      return { ...profile, ...rhythm };
    case "targets":
      return { ...profile, knownTdeeKcal, macroSplitPreference, prioritizeMinProtein, minimumProteinCustom, minimumProteinGrams };
    default:
      return profile;
  }
}
