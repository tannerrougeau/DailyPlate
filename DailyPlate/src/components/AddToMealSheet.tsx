import { X } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId } from "@/types";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import {
  ADDITION_OPTIONS,
  FREE_ADDITION_KCAL,
  additionLabel,
  additionsNutrition,
  isFreeAddition,
} from "@/utils/freeAdditions";

/**
 * S9: "Add to this meal". Extra vegetables, fruit and light sauces up to about 100 kcal don't change
 * the meal's amounts; oil, butter and sweet or creamy sauces do. Everything added is counted.
 */
export function AddToMealSheet({ dateKey, slot, onClose }: { dateKey: string; slot: MealSlotId; onClose: () => void }) {
  useOverlayBack(true, onClose);
  const meal = useAppStore((s) =>
    (s.dailyPlans[dateKey] ?? (dateKey === s.todayDateKey ? s.plannedMeals : [])).find((m) => m.slot === slot),
  );
  const add = useAppStore((s) => s.addMealAddition);
  const remove = useAppStore((s) => s.removeMealAddition);
  if (!meal) return null;
  const added = meal.additions ?? [];
  const freeKcal = additionsNutrition(added.filter((a) => isFreeAddition(a.name))).calories;

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-to-meal-title"
        className="relative z-[96] max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="add-to-meal-title" className="text-lg font-bold text-slate-900">
              Add to this meal
            </h2>
            <p className="text-sm text-slate-600">
              Vegetables, fruit and light sauces up to about {FREE_ADDITION_KCAL} kcal keep your portions as they
              are. Oil, butter and sweet or creamy sauces change them. Everything you add is counted.
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-1 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>

        {added.length > 0 && (
          <ul className="space-y-1.5" aria-label="Added">
            {added.map((a, i) => (
              <li key={`${a.name}-${i}`} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <span>{additionLabel(a)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${additionLabel(a)}`}
                  onClick={() => remove(dateKey, slot, i)}
                  className="rounded-full p-1 text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
            {freeKcal > FREE_ADDITION_KCAL && (
              <li className="text-xs text-amber-800">Past about {FREE_ADDITION_KCAL} kcal, the rest of the meal gets a little smaller.</li>
            )}
          </ul>
        )}

        <div className="grid grid-cols-2 gap-2">
          {ADDITION_OPTIONS.map((o) => {
            const kcal = Math.round(additionsNutrition([o.item]).calories);
            const free = isFreeAddition(o.item.name);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => add(dateKey, slot, { ...o.item })}
                className="min-h-[56px] rounded-2xl border-2 border-slate-200 bg-white px-3 py-2 text-left text-sm"
              >
                <span className="block font-semibold text-slate-800">{o.label}</span>
                <span className="block text-xs text-slate-500">
                  {kcal} kcal{free ? "" : " · changes portions"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
