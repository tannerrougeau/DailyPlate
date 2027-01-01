import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { isEatenInstead, mealCardActions, recipeFromEaten } from "@/utils/mealActions";
import { foodLogForServings } from "@/utils/mealTracking";
import { groceriesFromMeals } from "@/utils/grocery";
import { mealFoodNutrition } from "@/utils/mealPortions";
import { loadStore } from "@/store/__tests__/storeHelpers";

const eggsAndToast = (dateKey: string, slot: MealSlotId = "breakfast"): MealTrackingEntry => ({
  status: "custom",
  note: "Eggs and toast",
  loggedAt: "2026-12-18T08:30:00.000Z",
  date: dateKey,
  slot,
  source: "estimate",
  portionMultiplier: 1,
  calories: 420,
  protein: 22,
  carbs: 30,
  fat: 22,
  fiber: 2,
});

describe("Meal card actions", () => {
  const base = { isToday: true, isPast: false, logged: false, locked: false };

  it("today, not logged: Ate it, Skip, Swap and thumbs-down", () => {
    expect(mealCardActions(base)).toEqual({ ateIt: true, skip: true, swap: true, pickRecipe: true, dislike: true });
  });

  it("a future day can be swapped or disliked, not logged", () => {
    expect(mealCardActions({ ...base, isToday: false })).toEqual({ ateIt: false, skip: false, swap: true, pickRecipe: true, dislike: true });
  });

  it("a past day never changes (D8); dislike is about the recipe, so it stays", () => {
    expect(mealCardActions({ ...base, isToday: false, isPast: true })).toEqual({ ateIt: false, skip: false, swap: false, pickRecipe: false, dislike: true });
  });

  it("once logged, only the thumbs-down is left", () => {
    expect(mealCardActions({ ...base, logged: true })).toEqual({ ateIt: false, skip: false, swap: false, pickRecipe: false, dislike: true });
  });

  it("a locked meal can be logged or described, but keeps its recipe", () => {
    expect(mealCardActions({ ...base, locked: true })).toMatchObject({ ateIt: true, skip: true, swap: true, pickRecipe: false });
  });

  it("a meal eaten instead isn't a recipe to swap or dislike", () => {
    expect(mealCardActions({ ...base, eatenInstead: true })).toMatchObject({ pickRecipe: false, dislike: false });
  });

  it("the eaten-instead recipe carries the logged amounts and adds nothing to groceries", () => {
    const r = recipeFromEaten(eggsAndToast("2026-12-18"), "breakfast");
    expect(r).toMatchObject({ name: "Eggs and toast", calories: 420, protein: 22, servings: 1, ingredients: [] });
    expect(isEatenInstead(r)).toBe(true);
  });
});

