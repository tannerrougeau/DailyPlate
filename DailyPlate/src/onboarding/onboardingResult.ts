import type { RecipeMealSlotId } from "@/types";
import type {
  ActivityLevel,
  BiologicalSex,
  HouseholdMember,
  MainGoal,
  MealSizes,
  ProteinPreference,
  UserProfile,
} from "@/types/profile";
import type { WeightUnit } from "@/utils/bodyMeasurements";
import type { FitAnswers } from "@/utils/fitYourLife";
import { defaultRefineValues, type RefineCardValues } from "@/components/ProfileRefineCards";
import { DEFAULT_ACTIVITY, type PersonalizeTopic, type StepId } from "@/onboarding/onboardingConfig";
import { HOUSEHOLD_ADULTS_DEFAULT, syncHouseholdMembers } from "@/utils/household";
import { DEFAULT_EATEN_MEALS, DEFAULT_PROTEIN_PREFERENCE, DEFAULT_SNACKS_PER_DAY } from "@/utils/planningPrefs";

/** Every answer onboarding collects, as typed on screen. */
export type OnboardingAnswers = {
  age: string;
  sex: BiologicalSex;
  heightFeet: string;
  heightInches: string;
  weightValue: string;
  weightUnit: WeightUnit;
  goal: MainGoal | null;
  activity: ActivityLevel;
  proteinPreference: ProteinPreference;
  eatenMeals: RecipeMealSlotId[];
  snacksPerDay: number;
  householdAdults: number;
  householdChildren: number;
  householdMembers: HouseholdMember[];
  refine: RefineCardValues;
  householdAvoidChips: string[];
  householdAvoidCustom: string;
  fitAnswers: FitAnswers;
  mealSizes: MealSizes;
  /** "Save your account" was tapped on the targets screen. */
  openSettingsAfter: boolean;
};

/** Onboarding's starting answers (the same defaults a new user sees). */
export function defaultOnboardingAnswers(): OnboardingAnswers {
  return {
    age: "",
    sex: "unspecified",
    heightFeet: "",
    heightInches: "",
    weightValue: "",
    weightUnit: "lbs",
    goal: null,
    activity: DEFAULT_ACTIVITY,
    proteinPreference: DEFAULT_PROTEIN_PREFERENCE,
    eatenMeals: [...DEFAULT_EATEN_MEALS],
    snacksPerDay: DEFAULT_SNACKS_PER_DAY,
    householdAdults: HOUSEHOLD_ADULTS_DEFAULT,
    householdChildren: 0,
    householdMembers: syncHouseholdMembers(HOUSEHOLD_ADULTS_DEFAULT, 0),
    refine: defaultRefineValues(),
    householdAvoidChips: [],
    householdAvoidCustom: "",
    fitAnswers: {},
    mealSizes: {},
    openSettingsAfter: false,
  };
}

export type OnboardingChoice = "basic" | "personalized";

/** What onboarding hands back: the app saves it; the Onboarding lab only shows it. */
export type OnboardingResult = {
  answers: OnboardingAnswers;
  /** Null until stats and a goal are filled in (the lab can show a summary midway). */
  profile: UserProfile | null;
  choice: OnboardingChoice | null;
  /** Personalized questions asked for this household, in order. */
  topics: PersonalizeTopic[];
  answered: PersonalizeTopic[];
  skipped: PersonalizeTopic[];
  openSettingsAfter: boolean;
};

/** Where to start (Onboarding lab: "Change an answer" keeps every answer). */
export type OnboardingStart = {
  answers: OnboardingAnswers;
  step: StepId | "personalize";
  topicIndex?: number;
  answered?: PersonalizeTopic[];
  skipped?: PersonalizeTopic[];
  choice?: OnboardingChoice | null;
};

/** Topics asked but neither answered nor skipped ("I'm done for now" came first). */
export function notReached(r: Pick<OnboardingResult, "topics" | "answered" | "skipped">): PersonalizeTopic[] {
  return r.topics.filter((t) => !r.answered.includes(t) && !r.skipped.includes(t));
}

/** Starting display after onboarding: detailed only for Personalized with something answered. */
export function startingDisplayFor(r: Pick<OnboardingResult, "choice" | "answered">): "basic" | "detailed" {
  return r.choice === "personalized" && r.answered.length > 0 ? "detailed" : "basic";
}

/** Questions that go to the question queue: Personalized topics not answered. */
export function queuedTopics(r: Pick<OnboardingResult, "choice" | "topics" | "answered">): PersonalizeTopic[] {
  return r.choice === "personalized" ? r.topics.filter((t) => !r.answered.includes(t)) : [];
}
