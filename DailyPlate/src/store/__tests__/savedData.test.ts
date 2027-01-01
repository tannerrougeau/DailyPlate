import "@/test/pinnedClock";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MealTrackingEntry, PlannedMeal } from "@/types";
import { recipeFromEaten } from "@/utils/mealActions";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { toDateKey } from "@/utils/date";

/** In-memory localStorage so zustand's persist middleware can load saved data in Node. */
function memoryStorage(): Storage {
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

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toDateKey(d);
};
const today = day(0);
const yesterday = day(-1);
const tomorrow = day(1);

const byName = (name: string) => JSON.parse(JSON.stringify(recipeLibrary.find((r) => r.name === name)!));

/** A planned meal as saved before item 23: one uniform scale, no portion, no sides. */
const legacyMeal = (slot: PlannedMeal["slot"], name: string, scale = 1.1) => ({
  slot,
  recipe: byName(name),
  scale,
  beverageId: "water",
});

const legacyProfile = {
  // D11 (assumed meals) depends on the clock; these tests are about other rules.
  assumeMeals: false,
  age: 38,
  sex: "male",
  heightCm: 178,
  weightKg: 86,
  activityLevel: "moderate",
  goal: "maintain",
  proteinPreference: "moderate",
  macroSplitPreference: "balanced",
  mealTiming: "balanced",
  householdAdults: 1,
  householdChildren: 0,
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 1,
  dislikedFoodChips: [],
  favoriteFoodChips: [],
  minimumProteinGrams: 155,
};

/** A log from Add meal's quick estimate, as it was saved before Item 82. */
const oldEstimate = {
  status: "custom", note: "Pad thai with chicken", loggedAt: "2026-12-20T23:00:00.000Z", date: yesterday, slot: "dinner", source: "estimate", portionMultiplier: 1,
  calories: 427, protein: 16, carbs: 29, fat: 29, fiber: 2, micros: { sodium: 768.27, saturatedFat: 4.46435 }, microGaps: { addedSugar: 308 },
  foods: [
    { name: "Pad thai with chicken", amount: 1, unit: "cup", source: "usda", sourceId: "2708806", grams: 200, calories: 308, protein: 16.3, carbs: 28.8, fat: 15, fiber: 2.4, micros: { sodium: 768, saturatedFat: 2.6 } },
    { name: "Cooking oil", amount: 1, unit: "tbsp", source: "usda", sourceId: "171413", grams: 13.5, calories: 119.3, protein: 0, carbs: 0, fat: 13.5, fiber: 0, micros: { sodium: 0.27, saturatedFat: 1.86 } },
  ],
};

const legacyState = {
  state: {
    onboardingComplete: true,
    userProfile: legacyProfile,
    targets: { calories: 2600, protein: 155, carbs: 290, fat: 92, fiber: 36 },
    todayDateKey: today,
    plannedMeals: [],
    dailyPlans: {
      [yesterday]: [legacyMeal("breakfast", "Omelette", 1.2), legacyMeal("dinner", "Teriyaki Turkey Rice Bowls", 1.2)],
      [today]: [
        legacyMeal("breakfast", "Omelette"),
        legacyMeal("lunch", "Chicken Burrito Bowl"),
        legacyMeal("dinner", "Teriyaki Turkey Rice Bowls"),
        legacyMeal("snack", "Apple with peanut butter"),
      ],
      [tomorrow]: [
        { ...legacyMeal("lunch", "Teriyaki Turkey Rice Bowls"), mealPrep: { batchId: "b1", portionsCooked: 2, portionIndex: 1 } },
        { ...legacyMeal("dinner", "Turkey & Black Bean Chili"), mealPrep: { batchId: "b2", portionsCooked: 2, portionIndex: 1 } },
      ],
      [day(2)]: [
        { ...legacyMeal("lunch", "Teriyaki Turkey Rice Bowls"), mealPrep: { batchId: "b1", portionsCooked: 2, portionIndex: 2 } },
      ],
    },
    // "Buy today" from before Item 81.
    slotSourceOverrides: { [today]: { dinner: "buy" } },
    lockedDays: [],
    lockedMeals: [],
    mealTracking: {
      [yesterday]: { dinner: oldEstimate },
      [today]: {
        breakfast: { status: "all", loggedAt: new Date().toISOString(), calories: 600, protein: 40, carbs: 20, fat: 38 },
      },
    },
    favoriteIds: [],
    dislikedIds: [],
    userRecipes: [{ id: "user-1", number: 10001, name: "My stew", cuisine: "Personal", tags: ["personal"], mealSlots: ["dinner"], calories: 500, protein: 40, carbs: 40, fat: 20, prepMinutes: 15, cookMinutes: 20, ingredients: [], instructions: [], isUserRecipe: true }],
    savedSnacks: [{ id: "s1", name: "My bar", calories: 210, protein: 20 }],
    tdeeFeedbackHistory: [],
  },
  version: 0,
};

