import { useState } from "react";
import { DayDetailsSheet } from "@/components/DayDetailsSheet";
import { DayPlan } from "@/components/DayPlan";
import { MealPrepSheet } from "@/components/MealPrepSheet";
import { PastDay } from "@/components/PastDay";
import { findRecipe } from "@/recipes/recipePool";
import { useAppStore } from "@/store/useAppStore";
import type { Recipe } from "@/types";
import { isBoughtMeal } from "@/utils/boughtMeals";
import { dayDetails } from "@/utils/dayNutrients";
import { sumPlannedMacros } from "@/utils/generateDayPlan";
import { shownDay } from "@/utils/loggedDish";
import { mealsForDateKey, sumTrackedMacros } from "@/utils/mealTracking";

const NO_LOGS: never[] = [];

/** D15: a day other than today on the Today screen. Past days are only looked at; days ahead are the plan. */
export function OtherDay({ dateKey }: { dateKey: string }) {
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  const dailyPlans = useAppStore((s) => s.dailyPlans);
  const plannedMeals = useAppStore((s) => s.plannedMeals);
  const tracking = useAppStore((s) => s.mealTracking[dateKey]);
  const logs = useAppStore((s) => s.snackLogs[dateKey]) ?? NO_LOGS;
  const targets = useAppStore((s) => s.targets);
  const userProfile = useAppStore((s) => s.userProfile);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const slotSourceOverrides = useAppStore((s) => s.slotSourceOverrides);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [mealPrep, setMealPrep] = useState<{ recipe: Recipe; variationId?: string } | null>(null);
  const isPast = dateKey < todayDateKey;
  const meals = mealsForDateKey(dateKey, dailyPlans, plannedMeals, todayDateKey);
  const total = isPast ? sumTrackedMacros(meals, tracking, logs).eaten : sumPlannedMacros(meals);
  return (
    <>
      <section aria-label="The day's totals" className="section-gap rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-center shadow-sm">
        <p className="text-sm font-semibold tabular-nums text-slate-900">
          {Math.round(total.calories).toLocaleString()} / {Math.round(targets.calories).toLocaleString()} kcal {isPast ? "eaten" : "planned"}
        </p>
        <p className="mt-0.5 text-xs tabular-nums text-slate-600">
          Protein {Math.round(total.protein)} / {Math.round(targets.protein)} g
        </p>
      </section>
      {userProfile && (
        <button
          type="button"
          onClick={() => setDetailsOpen(true)}
          className="mt-2 flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-[#2563EB] shadow-sm"
        >
          Day details
        </button>
      )}
      <section aria-label={isPast ? "What was logged" : "The day's plan"} className="section-gap">
        <h2 className="mb-3 mt-5 px-1 text-lg font-bold text-slate-900">Meals</h2>
        {isPast ? <PastDay meals={meals} tracking={tracking} logs={logs} /> : <DayPlan dateKey={dateKey} meals={meals} onMealPrep={(recipe, variationId) => setMealPrep({ recipe, variationId })} />}
      </section>
      {detailsOpen && userProfile && (
        <DayDetailsSheet
          {...dayDetails({
            // A meal nobody logged on a past day isn't still planned.
            ...shownDay(isPast ? meals.filter((m) => tracking?.[m.slot]) : meals, tracking, logs),
            targets,
            age: userProfile.age,
            sex: userProfile.sex,
            isBought: (slot) => isBoughtMeal(userProfile, slotSourceOverrides, dateKey, slot),
            findRecipe: (id) => findRecipe(id, userRecipes),
          })}
          sex={userProfile.sex}
          onClose={() => setDetailsOpen(false)}
        />
      )}
      {mealPrep && <MealPrepSheet recipe={mealPrep.recipe} variationId={mealPrep.variationId} defaultStartDateKey={dateKey} onClose={() => setMealPrep(null)} />}
    </>
  );
}
