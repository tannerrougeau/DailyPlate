import { vi } from "vitest";
import type { UserProfile } from "@/types/profile";

export function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

export const baseProfile = {
  age: 35,
  sex: "male",
  heightCm: 178,
  weightKg: 80,
  activityLevel: "moderate",
  goal: "maintain",
  proteinPreference: "recommended",
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 1,
  dislikedFoodChips: ["mushrooms"],
  dislikedFoodCustom: "",
  favoriteFoodChips: [],
  favoriteFoodCustom: "",
  preferredCuisines: [],
} as unknown as UserProfile;

/** The real store with in-memory localStorage and a fresh profile. */
export async function loadStore(profile: Partial<UserProfile> = {}) {
  const storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
  const { useAppStore } = await import("@/store/useAppStore");
  const { withPlanningDefaults } = await import("@/utils/planningPrefs");
  const { computeDailyTargets } = await import("@/utils/tdee");
  const reset = (over: Partial<UserProfile> = profile) => {
    const p = withPlanningDefaults({ ...baseProfile, ...over } as UserProfile);
    useAppStore.setState({
      userProfile: p,
      targets: computeDailyTargets(p),
      onboardingComplete: true,
      checkpoints: [],
      questionQueue: [],
      questionLog: {},
      dailyPlans: {},
      plannedMeals: [],
      mealTracking: {},
      snackLogs: {},
      tdeeFeedbackHistory: [],
    });
  };
  reset();
  return { useAppStore, reset };
}