describe("Swap: describing what you're having (store)", () => {
  let store: Awaited<ReturnType<typeof loadStore>>;
  beforeAll(async () => {
    store = await loadStore();
  });
  // No snack: a packaged snack counts at whole units, which would blur the exact totals below.
  // D11 off: these use the real clock, and later in the day lunch and dinner would count as eaten.
  beforeEach(() => store.reset({ snacksPerDay: 0, assumeMeals: false }));

  const day = () => {
    const s = store.useAppStore.getState();
    return s.dailyPlans[s.todayDateKey]!;
  };
  const openKcal = (except: MealSlotId) =>
    day()
      .filter((m) => m.slot !== except)
      .reduce((a, m) => a + (m.portion?.target.calories ?? 0), 0);

  /** Yes to the D7 offer: the rest of the day is re-balanced around what was eaten. */
  const sayYes = async (today: string) => {
    const { previewRebalance } = await import("@/store/useAppStore");
    for (const t of previewRebalance(store.useAppStore.getState(), today, day()).targets) store.useAppStore.getState().setRebalance(today, t, true);
  };

  it("replaces the planned recipe and logs it; the rest of the day re-sizes only with a Yes; Undo puts it back", async () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const planned = day().find((m) => m.slot === "breakfast")!;
    const open = openKcal("breakfast");
    const kcal = useAppStore.getState().targets.calories;

    const previous = useAppStore.getState().ateSomethingElse(today, "breakfast", eggsAndToast(today))!;
    expect(previous).not.toBeNull();
    const now = day().find((m) => m.slot === "breakfast")!;
    expect(now.recipe.name).toBe("Eggs and toast");
    expect(isEatenInstead(now.recipe)).toBe(true);
    expect(useAppStore.getState().mealTracking[today]!.breakfast).toMatchObject({ calories: 420, note: "Eggs and toast" });
    // D7: nothing else changes until a Yes; then lunch and dinner share what's left after 420 kcal (D1).
    expect(openKcal("breakfast")).toBe(open);
    await sayYes(today);
    expect(openKcal("breakfast")).toBe(kcal - 420);

    useAppStore.getState().restoreDay(today, previous.meals, previous.tracking);
    expect(day().find((m) => m.slot === "breakfast")!.recipe.id).toBe(planned.recipe.id);
    expect(useAppStore.getState().mealTracking[today]?.breakfast).toBeUndefined();
  });

  it("Item 78: the original plan is kept, also when it's described twice; groceries don't read it", () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const planned = day().find((m) => m.slot === "breakfast")!;
    const describe2 = (note: string) => {
      useAppStore.getState().ateSomethingElse(today, "breakfast", { ...eggsAndToast(today), note });
      return day().find((m) => m.slot === "breakfast")!;
    };
    const first = describe2("Eggs and toast");
    expect(first.original).toEqual(planned);
    expect(groceriesFromMeals([first], 1)).toEqual([]);
    const second = describe2("Pancakes");
    expect(second.recipe.name).toBe("Pancakes");
    expect(second.original).toEqual(planned);
    expect(second.original!.original).toBeUndefined();
    // Re-sizing the rest of the day leaves it alone.
    const t = useAppStore.getState().targets;
    useAppStore.setState({ targets: { ...t, calories: t.calories - 300 } });
    expect(day().find((m) => m.slot === "breakfast")!.original).toEqual(planned);
  });

  it("is refused for other days (D8)", () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    expect(useAppStore.getState().ateSomethingElse("2000-01-01", "breakfast", eggsAndToast("2000-01-01"))).toBeNull();
  });

  it("D1, D7: with a Yes, a meal logged as something else counts at what was eaten, not the plan", async () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const kcal = useAppStore.getState().targets.calories;
    useAppStore.getState().setMealTracking(today, "breakfast", { ...eggsAndToast(today), calories: 300, source: "manual" });
    await sayYes(today);
    expect(openKcal("breakfast")).toBe(kcal - 300);
  });

  it("D1, D7: with a Yes, the planned meal at 1½ servings counts as 1½", async () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const kcal = useAppStore.getState().targets.calories;
    const breakfast = day().find((m) => m.slot === "breakfast")!;
    const eaten = Math.round(mealFoodNutrition(breakfast).calories) * 1.5;
    useAppStore.getState().setMealTracking(today, "breakfast", foodLogForServings(today, breakfast, 1.5));
    await sayYes(today);
    // The open meals share what's left after 1½ times the meal as it was planned (±1 for rounding).
    expect(Math.abs(openKcal("breakfast") - (kcal - eaten))).toBeLessThanOrEqual(1);
  });

  it("thumbs-down dislikes that recipe only and drops it from favorites (Q3)", () => {
    const { useAppStore } = store;
    const today = useAppStore.getState().todayDateKey;
    expect(useAppStore.getState().generateDay(today).ok).toBe(true);
    const id = day().find((m) => m.slot === "breakfast")!.recipe.id;
    useAppStore.getState().toggleFavorite(id);
    useAppStore.getState().toggleDislike(id);
    expect(useAppStore.getState().dislikedIds).toEqual([id]);
    expect(useAppStore.getState().favoriteIds).not.toContain(id);
  });
});
