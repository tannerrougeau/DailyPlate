import "@/test/pinnedClock";
import { describe, expect, it } from "vitest";
import type { MealSlotId, PlannedMeal, Recipe } from "@/types";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { batchPrepFor } from "@/utils/batchPrep";
import { groceriesFromMeals } from "@/utils/grocery";
import { isMealPrepFriendly } from "@/utils/mealPrep";
import { mealFoodNutrition } from "@/utils/mealPortions";
import {
  extraPortionsText,
  FRIDGE_DAYS,
  isLeftoverMeal,
  leftoverOffer,
  placeLeftovers,
  restoreSkippedBatch,
  type PlanView,
} from "@/utils/leftovers";

const day = (n: number) => `2026-12-${String(14 + n).padStart(2, "0")}`;
const prepRecipe = recipeLibrary.find((r) => r.mealSlots.includes("dinner") && isMealPrepFriendly(r))!;
const other = recipeLibrary.find((r) => r.mealSlots.includes("dinner") && r.id !== prepRecipe.id)!;
const dinner = (recipe: Recipe, extra: Partial<PlannedMeal> = {}) => createPlannedMeal("dinner", recipe, extra);
const batch = (portionsCooked: number) => ({ batchId: "b1", portionsCooked, portionIndex: 1, source: "manual" as const });

function view(plans: Record<string, PlannedMeal[]>, over: Partial<PlanView> = {}): PlanView {
  return { dailyPlans: plans, mealTracking: {}, lockedDays: [], lockedMeals: [], isBought: () => false, ...over };
}
const weekOf = (cook: PlannedMeal) => {
  const plans: Record<string, PlannedMeal[]> = { [day(0)]: [cook] };
  for (let i = 1; i <= 6; i++) plans[day(i)] = [dinner(other)];
  return plans;
};
const batchDays = (plans: Record<string, PlannedMeal[]>) =>
  Object.keys(plans)
    .filter((d) => plans[d]!.some((m) => m.mealPrep?.batchId === "b1"))
    .sort();

describe("S10: cooking a batch places its leftovers", () => {
  it("(a) fills the missing days after the cook day, numbered in order", () => {
    const r = placeLeftovers(view(weekOf(dinner(prepRecipe, { mealPrep: batch(3) }))), day(0), "dinner");
    expect(r.placed).toEqual([day(1), day(2)]);
    expect(r.extra).toBe(0);
    expect(batchDays(r.dailyPlans)).toEqual([day(0), day(1), day(2)]);
    const leftover = r.dailyPlans[day(2)]!.find((m) => m.slot === "dinner")!;
    expect(leftover.recipe.id).toBe(prepRecipe.id);
    expect(leftover.mealPrep).toMatchObject({ portionIndex: 3, cookDateKey: day(0) });
    expect(isLeftoverMeal(leftover)).toBe(true);
  });

  it("days already holding the batch count; only the missing ones are added", () => {
    const plans = weekOf(dinner(prepRecipe, { mealPrep: batch(3) }));
    plans[day(1)] = [dinner(prepRecipe, { mealPrep: { ...batch(3), portionIndex: 2 } })];
    const r = placeLeftovers(view(plans), day(0), "dinner");
    expect(r.placed).toEqual([day(2)]);
  });

  it("skips logged, locked, kept, bought and other-batch days", () => {
    const plans = weekOf(dinner(prepRecipe, { mealPrep: batch(4) }));
    plans[day(3)] = [{ ...dinner(other), kept: true }];
    plans[day(4)] = [dinner(other, { mealPrep: { ...batch(2), batchId: "other" } })];
    const r = placeLeftovers(
      view(plans, {
        mealTracking: { [day(1)]: { dinner: { status: "all", loggedAt: "x" } } },
        lockedMeals: [`${day(2)}:dinner`],
        isBought: (d) => d === day(5),
      }),
      day(0),
      "dinner",
    );
    expect(r.placed).toEqual([]);
    expect(r.extra).toBe(3);
    expect(extraPortionsText(r.extra)).toBe(`3 portions didn't fit in the next ${FRIDGE_DAYS} days. They freeze for up to 3 months.`);
  });

  it(`never past ${FRIDGE_DAYS} days after cooking`, () => {
    const r = placeLeftovers(view(weekOf(dinner(prepRecipe, { mealPrep: batch(7) }))), day(0), "dinner");
    expect(r.placed).toEqual([day(1), day(2), day(3), day(4)]);
    expect(r.extra).toBe(2);
  });

  it("leftover days add nothing to groceries once the batch is cooked, and have no cooking", () => {
    const r = placeLeftovers(view(weekOf(dinner(prepRecipe, { mealPrep: batch(3) }))), day(0), "dinner");
    const leftover = r.dailyPlans[day(1)]!.find((m) => m.slot === "dinner")!;
    const prep = batchPrepFor({ meal: leftover, dateKey: day(1), todayKey: day(0), dailyPlans: r.dailyPlans, profile: null });
    expect(prep?.isLeftoverDay).toBe(true);
    expect(prep?.leftoverText).toMatch(/No cooking today/);
    // Grocery path: the cook day is logged, so the batch needs nothing more.
    const list = groceriesFromMeals([leftover], 1, () => []);
    expect(list.filter((g) => !/water/i.test(g.name))).toEqual([]);
  });
});

