/**
 * Onboarding in one place: every question, its order and its branching. Change wording, order or
 * branching here; OnboardingFlow, PersonalizeQuestions and the Onboarding lab all read this file.
 *
 * Q1: everyone answers STEPS; "Personalized" then asks PERSONALIZED_TOPICS one at a time, each
 * optional, and a topic with `when` is only asked when its rule holds.
 */
import type { ActivityLevel, BiologicalSex, MainGoal } from "@/types/profile";

// ── Steps everyone sees, in order ────────────────────────────────────────────────────────────────

export type StepId = "welcome" | "household" | "stats" | "goal" | "meals" | "avoid" | "summary" | "choice";

export type StepConfig = {
  id: StepId;
  /** Heading on screen (null: the step's own component shows its heading). */
  title: string | null;
  hint?: string;
  /** Short name in the lab summary. */
  label: string;
  /** Counted in the "n of N" progress bar. */
  counted: boolean;
};

export const STEPS: StepConfig[] = [
  { id: "welcome", title: "Welcome to DailyPlate", label: "Welcome", counted: false },
  { id: "household", title: "Who is this food for?", label: "Household", counted: true },
  {
    id: "stats",
    title: "Your stats",
    hint: "These set your calorie and protein targets. Gender is optional.",
    label: "Stats",
    counted: true,
  },
  { id: "goal", title: "Main goal", hint: "What matters most right now?", label: "Goal", counted: true },
  { id: "meals", title: null, label: "Meals & protein", counted: true },
  { id: "avoid", title: "Any foods to avoid?", hint: "Optional. Skip if there's nothing.", label: "Foods to avoid", counted: true },
  { id: "summary", title: "Your targets", label: "Your targets", counted: true },
  { id: "choice", title: "How should DailyPlate work for you?", label: "Basic or Personalized", counted: true },
];

export const COUNTED_STEPS = STEPS.filter((s) => s.counted).map((s) => s.id);

export function stepConfig(id: StepId): StepConfig {
  return STEPS.find((s) => s.id === id)!;
}

/** The step after `id` in STEPS (null after the last one). */
export function nextStep(id: StepId): StepId | null {
  const i = STEPS.findIndex((s) => s.id === id);
  return STEPS[i + 1]?.id ?? null;
}

/** The step before `id` in STEPS (null before the first one). */
export function prevStep(id: StepId): StepId | null {
  const i = STEPS.findIndex((s) => s.id === id);
  return i > 0 ? STEPS[i - 1]!.id : null;
}

// ── Questions within the steps ───────────────────────────────────────────────────────────────────

export const STATS_FIELDS = {
  age: { title: "Age", hint: "Used only for your calorie target." },
  sex: { title: "Gender", hint: "Used in the energy equation if you share it." },
  activity: { title: "Activity level", hint: "How active is a typical week?" },
} as const;

export const SEX_OPTIONS: { id: BiologicalSex; label: string }[] = [
  { id: "male", label: "Male" },
  { id: "female", label: "Female" },
  { id: "unspecified", label: "Prefer not to say" },
];

export const ACTIVITY_OPTIONS: { id: ActivityLevel; label: string; recommended?: boolean }[] = [
  { id: "sedentary", label: "Sedentary" },
  { id: "light", label: "Lightly active" },
  { id: "moderate", label: "Moderately active", recommended: true },
  { id: "very", label: "Very active" },
];

export const DEFAULT_ACTIVITY: ActivityLevel = "moderate";

export const GOAL_OPTIONS: { id: MainGoal; label: string }[] = [
  { id: "lose", label: "Lose weight" },
  { id: "maintain", label: "Maintain weight" },
  { id: "gain", label: "Gain muscle" },
  { id: "health", label: "Improve energy & health" },
];

export const CHOICE_TEXT = {
  title: "How should DailyPlate work for you?",
  basic: "Straightforward plans sized to your goals. Minimal questions.",
  personalized:
    "Plans adapt to your tastes, schedule and how you get food. This means more questions and input from you over time.",
  footer: "Either way, your meal plan, grocery list and tracking work fully. You can switch anytime in Settings.",
  firstQuestionNote: "Skip anything. Your plan works either way.",
} as const;

// ── Personalized questions, in order, with their branching ───────────────────────────────────────

export type PersonalizeTopic =
  | "sizes"
  | "love"
  | "mealSources"
  | "cookingAmount"
  | "cookingLimits"
  | "budget"
  | "cuisines"
  | "rhythm"
  | "household"
  | "targets";

/** What branching rules can look at. */
export type BranchContext = { householdPeople: number };

export type TopicConfig = {
  id: PersonalizeTopic;
  title: string;
  /** The question card when it was skipped or not reached in onboarding. */
  ask: string;
  /** Branching: asked only when this holds. Omitted = always asked. */
  when?: (ctx: BranchContext) => boolean;
  /** The rule in words, for the lab summary. */
  whenText?: string;
};

/** Most plan-changing first. */
export const PERSONALIZED_TOPICS: TopicConfig[] = [
  { id: "sizes", title: "How big should each meal be?", ask: "Want to set Light, Normal or Large for each meal?" },
  { id: "love", title: "Foods you love", ask: "Want to tell DailyPlate which foods you love?" },
  {
    id: "mealSources",
    title: "How do you usually get each meal?",
    ask: "Want to tell DailyPlate how you usually get each meal?",
  },
  {
    id: "cookingAmount",
    title: "How much cooking works for you?",
    ask: "Want to tell DailyPlate how much cooking works for you?",
  },
  {
    id: "cookingLimits",
    title: "Anything that limits cooking?",
    ask: "Anything that limits your cooking? Want to tell DailyPlate?",
  },
  { id: "budget", title: "Food budget?", ask: "Want to set a food budget for your plans?" },
  { id: "cuisines", title: "Cuisines you like", ask: "Want to pick cuisines you like?" },
  { id: "rhythm", title: "How often do you shop and cook?", ask: "Want to set how often you shop and cook?" },
  {
    id: "household",
    title: "About the people you cook for",
    ask: "Want to add details about the people you cook for?",
    when: (ctx) => ctx.householdPeople > 1,
    whenText: "only when more than one person eats",
  },
  { id: "targets", title: "Fine-tune your targets", ask: "Want to fine-tune your calorie and protein targets?" },
];

/** The personalized questions asked for this context, in order. */
export function topicsFor(ctx: BranchContext): PersonalizeTopic[] {
  return PERSONALIZED_TOPICS.filter((t) => !t.when || t.when(ctx)).map((t) => t.id);
}

/** Questions branching leaves out for this context, with the rule in words. */
export function skippedByBranching(ctx: BranchContext): { id: PersonalizeTopic; rule: string }[] {
  return PERSONALIZED_TOPICS.filter((t) => t.when && !t.when(ctx)).map((t) => ({ id: t.id, rule: t.whenText ?? "branching rule" }));
}

export function topicConfig(id: PersonalizeTopic): TopicConfig {
  return PERSONALIZED_TOPICS.find((t) => t.id === id)!;
}
