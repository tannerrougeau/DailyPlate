import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "@/store/useAppStore";
import { defaultOnboardingAnswers, type OnboardingResult } from "@/onboarding/onboardingResult";
import { topicsFor } from "@/onboarding/onboardingConfig";
import type { UserProfile } from "@/types/profile";
import { computeDailyTargets } from "@/utils/tdee";
import { startingDisplayPrefs } from "@/utils/displayPrefs";

const profile = {
  age: 35,
  sex: "male",
  heightCm: 178,
  weightKg: 82,
  activityLevel: "moderate",
  goal: "lose",
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 1,
  mealsPerDay: 4,
} as unknown as UserProfile;

const result = (over: Partial<OnboardingResult>): OnboardingResult => ({
  answers: defaultOnboardingAnswers(),
  profile,
  choice: "personalized",
  topics: topicsFor({ householdPeople: 1 }),
  answered: ["sizes"],
  skipped: ["love"],
  openSettingsAfter: false,
  ...over,
});

describe("Item 55: the app saves onboarding exactly as before", () => {
  beforeEach(() => {
    useAppStore.setState({ onboardingComplete: false, questionQueue: [], openSettingsOnStart: false });
  });

  it("Personalized: profile, targets, detailed display, done, unanswered questions queued", () => {
    useAppStore.getState().completeOnboarding(result({ openSettingsAfter: true }));
    const s = useAppStore.getState();
    expect(s.onboardingComplete).toBe(true);
    expect(s.userProfile).toMatchObject({ goal: "lose", weightKg: 82 });
    expect(s.targets.calories).toBe(computeDailyTargets(profile).calories);
    expect(s.displayPrefs).toEqual(startingDisplayPrefs("detailed"));
    const queued = s.questionQueue.map((q) => JSON.stringify(q)).join(" ");
    expect(queued).toContain("love");
    expect(queued).not.toContain('"sizes"');
    expect(s.openSettingsOnStart).toBe(true);
  });

  it("Basic: done, nothing queued", () => {
    useAppStore.getState().completeOnboarding(result({ choice: "basic", answered: [], skipped: [] }));
    const s = useAppStore.getState();
    expect(s.onboardingComplete).toBe(true);
    expect(s.questionQueue).toEqual([]);
    expect(s.displayPrefs).toEqual(startingDisplayPrefs("basic"));
    expect(s.openSettingsOnStart).toBe(false);
  });

  it("does nothing until there's a profile and a choice", () => {
    useAppStore.getState().completeOnboarding(result({ profile: null }));
    expect(useAppStore.getState().onboardingComplete).toBe(false);
  });
});