/** The recipe's ingredient list scaled up to make `n` servings (macros stay per serving). */
const pot = (n: number) =>
  ({
    ...prepRecipe,
    id: "big-pot",
    servings: n,
    ingredients: prepRecipe.ingredients.map((i) => ({ ...i, quantity: i.quantity * n })),
  }) as Recipe;

describe("S10 (b): made the whole recipe?", () => {
  const big = pot(6);
  const today = (m: PlannedMeal) => {
    const plans = weekOf(m);
    return { view: view(plans), dateKey: day(0), meal: m, householdMult: 1, declined: [] as string[] };
  };

  it("offered for a batch-friendly recipe that makes several more portions, with the planned wording", () => {
    const m = dinner(big);
    const perDay = mealFoodNutrition(m).calories / big.calories;
    const o = leftoverOffer(today(m))!;
    expect(o.portionsCooked).toBe(Math.min(1 + FRIDGE_DAYS, Math.floor(6 / perDay + 1e-6)));
    expect(o.text).toBe(`Made the whole recipe (6 servings)? Put the ${o.leftovers} leftovers on the next days.`);
  });

  it("not offered: single-serving recipe, a batch already, after No, or no open day ahead", () => {
    expect(leftoverOffer(today(dinner({ ...big, servings: 1, mealPrepBatchServings: undefined } as Recipe)))).toBeNull();
    expect(leftoverOffer(today(dinner(big, { mealPrep: batch(3) })))).toBeNull();
    expect(leftoverOffer({ ...today(dinner(big)), declined: [`${day(0)}:dinner`] })).toBeNull();
    const t = today(dinner(big));
    expect(leftoverOffer({ ...t, view: { ...t.view, isBought: () => true } })).toBeNull();
  });

  it("a bigger household gets fewer leftover days from the same pot", () => {
    const perDay = mealFoodNutrition(dinner(big)).calories / big.calories;
    const one = leftoverOffer(today(dinner(big)))!;
    expect(one.portionsCooked).toBe(Math.min(1 + FRIDGE_DAYS, Math.floor(6 / perDay + 1e-6)));
    const two = leftoverOffer({ ...today(dinner(big)), householdMult: 2 });
    const expectedTwo = Math.min(1 + FRIDGE_DAYS, Math.floor(6 / (2 * perDay) + 1e-6));
    if (expectedTwo - 1 < 2) expect(two).toBeNull();
    else expect(two!.portionsCooked).toBe(expectedTwo);
    expect(expectedTwo).toBeLessThanOrEqual(one.portionsCooked);
  });
});

