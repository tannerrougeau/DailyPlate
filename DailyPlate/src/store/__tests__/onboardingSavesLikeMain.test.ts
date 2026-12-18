import "@/test/pinnedClock";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultOnboardingAnswers, type OnboardingAnswers, type OnboardingResult } from "@/onboarding/onboardingResult";
import { onboardingProfile } from "@/onboarding/onboardingProfile";
import { topicsFor } from "@/onboarding/onboardingConfig";
import { unansweredTopics, type PersonalizeTopic } from "@/utils/personalizeTopics";

/**
 * Item 55: finishing onboarding in the live app saves exactly what main saved. Main's OnboardingFlow
 * ran the sequence in `mainFinish` itself; the app now runs `completeOnboarding` with the result.
 * Both run from the same starting state, and everything the app saves is compared.
 */

/** In-memory localStorage, so the store saves exactly as it does in the browser (set before any import). */
const disk = vi.hoisted(() => {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
  // zustand's persist reads window.localStorage.
  const g = globalThis as { localStorage?: Storage; window?: unknown };
  g.localStorage = storage;
  g.window ??= { localStorage: storage };
  return data;
});

type Store = typeof import("@/store/useAppStore");
let useAppStore: Store["useAppStore"];
let applyProfileToTargets: Store["applyProfileToTargets"];
let start: Record<string, unknown>;
beforeAll(async () => {
  ({ useAppStore, applyProfileToTargets } = await import("@/store/useAppStore"));
  start = structuredClone(
    Object.fromEntries(Object.entries(useAppStore.getState()).filter(([, v]) => typeof v !== "function")),
  );
});

// Same random numbers and ids for both runs, so any difference is a real one.
function seedRandom() {
  let x = 42;
  vi.spyOn(Math, "random").mockImplementation(() => ((x = (x * 16807) % 2147483647) - 1) / 2147483646);
  let id = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`);
}
afterEach(() => vi.restoreAllMocks());

function reset() {
  useAppStore.setState(structuredClone(start));
  disk.clear();
  seedRandom();
}
/** Exactly what the app wrote to the device (dailyplate-storage), which is also what it syncs. */
const saved = () => JSON.parse(disk.get("dailyplate-storage") ?? "null");

/** Main's finish(), call for call (src/onboarding/OnboardingFlow.tsx on main). */
function mainFinish(a: OnboardingAnswers, basic: boolean, answered: Set<PersonalizeTopic>) {
  const s = useAppStore.getState();
  const profile = onboardingProfile(a, basic)!;
  const personalizeTopics = topicsFor({ householdPeople: a.householdAdults + a.householdChildren });
  s.setUserProfile(profile);
  s.setTargets(applyProfileToTargets(profile));
  s.setStartingDisplay(!basic && answered.size > 0 ? "detailed" : "basic");
  s.finishOnboarding();
  if (!basic) useAppStore.getState().queueTopicQuestions(unansweredTopics(personalizeTopics, answered));
  if (a.openSettingsAfter) useAppStore.getState().requestOpenSettings();
}

/** What OnboardingFlow now hands the app. */
function result(a: OnboardingAnswers, basic: boolean, answered: PersonalizeTopic[], skipped: PersonalizeTopic[] = []): OnboardingResult {
  return {
    answers: a,
    profile: onboardingProfile(a, basic),
    choice: basic ? "basic" : "personalized",
    topics: topicsFor({ householdPeople: a.householdAdults + a.householdChildren }),
    answered,
    skipped,
    openSettingsAfter: a.openSettingsAfter,
  };
}

const full: OnboardingAnswers = {
  ...defaultOnboardingAnswers(),
  age: "35",
  sex: "female",
  heightFeet: "5",
  heightInches: "6",
  weightValue: "150",
  weightUnit: "lbs",
  goal: "lose",
  activity: "light",
  proteinPreference: "more",
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 2,
  householdAdults: 2,
  householdChildren: 1,
  householdAvoidChips: ["Peanuts"],
  householdAvoidCustom: "shellfish",
  refine: { ...defaultOnboardingAnswers().refine, favoriteChips: ["Chicken"], dislikedChips: ["Mushrooms"] },
  fitAnswers: { budget: "tight", cookingAmount: "some" },
  mealSizes: { lunch: "large" },
};

const cases: [string, OnboardingAnswers, boolean, PersonalizeTopic[], PersonalizeTopic[]][] = [
  ["Personalized, some answered, some skipped, Save your account", { ...full, openSettingsAfter: true }, false, ["sizes", "budget"], ["love"]],
  ["Personalized, nothing answered", full, false, [], ["sizes"]],
  ["Basic", full, true, [], []],
  ["Basic, defaults, one person, kg", { ...defaultOnboardingAnswers(), age: "60", heightFeet: "6", heightInches: "0", weightValue: "90", weightUnit: "kg", goal: "maintain", householdAdults: 1, householdMembers: defaultOnboardingAnswers().householdMembers.slice(0, 1) }, true, [], []],
];

describe("Item 55: finishing onboarding saves the same profile and settings as main", () => {
  beforeEach(() => reset());

  for (const [name, a, basic, answered, skipped] of cases) {
    it(name, () => {
      reset();
      mainFinish(a, basic, new Set(answered));
      const before = saved();

      reset();
      useAppStore.getState().completeOnboarding(result(a, basic, answered, skipped));
      const after = saved();

      expect(before).not.toBeNull();
      expect(after).toEqual(before);
      expect(after.state.onboardingComplete).toBe(true);
    });
  }

  it("the saved profile holds every answer", () => {
    useAppStore.getState().completeOnboarding(result(full, false, ["sizes"]));
    const p = useAppStore.getState().userProfile!;
    expect(p).toMatchObject({
      age: 35,
      sex: "female",
      goal: "lose",
      activityLevel: "light",
      proteinPreference: "more",
      eatenMeals: ["breakfast", "lunch", "dinner"],
      snacksPerDay: 2,
      householdAdults: 2,
      householdChildren: 1,
      householdFoodAvoidChips: ["Peanuts"],
      householdFoodAvoidCustom: "shellfish",
      favoriteFoodChips: ["Chicken"],
      dislikedFoodChips: ["Mushrooms"],
      budget: "tight",
      mealSizes: { lunch: "large" },
      basicMode: false,
      mealTiming: null,
    });
    expect(p.heightCm).toBeCloseTo(167.6, 0);
    expect(p.weightKg).toBeCloseTo(68, 0);
    expect(p.householdMembers).toHaveLength(3);
  });
});
