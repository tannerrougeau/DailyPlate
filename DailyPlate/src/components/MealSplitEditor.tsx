import { useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId } from "@/types";
import { slotsForMealsPerDay } from "@/utils/generateDayPlan";
import { currentSplit, customSharesFor, type CustomShares } from "@/utils/mealTargets";
import { SLOT_LABELS } from "@/utils/planningPrefs";

const STEP = 5;

/**
 * Settings → Meal split (D2). The user's own share per meal; Save only at exactly 100%. A split set
 * here replaces Light/Large and counts as kept for the meal ceiling (D9).
 */
export function MealSplitEditor() {
  const profile = useAppStore((s) => s.userProfile);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  const slots = profile ? slotsForMealsPerDay(profile) : [];
  const [draft, setDraft] = useState<CustomShares>(() => (profile ? currentSplit(profile, slots) : {}));
  if (!profile || slots.length < 2) return null;
  const active = customSharesFor(profile, slots) != null;
  const total = slots.reduce((a, s) => a + (draft[s] ?? 0), 0);
  const saved = currentSplit(profile, slots);
  const changed = slots.some((s) => draft[s] !== saved[s]);

  const bump = (slot: MealSlotId, delta: number) =>
    setDraft((d) => ({ ...d, [slot]: Math.min(90, Math.max(5, (d[slot] ?? 0) + delta)) }));

  const save = () => {
    const shares: CustomShares = {};
    for (const s of slots) shares[s] = draft[s];
    setProfileFields({ customShares: shares }, `Meal split: ${slots.map((s) => `${SLOT_LABELS[s]} ${shares[s]}%`).join(", ")}`);
  };
  const reset = () => {
    setProfileFields({ customShares: null }, "Meal split back to default");
    setDraft(currentSplit({ ...profile, customShares: null }, slots));
  };

  return (
    <section className="space-y-3 border-b border-slate-100 pb-5">
      <div>
        <h3 className="text-base font-semibold text-slate-900">Meal split</h3>
        <p className="text-sm text-slate-600">
          {active
            ? "Using your own split. It replaces Light and Large, and a big meal you set here won't get the ceiling note."
            : "How the day's calories are shared between meals. Change it if you prefer a different split."}
        </p>
      </div>
      <ul className="space-y-2">
        {slots.map((slot) => (
          <li key={slot} className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-slate-800">{SLOT_LABELS[slot]}</span>
            <div className="flex items-center gap-2">
              <button type="button" aria-label={`Less ${SLOT_LABELS[slot]}`} onClick={() => bump(slot, -STEP)} className={stepper}>
                −
              </button>
              <span className="w-12 text-center text-sm font-semibold tabular-nums">{draft[slot]}%</span>
              <button type="button" aria-label={`More ${SLOT_LABELS[slot]}`} onClick={() => bump(slot, STEP)} className={stepper}>
                +
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className={total === 100 ? "text-sm text-slate-600" : "text-sm font-medium text-amber-700"} role="status">
        Total {total}%{total === 100 ? "" : ` — adjust to 100% to save`}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={total !== 100 || !changed}
          onClick={save}
          className="min-h-[44px] flex-1 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
        >
          Save split
        </button>
        {active && (
          <button type="button" onClick={reset} className="min-h-[44px] flex-1 rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700">
            Reset to default
          </button>
        )}
      </div>
    </section>
  );
}

const stepper = "flex h-9 w-9 items-center justify-center rounded-full border-2 border-slate-200 text-lg font-semibold text-slate-700";