describe("S10 through the store", () => {
  it("Yes turns the meal into a batch cooked today and places it; Undo puts the plan back", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const plans = weekOf(dinner(pot(6)));
    useAppStore.setState({ todayDateKey: day(0), dailyPlans: plans, plannedMeals: plans[day(0)]! });
    const s = useAppStore.getState;
    const r = s().acceptLeftoverOffer(day(0), "dinner" as MealSlotId, 3)!;
    expect(r.placed).toEqual([day(1), day(2)]);
    expect(s().dailyPlans[day(0)]![0]!.mealPrep).toMatchObject({ portionIndex: 1, portionsCooked: 3, cookDateKey: day(0) });
    expect(s().dailyPlans[day(2)]![0]!.recipe.id).toBe("big-pot");
    s().restoreDailyPlans(r.before);
    expect(s().dailyPlans[day(1)]![0]!.recipe.id).toBe(other.id);
    s().declineLeftoverOffer(day(0), "dinner");
    expect(s().leftoverOfferDeclined).toEqual([`${day(0)}:dinner`]);
  });
});

describe("S10: leftovers take the same slot and replace that day's planned recipe", () => {
  it("the planned recipe on the next days is replaced (not only empty slots), and remembered", () => {
    const r = placeLeftovers(view(weekOf(dinner(prepRecipe, { mealPrep: batch(3) }))), day(0), "dinner");
    for (const d of [day(1), day(2)]) {
      const m = r.dailyPlans[d]!.find((x) => x.slot === "dinner")!;
      expect(m.recipe.id).toBe(prepRecipe.id);
      expect(m.mealPrep?.replacedMeal?.recipe.id).toBe(other.id);
    }
    expect(r.dailyPlans[day(3)]![0]!.recipe.id).toBe(other.id);
  });
});

describe("S10 / G3: batches in the plan are placed when the plan is made", () => {
  async function planned() {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const plans = weekOf(dinner(other));
    useAppStore.setState({ todayDateKey: day(0), dailyPlans: plans, plannedMeals: plans[day(0)]! });
    const original = useAppStore.getState().dailyPlans;
    useAppStore.getState().assignMealPrepBatch({ recipe: prepRecipe, slot: "dinner", portionsCooked: 3, dateKeys: [day(0), day(1), day(2)] });
    return { store: useAppStore, original };
  }
  const anyBatchDays = (plans: Record<string, PlannedMeal[]>) => Object.keys(plans).filter((d) => plans[d]!.some((m) => m.mealPrep)).sort();

  it("the leftover days hold the batch before the cook day, so the list leaves out the meals they replace", async () => {
    const { store } = await planned();
    const plans = store.getState().dailyPlans;
    expect(anyBatchDays(plans)).toEqual([day(0), day(1), day(2)]);
    expect(plans[day(1)]![0]!.mealPrep?.replacedMeal?.recipe.id).toBe(other.id);
    expect(plans[day(0)]![0]!.mealPrep?.replacedMeal).toBeUndefined();
    // Grocery list made before cooking: the batch once, nothing for the replaced dinners.
    const counted = new Set<string>();
    const week = [day(0), day(1), day(2)].flatMap((d) => plans[d]!);
    const list = groceriesFromMeals(week, 1, undefined, counted);
    expect(list).toEqual(groceriesFromMeals([plans[day(0)]![0]!], 1));
  });

  it("cook day skipped: the regular meals go back on those days and back on the grocery list; Undo puts the batch back", async () => {
    const { store, original } = await planned();
    const s = store.getState;
    s().setMealTracking(day(0), "dinner", { status: "skipped", loggedAt: new Date().toISOString(), date: day(0), slot: "dinner" });
    const r = s().restoreSkippedBatch(day(0), "dinner")!;
    expect(r.restored).toEqual([day(1), day(2)]);
    for (const d of [day(1), day(2)]) {
      const m = s().dailyPlans[d]![0]!;
      expect(m.recipe.id).toBe(other.id);
      expect(m.mealPrep).toBeUndefined();
    }
    const back = groceriesFromMeals([s().dailyPlans[day(1)]![0]!, s().dailyPlans[day(2)]![0]!], 1);
    expect(back).toEqual(groceriesFromMeals([original[day(1)]![0]!, original[day(2)]![0]!], 1));
    expect(back.length).toBeGreaterThan(0);
    s().restoreDailyPlans(r.before);
    expect(anyBatchDays(s().dailyPlans)).toEqual([day(0), day(1), day(2)]);
  });

  it("logged days stay; without a remembered meal, the same recipe comes back as a regular meal", () => {
    const plans = weekOf(dinner(prepRecipe, { mealPrep: batch(3) }));
    plans[day(1)] = [dinner(prepRecipe, { mealPrep: { ...batch(3), portionIndex: 2 } })];
    plans[day(2)] = [dinner(prepRecipe, { mealPrep: { ...batch(3), portionIndex: 3, replacedMeal: dinner(other) } })];
    const logged = { [day(2)]: { dinner: { status: "all" as const, loggedAt: "", date: day(2), slot: "dinner" as const } } };
    const r = restoreSkippedBatch(plans, logged, day(0), "dinner");
    expect(r.restored).toEqual([day(1)]);
    expect(r.dailyPlans[day(1)]![0]!).toMatchObject({ recipe: { id: prepRecipe.id } });
    expect(r.dailyPlans[day(1)]![0]!.mealPrep).toBeUndefined();
    expect(r.dailyPlans[day(2)]![0]!.mealPrep?.batchId).toBe("b1");
    // A leftover day itself, or a meal that isn't a batch, changes nothing.
    expect(restoreSkippedBatch(plans, {}, day(1), "dinner").restored).toEqual([]);
    expect(restoreSkippedBatch(weekOf(dinner(other)), {}, day(0), "dinner").restored).toEqual([]);
  });
});

