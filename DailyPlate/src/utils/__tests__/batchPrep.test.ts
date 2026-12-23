import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { PlannedMeal } from "@/types";
import type { UserProfile } from "@/types/profile";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { batchPrepFor, mealPrepSheetSplit, type BatchPrepInput } from "@/utils/batchPrep";
import { formatPortionLine, multiplierForRole, roundPortionLine } from "@/utils/goalPortions";
import { groceriesFromMeals } from "@/utils/grocery";
import { householdPersonPortions } from "@/utils/household";
import { ingredientRole } from "@/utils/ingredientNutrition";
import { mealIngredients, mealMultipliers, mealPortionLines, servingSummary } from "@/utils/mealPortions";
import { withPlanningDefaults } from "@/utils/planningPrefs";
import { createPlannedMeal } from "@/utils/recipeDisplay";

const TODAY = "2026-11-23";
const TOMORROW = "2026-11-24";

const profile = withPlanningDefaults({
  age: 35,
  sex: "male",
  heightCm: 178,
  weightKg: 80,
  activityLevel: "moderate",
  goal: "maintain",
  mealTiming: null,
  eatenMeals: ["breakfast", "lunch", "dinner"],
  snacksPerDay: 0,
  dislikedFoodChips: [],
  favoriteFoodChips: [],
  householdAdults: 2,
  householdChildren: 0,
} as unknown as UserProfile);

const teriyaki = recipeLibrary.find((r) => r.id === "teriyaki-turkey-rice-bowls-39")!;
const batch = { batchId: "b1", portionsCooked: 2, source: "low_complexity" as const };
const dinnerTonight: PlannedMeal = createPlannedMeal("dinner", teriyaki, {
  scale: 1,
  mealPrep: { ...batch, portionIndex: 1, cookDateKey: TODAY },
});
const lunchTomorrow: PlannedMeal = createPlannedMeal("lunch", teriyaki, {
  scale: 1,
  mealPrep: { ...batch, portionIndex: 2, cookDateKey: TODAY },
});
const dailyPlans = { [TODAY]: [dinnerTonight], [TOMORROW]: [lunchTomorrow] };
const input = (meal: PlannedMeal, dateKey: string): BatchPrepInput => ({
  meal,
  dateKey,
  todayKey: TODAY,
  dailyPlans,
  profile,
});

describe("servings in the prep area", () => {
  const prep = batchPrepFor(input(dinnerTonight, TODAY))!;

  it("Teriyaki Turkey Rice Bowls for 2 adults over 2 days: Making 4 servings", () => {
    expect(prep.title).toBe("Making 4 servings");
    expect(prep.breakdown).toBe("You + 1 adult · 2 days (dinner tonight, lunch tomorrow)");
    expect(prep.isLeftoverDay).toBe(false);
  });

  it("batch amounts are the sum of each person's portions, rounded once", () => {
    const people = householdPersonPortions(profile);
    expect(people).toHaveLength(2);
    for (const line of prep.lines) {
      let raw = 0;
      for (const meal of [dinnerTonight, lunchTomorrow]) {
        const ing = mealIngredients(meal).find((i) => i.name === line.ingredient.name)!;
        for (const p of people) raw += ing.quantity * multiplierForRole(mealMultipliers(meal), ingredientRole(ing)) * p.multiplier;
      }
      const expected = roundPortionLine(line.ingredient, raw, ingredientRole(line.ingredient));
      expect(line.grams, line.ingredient.name).toBe(expected.grams);
      // And close to adding up each person's rounded portion.
      const portions = [dinnerTonight, lunchTomorrow].flatMap((meal) =>
        people.map((p) => mealPortionLines(meal, p.multiplier).find((l) => l.ingredient.name === line.ingredient.name)!.grams ?? 0),
      );
      const sum = portions.reduce((a, b) => a + b, 0);
      if (line.grams != null && sum > 20) expect(Math.abs(line.grams - sum) / sum, line.ingredient.name).toBeLessThan(0.1);
    }
  });

  it("amounts read as grams plus a household measure, labeled raw or dry", () => {
    const text = prep.lines.map(formatPortionLine);
    expect(text.some((t) => /^Lean ground turkey: \d+ g raw \(about [\d¼½¾ ]+ lb\)$/.test(t))).toBe(true);
    expect(text.some((t) => /^Rice: \d+ g dry \(about [\d¼⅓½⅔¾ ]+ cups?\)$/.test(t))).toBe(true);
  });

  it("the split lists every container for each person", () => {
    expect(prep.split).toMatch(/^Pack 4 containers: 2 (at|for) /);
    expect(prep.split).toMatch(/\(you\)|for you:/);
    expect(prep.split).toMatch(/other adult/);
  });

  it("the leftover day says no cooking, with that day's serving", () => {
    const left = batchPrepFor(input(lunchTomorrow, TOMORROW))!;
    expect(left.isLeftoverDay).toBe(true);
    expect(left.leftoverText).toBe("Leftovers from today's batch. No cooking today.");
    expect(left.leftoverServing).toMatch(/^Your portion: .+ · Other adult: /);
    // The original batch is the same one.
    expect(left.title).toBe("Making 4 servings");
  });

  it("the grocery list matches the batch amounts", () => {
    const resolver = (meal: PlannedMeal) =>
      batchPrepFor(input(meal, meal.slot === "dinner" ? TODAY : TOMORROW))?.lines ?? null;
    const items = groceriesFromMeals([dinnerTonight, lunchTomorrow], 2, resolver);
    const turkey = prep.lines.find((l) => /turkey/i.test(l.ingredient.name))!;
    const grocery = items.find((i) => i.name === turkey.ingredient.name)!;
    expect(grocery.quantity).toBeCloseTo(turkey.ingredient.quantity, 1);
  });

  it("one person, one day: Making 1 serving; the card's serving line is unchanged", () => {
    const solo = { ...profile, householdAdults: 1 };
    const single = createPlannedMeal("dinner", teriyaki, { scale: 1 });
    const p = batchPrepFor({ meal: single, dateKey: TODAY, todayKey: TODAY, dailyPlans: { [TODAY]: [single] }, profile: solo })!;
    expect(p.title).toBe("Making 1 serving");
    expect(p.breakdown).toBe("You · dinner tonight");
    expect(servingSummary(single)?.text).toMatch(/^Your serving: /);
  });

  it("a one-day 'cooking for' override changes today's count only", () => {
    const p = batchPrepFor({ ...input(dinnerTonight, TODAY), todayOverride: { dateKey: TODAY, adults: 3, children: 0 } })!;
    expect(p.title).toBe("Making 5 servings");
    expect(p.breakdown).toBe("You + 2 adults · 2 days (dinner tonight, lunch tomorrow)");
  });
});