type Store = typeof import("@/store/useAppStore").useAppStore;
let useAppStore: Store;

beforeAll(async () => {
  const storage = memoryStorage();
  storage.setItem("dailyplate-storage", JSON.stringify(legacyState));
  // zustand's persist middleware reads window.localStorage.
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
  ({ useAppStore } = await import("@/store/useAppStore"));
  await useAppStore.persist.rehydrate();
});

const mealsOn = (key: string) => useAppStore.getState().dailyPlans[key] ?? [];
const slotOn = (key: string, slot: string) => mealsOn(key).find((m) => m.slot === slot)!;

describe("loading saved data from before item 23", () => {
  it("loads without errors and re-sizes today's and future meals", () => {
    expect(useAppStore.getState().onboardingComplete).toBe(true);
    for (const slot of ["lunch", "dinner", "snack"]) {
      expect(slotOn(today, slot).portion).toBeDefined();
      expect(slotOn(today, slot).scale).toBe(1);
    }
    expect(slotOn(tomorrow, "lunch").portion).toBeDefined();
  });

  it("re-split the stored targets with the corrected carb/fat split", () => {
    const t = useAppStore.getState().targets;
    expect((t.fat * 9) / t.calories).toBeLessThan(0.4);
  });

  it("a meal marked as bought for one day still loads and shows as bought (Item 81)", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TodayMealRow } = await import("@/components/TodayMealRow");
    const { isBoughtMeal } = await import("@/utils/boughtMeals");
    const s = useAppStore.getState();
    expect(s.slotSourceOverrides).toEqual({ [today]: { dinner: "buy" } });
    expect(isBoughtMeal(s.userProfile, s.slotSourceOverrides, today, "dinner")).toBe(true);
    // Static rendering reads the store's initial state.
    Object.assign(useAppStore.getInitialState(), { slotSourceOverrides: s.slotSourceOverrides, userProfile: s.userProfile });
    const html = (slot: string) =>
      renderToStaticMarkup(createElement(TodayMealRow, { meal: slotOn(today, slot), dateKey: today, expanded: false, upNext: false, onToggleExpand: () => {}, onLog: () => {} }));
    expect(html("dinner")).toContain("Buying dinner? Aim for about");
    expect(html("dinner")).toContain("Log what you got");
    expect(html("lunch")).not.toContain("Buying");
  });

  it("an old quick-estimate log still loads, as it was saved (Item 82)", async () => {
    const { sumTrackedMacros, trackingLabel } = await import("@/utils/mealTracking");
    const day = useAppStore.getState().mealTracking[yesterday]!;
    expect(day.dinner).toEqual(oldEstimate);
    expect(trackingLabel(day.dinner!)).toBe("Pad thai with chicken");
    expect(sumTrackedMacros(mealsOn(yesterday), day).eaten).toMatchObject({ calories: 427, protein: 16 });
  });

  it("does not touch past days", () => {
    const past = mealsOn(yesterday);
    expect(past.every((m) => m.portion === undefined && m.scale === 1.2)).toBe(true);
  });

  it("does not touch a meal already logged as eaten", () => {
    const breakfast = slotOn(today, "breakfast");
    expect(breakfast.portion).toBeUndefined();
    expect(breakfast.scale).toBe(1.1); // the saved scale, unchanged
  });

  it("re-sized meals land near their share of the day", () => {
    const lunch = slotOn(today, "lunch");
    expect(lunch.portion!.target.calories).toBeGreaterThan(400);
  });
});