describe("S10: weekly meal prep in a new plan remembers the meals its leftover days replace", () => {
  it("each later prep day keeps the generated meal it took the place of", async () => {
    const { applyWeeklyMealPrepToPlans } = await import("@/utils/weeklyMealPrep");
    const plans = weekOf(dinner(other));
    const profile = { weeklyMealPrepEnabled: true, weeklyMealPrepSlot: "dinner", weeklyMealPrepRepeatCount: 3, mealsPerDay: 3 } as unknown as import("@/types/profile").UserProfile;
    const keys = Object.keys(plans).sort();
    const next = applyWeeklyMealPrepToPlans(keys, plans, profile, { dislikedIds: [], dislikedChips: [], dislikedCustom: "", favoriteIds: [], favoriteChips: [], favoriteCustom: "", slots: ["breakfast", "lunch", "dinner"], mealTiming: null, prioritizeMinProtein: false, minimumProteinGrams: null }, [], 2000);
    const prepDays = keys.filter((d) => next[d]!.some((m) => m.mealPrep?.source === "weekly_prep"));
    expect(prepDays.length).toBe(3);
    const [cookDay, ...later] = prepDays;
    expect(next[cookDay!]!.find((m) => m.mealPrep)!.mealPrep!.replacedMeal).toBeUndefined();
    for (const d of later) expect(next[d]!.find((m) => m.mealPrep)!.mealPrep!.replacedMeal?.recipe.id).toBe(other.id);
  });
});

