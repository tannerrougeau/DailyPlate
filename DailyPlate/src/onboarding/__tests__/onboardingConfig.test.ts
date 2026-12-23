import { describe, expect, it } from "vitest";
import {
  ACTIVITY_OPTIONS,
  COUNTED_STEPS,
  GOAL_OPTIONS,
  nextStep,
  PERSONALIZED_TOPICS,
  prevStep,
  SEX_OPTIONS,
  skippedByBranching,
  STEPS,
  topicsFor,
} from "@/onboarding/onboardingConfig";
import { TOPIC_ASK, TOPIC_ORDER, TOPIC_TITLE, topicsFor as legacyTopicsFor } from "@/utils/personalizeTopics";

describe("Item 55: onboarding questions, order and branching live in one config", () => {
  it("keeps today's steps, order and wording", () => {
    expect(STEPS.map((s) => s.id)).toEqual(["welcome", "household", "stats", "goal", "meals", "avoid", "summary", "choice"]);
    expect(COUNTED_STEPS).toEqual(["household", "stats", "goal", "meals", "avoid", "summary", "choice"]);
    expect(STEPS.map((s) => s.title)).toEqual([
      "Welcome to DailyPlate",
      "Who is this food for?",
      "Your stats",
      "Main goal",
      null,
      "Any foods to avoid?",
      "Your targets",
      "How should DailyPlate work for you?",
    ]);
    expect(GOAL_OPTIONS.map((o) => o.label)).toEqual(["Lose weight", "Maintain weight", "Gain muscle", "Improve energy & health"]);
    expect(SEX_OPTIONS.map((o) => o.label)).toEqual(["Male", "Female", "Prefer not to say"]);
    expect(ACTIVITY_OPTIONS.map((o) => o.label)).toEqual(["Sedentary", "Lightly active", "Moderately active", "Very active"]);
  });

  it("keeps the Personalized questions in the same order, and the old names still work", () => {
    const order = ["sizes", "love", "mealSources", "cookingAmount", "cookingLimits", "budget", "cuisines", "rhythm", "household", "targets"];
    expect(PERSONALIZED_TOPICS.map((t) => t.id)).toEqual(order);
    expect(TOPIC_ORDER).toEqual(order);
    expect(TOPIC_TITLE.avoid).toBe("Any foods to avoid?");
    expect(TOPIC_TITLE.household).toBe("About the people you cook for");
    expect(TOPIC_ASK.budget).toBe("Want to set a food budget for your plans?");
  });

  it("asks about the household only when more than one person eats", () => {
    expect(topicsFor({ householdPeople: 1 })).not.toContain("household");
    expect(topicsFor({ householdPeople: 3 })).toContain("household");
    expect(legacyTopicsFor(1)).toEqual(topicsFor({ householdPeople: 1 }));
    expect(skippedByBranching({ householdPeople: 1 })).toEqual([
      { id: "household", rule: "only when more than one person eats" },
    ]);
    expect(skippedByBranching({ householdPeople: 3 })).toEqual([]);
  });

  it("next and back follow the order", () => {
    expect(nextStep("welcome")).toBe("household");
    expect(nextStep("avoid")).toBe("summary");
    expect(nextStep("choice")).toBeNull();
    expect(prevStep("stats")).toBe("household");
    expect(prevStep("welcome")).toBeNull();
  });
});
