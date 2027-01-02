import { Lock } from "lucide-react";
import { confirmAction } from "@/components/ConfirmHost";
import { MealCard } from "@/components/MealCard";
import { useAppStore } from "@/store/useAppStore";
import type { PlannedMeal, Recipe } from "@/types";
import { clearDayConfirm, replaceDayConfirm } from "@/utils/confirmWords";
import { fromDateKey } from "@/utils/date";

export function formatDayHeading(key: string): string {
  return fromDateKey(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

const dayButton = "min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 disabled:opacity-40";

/** One day's plan and what can be changed in it: on the Plan screen, and on Today for the days ahead (D15). */
export function DayPlan({ dateKey, meals, onMealPrep }: { dateKey: string; meals: PlannedMeal[]; onMealPrep: (recipe: Recipe, variationId?: string) => void }) {
  const locked = useAppStore((s) => s.lockedDays.includes(dateKey));
  const toggleDayLock = useAppStore((s) => s.toggleDayLock);
  const generateDay = useAppStore((s) => s.generateDay);
  const clearDayMeals = useAppStore((s) => s.clearDayMeals);
  async function regenerate() {
    if (meals.length > 0 && !(await confirmAction(replaceDayConfirm(formatDayHeading(dateKey))))) return;
    generateDay(dateKey);
  }
  async function clearDay() {
    if (!(await confirmAction(clearDayConfirm(formatDayHeading(dateKey))))) return;
    clearDayMeals(dateKey);
  }
  return (
    <>
      {locked && (
        <p className="mb-3 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
          <Lock className="h-3 w-3" /> Day locked
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => toggleDayLock(dateKey)} className={dayButton}>
          {locked ? "Unlock Day" : "Lock Day"}
        </button>
        {meals.length > 0 && (
          <button type="button" disabled={locked} onClick={regenerate} className={dayButton}>
            Regenerate
          </button>
        )}
        {meals.length > 0 && (
          <button type="button" disabled={locked} onClick={clearDay} className={dayButton}>
            Remove meals
          </button>
        )}
      </div>
      {meals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5">
          <p className="text-sm text-slate-500">No meals yet</p>
          <button
            type="button"
            disabled={locked}
            onClick={regenerate}
            className="mt-3 min-h-[44px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
          >
            Generate this day
          </button>
        </div>
      ) : (
        <ul className="space-y-3">
          {meals.map((meal) => (
            <li key={meal.slot}>
              <MealCard meal={meal} dateKey={dateKey} dayMeals={meals} inlineDetailsDropdown onMealPrep={onMealPrep} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