describe("S10: a weekly-prep repeat count past 5 days is capped at 5", () => {
  const options = {
    dislikedIds: [], dislikedChips: [], dislikedCustom: "", favoriteIds: [], favoriteChips: [], favoriteCustom: "",
    slots: ["breakfast", "lunch", "dinner"] as MealSlotId[], mealTiming: null, prioritizeMinProtein: false, minimumProteinGrams: null,
  };
  const profile = (count: number) =>
    ({ weeklyMealPrepEnabled: true, weeklyMealPrepSlot: "dinner", weeklyMealPrepRepeatCount: count, mealsPerDay: 3 }) as unknown as import("@/types/profile").UserProfile;

  it("covers 5 days, cooks and buys 5 portions, and the days after keep their regular meals; the plan says why", async () => {
    const { applyWeeklyMealPrepToPlans, weeklyPrepCapNote } = await import("@/utils/weeklyMealPrep");
    const { batchServings } = await import("@/utils/mealPortions");
    const { batchLines } = await import("@/utils/batchPrep");
    const plans = weekOf(dinner(other));
    const keys = Object.keys(plans).sort();
    // A fixed batch recipe (the pick is random): one whose main ingredient is weighed, not counted,
    // so 5 portions come to more than 4× one portion. Counted items (tortillas, patties) round up
    // per portion and can land on exactly 4×, which is right for shopping but not this check.
    const next = applyWeeklyMealPrepToPlans(keys, plans, profile(7), options, [], 2000, [prepRecipe]);
    const prep = keys.filter((d) => next[d]!.some((m) => m.mealPrep));
    expect(prep).toEqual([day(0), day(1), day(2), day(3), day(4)]);
    expect(next[day(0)]![0]!.recipe.id).toBe(prepRecipe.id);
    for (const d of [day(5), day(6)]) expect(next[d]![0]!).toMatchObject({ recipe: { id: other.id } });
    const cook = next[day(0)]![0]!;
    expect(cook.mealPrep!.portionsCooked).toBe(5);
    // Grocery list: the batch is bought once, for 5 portions.
    expect(batchServings(cook, 1)).toBe(5);
    const list = groceriesFromMeals(keys.flatMap((d) => next[d]!), 1, undefined, new Set());
    // Days 2–5 add nothing more; days 6 and 7 add their regular dinners.
    expect(list).toEqual(groceriesFromMeals([cook, next[day(5)]![0]!, next[day(6)]![0]!], 1));
    // Cooking amounts: the prep section sums the 5 planned days.
    const lines = batchLines(prep.map((d) => ({ meal: next[d]![0]!, householdMult: 1 })));
    const one = batchLines([{ meal: cook, householdMult: 1 }]);
    const main = one.find((l) => l.ingredient.quantity > 0)!;
    const five = lines.find((l) => l.ingredient.name === main.ingredient.name)!;
    expect(five.ingredient.quantity / main.ingredient.quantity).toBeGreaterThan(4);
    expect(five.ingredient.quantity / main.ingredient.quantity).toBeLessThan(6);
    expect(weeklyPrepCapNote(profile(7))).toBe("Leftovers keep about 4 days, so this batch covers 5 days.");
    expect(weeklyPrepCapNote(profile(4))).toBeNull();
    expect(weeklyPrepCapNote({ ...profile(7), weeklyMealPrepEnabled: false })).toBeNull();
  });
});

describe("S10: manual meal prep past the 4-day window", () => {
  it("suggests consecutive open days within 4 days after cooking", async () => {
    const { suggestMealPrepDateKeys } = await import("@/utils/mealPrep");
    const start = new Date(`${day(0)}T12:00:00`);
    expect(suggestMealPrepDateKeys(start, 7, [])).toEqual([day(0), day(1), day(2), day(3), day(4)]);
    expect(suggestMealPrepDateKeys(start, 3, [day(1)])).toEqual([day(0), day(2), day(3)]);
  });

  it("later days the user picks are allowed and show the freeze note; Move stays in the window", async () => {
    const { loadStore } = await import("@/store/__tests__/storeHelpers");
    const { useAppStore } = await loadStore({ assumeMeals: false });
    const { FREEZE_NOTE, isFreezerPortion, leftoverMoveTargets } = await import("@/utils/leftovers");
    const plans = weekOf(dinner(other));
    useAppStore.setState({ todayDateKey: day(0), dailyPlans: plans, plannedMeals: plans[day(0)]! });
    useAppStore.getState().assignMealPrepBatch({ recipe: prepRecipe, slot: "dinner", portionsCooked: 4, dateKeys: [day(0), day(1), day(2), day(6)] });
    const s = useAppStore.getState();
    const at = (n: number) => s.dailyPlans[day(n)]!.find((m) => m.slot === "dinner")!;
    expect(at(6).mealPrep).toMatchObject({ portionIndex: 4, cookDateKey: day(0) });
    expect([0, 1, 2].map((n) => isFreezerPortion(at(n), day(n), s.dailyPlans))).toEqual([false, false, false]);
    expect(isFreezerPortion(at(6), day(6), s.dailyPlans)).toBe(true);
    expect(FREEZE_NOTE).toBe("Freeze this portion; thaw it in the fridge the night before.");
    // Without a recorded cook day, the plan supplies it.
    const { cookDateKey: _c, ...noCook } = at(6).mealPrep!;
    expect(isFreezerPortion({ mealPrep: noCook }, day(6), s.dailyPlans)).toBe(true);
    // Move only offers days within 4 days after cooking.
    const v = view(s.dailyPlans);
    expect(leftoverMoveTargets(v, day(6), "dinner")).toEqual([day(3), day(4)]);
    expect(leftoverMoveTargets(v, day(1), "dinner")).toEqual([day(3), day(4)]);
  });
});
