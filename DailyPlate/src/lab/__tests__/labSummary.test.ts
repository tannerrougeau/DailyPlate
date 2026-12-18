import { describe, expect, it } from "vitest";
import { labSummary, labSummaryText } from "@/lab/labSummary";
import { defaultOnboardingAnswers, type OnboardingResult } from "@/onboarding/onboardingResult";
import { topicsFor } from "@/onboarding/onboardingConfig";
import type { UserProfile } from "@/types/profile";
import { computeDailyTargets } from "@/utils/tdee";

const answers = {
  ...defaultOnboardingAnswers(),
  age: "35",
  sex: "male" as const,
  heightFeet: "5",
  heightInches: "10",
  weightValue: "180",
  weightUnit: "lbs" as const,
  goal: "lose" as const,
  householdAdults: 1,
  householdChildren: 0,
  fitAnswers: { budget: "tight" as const },
};

const profile = {
  age: 35,
  sex: "male",
  heightCm: 177.8,
  weightKg: 81.6,
  activityLevel: "moderate",
  goal: "lose",
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 1,
  mealsPerDay: 4,
} as unknown as UserProfile;

const run = (over: Partial<OnboardingResult>): OnboardingResult => ({
  answers,
  profile,
  choice: "personalized",
  topics: topicsFor({ householdPeople: 1 }),
  answered: ["budget"],
  skipped: ["sizes"],
  openSettingsAfter: false,
  ...over,
});

const line = (r: OnboardingResult, section: string, label: string) =>
  labSummary(r).find((s) => s.title === section)!.lines.find((l) => l.label === label)!;

describe("Item 55: Onboarding lab summary", () => {
  it("marks each Personalized question: answered, skipped, not reached, skipped by branching", () => {
    const r = run({});
    expect(line(r, "Personalized questions", "Food budget?").text).toMatch(/^Answered: .*tight/);
    expect(line(r, "Personalized questions", "How big should each meal be?").text).toBe("Skipped by you");
    expect(line(r, "Personalized questions", "Foods you love").text).toBe(`Not reached ("I'm done for now")`);
    const household = line(r, "Personalized questions", "About the people you cook for");
    expect(household.text).toMatch(/^Skipped by branching \(only when more than one person eats; 1 person here\)/);
    expect(household.change).toBeUndefined();
  });

  it("shows the level, starting display, questions for later and the targets it would set", () => {
    const r = run({});
    expect(line(r, "Resulting level", "Level").text).toBe("Personalized");
    expect(line(r, "Resulting level", "Starting display").text).toBe("Detailed");
    expect(line(r, "Resulting level", "Questions saved for later").text).not.toContain("Food budget?");
    expect(line(r, "Resulting level", "Questions saved for later").text).toContain("Foods you love");
    const t = computeDailyTargets(profile);
    expect(line(r, "Targets it would set", "Calories").text).toBe(`${t.calories.toLocaleString()} kcal`);
    expect(line(r, "Targets it would set", "Protein").text).toBe(`${t.protein} g`);
  });

  it("Basic: no Personalized question is asked and nothing is saved for later", () => {
    const r = run({ choice: "basic", answered: [], skipped: [] });
    const lines = labSummary(r).find((s) => s.title === "Personalized questions")!.lines;
    expect(lines.filter((l) => l.text === "Not asked (Basic)")).toHaveLength(9);
    expect(line(r, "Resulting level", "Level").text).toBe("Basic");
    expect(line(r, "Resulting level", "Starting display").text).toBe("Basic");
    expect(line(r, "Resulting level", "Questions saved for later").text).toBe("none");
  });

  it("Change jumps back to that question with every answer kept", () => {
    const r = run({});
    expect(line(r, "Answers", "Stats").change).toMatchObject({ step: "stats", answers });
    expect(line(r, "Answers", "Stats").text).toBe("35 · Male · 5 ft 10 in (178 cm) · 180 lb (81.6 kg) · Moderately active");
    const budget = line(r, "Personalized questions", "Food budget?").change!;
    expect(budget.step).toBe("personalize");
    expect(r.topics[budget.topicIndex!]).toBe("budget");
    expect(budget.answered).toEqual(["budget"]);
  });

  it("Copy summary has every section as plain text", () => {
    const text = labSummaryText(run({}));
    for (const h of ["## Answers", "## Personalized questions", "## Resulting level", "## Targets it would set"]) {
      expect(text).toContain(h);
    }
    expect(text).toContain("- Goal: Lose weight");
  });

  it("midway (no goal yet) there are no targets", () => {
    const r = run({ profile: null, choice: null, answered: [], skipped: [] });
    expect(line(r, "Targets it would set", "Targets").text).toMatch(/Not yet/);
  });
});