describe("S6: the Meal prep sheet shows the same per-person split as Recipe details", () => {
  const family = { ...profile, householdAdults: 2, householdChildren: 1 } as UserProfile;
  const keys = [TODAY, TOMORROW];
  const sheet = mealPrepSheetSplit({ recipe: teriyaki, slot: "dinner", dateKeys: keys, todayKey: TODAY, profile: family })!;
  // What Recipe details shows once the same batch is placed on those days.
  const placed = keys.map((_, i) =>
    createPlannedMeal("dinner", teriyaki, { mealPrep: { batchId: "b2", portionsCooked: 2, portionIndex: i + 1, source: "manual", cookDateKey: TODAY } }),
  );
  const details = batchPrepFor({
    meal: placed[0]!,
    dateKey: TODAY,
    todayKey: TODAY,
    dailyPlans: { [TODAY]: [placed[0]!], [TOMORROW]: [placed[1]!] },
    profile: family,
  })!.split;

  it("matches Recipe details and names each person by role", () => {
    expect(sheet).toBe(details);
    expect(sheet).toMatch(/^Pack 6 containers: /);
    expect(sheet).toMatch(/\byou\b/);
    expect(sheet).toMatch(/other adult/);
    expect(sheet).toMatch(/\bchild\b/);
  });

  it("gives the child a smaller portion than you", () => {
    const grams = (who: string) => {
      const m = sheet.match(new RegExp(`about (\\d+) g \\(${who}\\)`)) ?? sheet.match(new RegExp(`for ${who}: [^;]*?(\\d+) g`));
      return Number(m?.[1]);
    };
    expect(grams("child")).toBeGreaterThan(0);
    expect(grams("child")).toBeLessThan(grams("you"));
  });

  it("one day, and no days picked yet", () => {
    expect(mealPrepSheetSplit({ recipe: teriyaki, slot: "dinner", dateKeys: [TOMORROW], todayKey: TODAY, profile: family })).toMatch(
      /^Your portion: .* · Other adult: .* · Child: /,
    );
    expect(mealPrepSheetSplit({ recipe: teriyaki, slot: "dinner", dateKeys: [], todayKey: TODAY, profile: family })).toBeNull();
  });

  it("the sheet uses it in place of the serves-each line", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/MealPrepSheet.tsx"), "utf8");
    expect(src).toContain("mealPrepSheetSplit(");
    expect(src).not.toContain("formatHouseholdServingSplit");
  });
});
