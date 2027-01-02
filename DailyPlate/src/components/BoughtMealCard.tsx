import { EatenMealSheet } from "@/components/EatenMealSheet";
import { isDescribedLog, loggedTitle } from "@/utils/eatenMeal";
import { SaveMealButton } from "@/components/SaveMealButton";
import { MealLines } from "@/components/MealLines";
import { MealParts } from "@/components/MealParts";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { LogSomethingElseSheet } from "@/components/LogSomethingElseSheet";
import type { DailyTargets, MealTrackingEntry, PlannedMeal } from "@/types";
import type { MealSourceSlot } from "@/types/profile";
import { BOUGHT_MEAL_GUIDE, boughtMealTargetText } from "@/utils/boughtMeals";
import { foodLogForServings, hasNoNutrition } from "@/utils/mealTracking";
import { fitLine, proteinTopUp } from "@/utils/foodSearch";

/**
 * A meal the user buys: a target instead of a recipe, a guided pick, and "Log what you got"
 * (Describe it). After logging: the fit line and at most one simple add. "Cook this instead"
 * switches back to the planned recipe for this day only.
 */
export function BoughtMealCard({
  meal,
  slot,
  dateKey,
  target,
  trackingEntry,
  mealLines = [],
  canRemoveLine,
  onRemoveLine,
  onEdit,
  onLog,
  onCookInstead,
}: {
  meal: PlannedMeal;
  slot: MealSourceSlot;
  dateKey: string;
  target: Pick<DailyTargets, "calories" | "protein">;
  trackingEntry?: MealTrackingEntry;
  /** B6: other foods logged with this meal. */
  mealLines?: MealTrackingEntry[];
  canRemoveLine?: (entry: MealTrackingEntry) => boolean;
  onRemoveLine?: (entry: MealTrackingEntry) => void;
  /** L11: change what was logged. */
  onEdit?: (change: () => MealTrackingEntry, also?: MealTrackingEntry[]) => void;
  onLog: (entry: MealTrackingEntry | null, also?: MealTrackingEntry[]) => void;
  onCookInstead: () => void;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const skipped = trackingEntry?.status === "skipped";
  const logged = trackingEntry && trackingEntry.status !== "skipped" && trackingEntry.calories != null;
  const eaten = logged ? { calories: trackingEntry.calories ?? 0, protein: trackingEntry.protein ?? 0 } : null;
  const noNutrition = eaten != null && hasNoNutrition(eaten);
  const sum = (k: "calories" | "protein") => mealLines.reduce((a, e) => a + (e[k] ?? 0), eaten?.[k] ?? 0);
  /** With the foods on their own lines: the same meal (B6). */
  const whole = { calories: sum("calories"), protein: sum("protein") };
  const add = eaten && !noNutrition ? proteinTopUp(Math.round(target.protein - whole.protein)) : null;

  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-sm" aria-label={`Buying ${slot}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{slot}</p>
      {eaten ? (
        <>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Check className="h-4 w-4 text-emerald-600" aria-hidden />
            {trackingEntry?.note || "Logged"} ·{" "}
            {noNutrition ? "No calories found." : `${Math.round(eaten.calories)} kcal · ${Math.round(eaten.protein)} g protein`}
          </p>
          <MealParts foods={trackingEntry?.foods} />
          {onEdit && isDescribedLog(trackingEntry) && (
            <button type="button" onClick={() => setEditOpen(true)} className="min-h-[36px] text-sm font-semibold text-[#2563EB]">
              Open or change it
            </button>
          )}
          {editOpen &&
            trackingEntry &&
            onEdit &&
            createPortal(
              <EatenMealSheet
                entry={trackingEntry}
                title={loggedTitle(trackingEntry)}
                also={mealLines}
                dateKey={dateKey}
                slot={slot}
                onSave={(entry, also) => onEdit(() => entry, also)}
                onClose={() => setEditOpen(false)}
              />,
              document.body,
            )}
          <MealLines entries={mealLines} onRemove={onRemoveLine} canRemove={canRemoveLine} />
          {isDescribedLog(trackingEntry) && !noNutrition && <SaveMealButton entry={trackingEntry!} title={loggedTitle(trackingEntry!)} slot={slot} />}
          {noNutrition ? (
            <button type="button" onClick={() => setSearchOpen(true)} className="mt-1 min-h-[36px] text-sm font-semibold text-[#2563EB]">
              Fix it
            </button>
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-slate-700">{fitLine(whole, target, slot)}</p>
          )}
          {add && <p className="mt-1 text-sm leading-relaxed text-slate-700">{add}</p>}
          <button type="button" onClick={() => onLog(null)} className="mt-2 block text-xs font-semibold text-slate-500">
            Undo log
          </button>
        </>
      ) : skipped ? (
        <>
          <p className="mt-1 text-sm font-semibold text-slate-500">Skipped</p>
          <button type="button" onClick={() => onLog(null)} className="mt-1 min-h-[36px] text-sm font-semibold text-[#2563EB]">
            Undo skip
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm font-semibold text-slate-900">{boughtMealTargetText(slot, target)}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">{BOUGHT_MEAL_GUIDE}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="min-h-[40px] rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white"
            >
              Log what you got
            </button>
            {/* D10: like the other meal cards. */}
            <button
              type="button"
              onClick={() => onLog(foodLogForServings(dateKey, meal, 0))}
              className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Skip
            </button>
            <button type="button" onClick={onCookInstead} className="min-h-[40px] px-2 text-sm font-semibold text-[#2563EB]">
              Cook this instead
            </button>
          </div>
        </>
      )}
      {searchOpen && (
        <LogSomethingElseSheet
          dateKey={dateKey}
          meal={meal}
          onClose={() => setSearchOpen(false)}
          onSave={onLog}
        />
      )}
    </article>
  );
}