describe("automatic re-sizing never changes kept meals", () => {
  it("a kept meal keeps its amounts when targets change", () => {
    const { keepMeal } = useAppStore.getState();
    keepMeal(today, "dinner");
    const before = JSON.stringify(slotOn(today, "dinner").portion);
    const lunchBefore = JSON.stringify(slotOn(today, "lunch").portion);
    const t = useAppStore.getState().targets;
    useAppStore.setState({ targets: { ...t, calories: t.calories - 400 } });
    expect(JSON.stringify(slotOn(today, "dinner").portion)).toBe(before);
    expect(JSON.stringify(slotOn(today, "lunch").portion)).not.toBe(lunchBefore);
  });
});

describe("Weigh your batch", () => {
  it("applies the weight to every day of the same batch", () => {
    useAppStore.getState().setWeighedBatch(tomorrow, "lunch", 1200);
    expect(slotOn(tomorrow, "lunch").weighedBatchGrams).toBe(1200);
    expect(slotOn(day(2), "lunch").weighedBatchGrams).toBe(1200);
    expect(slotOn(tomorrow, "dinner").weighedBatchGrams).toBeUndefined();
  });
});

describe("sides", () => {
  it("can be added and removed", () => {
    const { addMealSides, removeMealSide } = useAppStore.getState();
    addMealSides(today, "lunch", [{ name: "Banana", quantity: 1, unit: "medium", category: "Produce" }]);
    expect(slotOn(today, "lunch").sides).toHaveLength(1);
    removeMealSide(today, "lunch", 0);
    expect(slotOn(today, "lunch").sides).toBeUndefined();
  });
});

describe("Item 77: saves from before tracking-only meals", () => {
  it("saved snacks and recipes load unchanged, and nothing shows under My meals", async () => {
    const { savedMeals } = await import("@/utils/savedMeals");
    const s = useAppStore.getState();
    expect(s.savedSnacks).toEqual(legacyState.state.savedSnacks);
    expect(s.userRecipes).toEqual(legacyState.state.userRecipes);
    expect(savedMeals(s.savedSnacks)).toEqual([]);
  });

  it("a tracking-only meal is still there after a reload", async () => {
    const { usdaRows } = await import("@/utils/__tests__/savedMealFixture");
    const saved = useAppStore.getState().saveTrackingMeal({ name: "Bagel", slot: "breakfast", lines: usdaRows });
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().savedSnacks).toEqual([legacyState.state.savedSnacks[0], JSON.parse(JSON.stringify(saved))]);
  });
});

describe("Item 78: meals described in Swap", () => {
  const entry = { status: "custom", note: "Sushi", loggedAt: "2026-12-30T12:00:00.000Z", date: yesterday, slot: "lunch", source: "manual", portionMultiplier: 1, calories: 500, protein: 20, carbs: 60, fat: 15, fiber: 3 } as MealTrackingEntry;
  const described = { slot: "lunch", recipe: recipeFromEaten(entry, "lunch"), scale: 1, beverageId: "water" };

  /** Loads a save with this lunch on yesterday, as the phone would at startup. */
  const reload = async (lunch: unknown) => {
    const saved = JSON.parse(localStorage.getItem("dailyplate-storage")!);
    saved.state.dailyPlans[yesterday] = [lunch];
    saved.state.mealTracking = { ...saved.state.mealTracking, [yesterday]: { lunch: entry } };
    localStorage.setItem("dailyplate-storage", JSON.stringify(saved));
    await useAppStore.persist.rehydrate();
    return JSON.parse(JSON.stringify(mealsOn(yesterday)));
  };

  it("a save from before the plan kept the original loads unchanged", async () => {
    const old = JSON.parse(JSON.stringify(described));
    expect(await reload(old)).toEqual([old]);
    expect(JSON.parse(JSON.stringify(useAppStore.getState().mealTracking[yesterday]))).toEqual({ lunch: JSON.parse(JSON.stringify(entry)) });
  });

  it("one with the original keeps it", async () => {
    const withPlan = JSON.parse(JSON.stringify({ ...described, original: { ...legacyMeal("lunch", "Chicken Burrito Bowl"), daySize: 0.5 } }));
    expect(await reload(withPlan)).toMatchObject([withPlan]);
  });
});
