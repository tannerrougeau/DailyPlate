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
