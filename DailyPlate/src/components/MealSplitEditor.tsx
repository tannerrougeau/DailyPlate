import { useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId } from "@/types";
import type { DayPattern, MealSize, MealSizes, MealSourceSlot } from "@/types/profile";
import { slotsForMealsPerDay } from "@/utils/generateDayPlan";
import {
  currentSplit,
  customSharesFor,
  DAY_PATTERNS,
  dayPatternOf,
  effectiveMealSizes,
  MAIN_MEALS,
  slotName,
  splitInWords,
  splitPreview,
  splitSaveFields,
  type CustomShares,
} from "@/utils/mealTargets";
import { setMealSize } from "@/components/MealTimingPreferenceSection";
import { SLOT_LABELS } from "@/utils/planningPrefs";

const STEP = 5;
const SIZES: { id: MealSize; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "normal", label: "Regular" },
  { id: "large", label: "Large" },
];
const isMain = (s: MealSlotId): s is MealSourceSlot => (MAIN_MEALS as MealSlotId[]).includes(s);
const kcalText = (n: number) => `about ${n.toLocaleString()} kcal`;

/**
 * Settings → Meal split (D2), in plain words: a day pattern, then Light / Regular / Large for any
 * meal, with about how many kcal each meal gets. Exact percentages stay under Fine-tune. A split
 * picked here counts as kept for the meal ceiling (D9).
 */
export function MealSplitEditor() {
  const profile = useAppStore((s) => s.userProfile);
  const dailyKcal = useAppStore((s) => s.targets.calories);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  const slots = profile ? slotsForMealsPerDay(profile) : [];
  const custom = profile ? customSharesFor(profile, slots) != null : false;
  const [pattern, setPattern] = useState<DayPattern | "custom">(() =>
    custom ? "custom" : dayPatternOf(profile),
  );
  const [sizes, setSizes] = useState<MealSizes>(() => effectiveMealSizes(profile));
  const [fineTune, setFineTune] = useState(false);
  if (!profile || slots.length < 2) return null;

  const savedPattern: DayPattern | "custom" = custom ? "custom" : dayPatternOf(profile);
  const savedSizes = effectiveMealSizes(profile);
  const sizesChanged = MAIN_MEALS.some((m) => (sizes[m] ?? "normal") !== (savedSizes[m] ?? "normal"));
  const changed = pattern !== savedPattern || (pattern !== "custom" && sizesChanged);

  // What the meals come to with the choice on screen (the saved split while Custom).
  const draftProfile =
    pattern === "custom"
      ? profile
      : { ...profile, dayPattern: pattern, mealSizes: sizes, mealTiming: null, customShares: null };
  const preview = dailyKcal > 0 ? splitPreview(draftProfile, slots, dailyKcal) : null;

  const save = () => {
    if (pattern === "custom") return;
    setProfileFields(
      splitSaveFields(profile, slots, dailyKcal, { pattern, sizes }),
      `Meal split: ${splitInWords(pattern, sizes)}`,
    );
  };
  const reset = () => {
    setPattern(savedPattern);
    setSizes(savedSizes);
  };

  return (
    <section className="space-y-3 border-b border-slate-100 pb-5">
      <div>
        <h3 className="text-base font-semibold text-slate-900">Meal split</h3>
        <p className="text-sm text-slate-600">How the day's calories are shared between your meals.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Day pattern">
        {DAY_PATTERNS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={pattern === p.id}
            onClick={() => setPattern(p.id)}
            className={chip(pattern === p.id)}
          >
            {p.label}
          </button>
        ))}
        {savedPattern === "custom" && (
          <button type="button" aria-pressed={pattern === "custom"} onClick={() => setPattern("custom")} className={chip(pattern === "custom")}>
            Custom
          </button>
        )}
      </div>

      <ul className="space-y-2">
        {slots.map((slot) => (
          <li key={slot} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800">{SLOT_LABELS[slot]}</span>
              {preview && (
                <span className="block text-xs tabular-nums text-slate-500">{kcalText(preview.kcal[slot] ?? 0)}</span>
              )}
            </span>
            {isMain(slot) && pattern !== "custom" && (
              <div className="flex gap-1.5" role="group" aria-label={`${SLOT_LABELS[slot]} size`}>
                {SIZES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={(sizes[slot] ?? "normal") === o.id}
                    onClick={() => setSizes((s) => setMealSize(s, slot, o.id))}
                    className={chip((sizes[slot] ?? "normal") === o.id)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>

      {pattern === "custom" && (
        <p className="text-sm text-slate-600">Pick a pattern, then make each meal Light, Regular or Large.</p>
      )}
      {preview?.over && pattern !== "custom" && (
        <p className="text-sm text-slate-600" role="status">
          {`${capitalize(slotName(preview.over.slot))} would be about ${preview.over.kcal.toLocaleString()} of ${Math.round(dailyKcal).toLocaleString()} kcal, well over half the day.`}
        </p>
      )}

      {pattern !== "custom" && (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!changed}
            onClick={save}
            className="min-h-[44px] flex-1 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
          >
            Save split
          </button>
          {changed && (
            <button type="button" onClick={reset} className="min-h-[44px] flex-1 rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700">
              Reset
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        aria-expanded={fineTune}
        onClick={() => setFineTune((o) => !o)}
        className="text-sm font-semibold text-[#2563EB]"
      >
        Fine-tune
      </button>
      {fineTune && (
        <FineTune
          key={`${savedPattern}-${JSON.stringify(savedSizes)}`}
          onSaved={() => {
            setPattern("custom");
            setFineTune(false);
          }}
        />
      )}
    </section>
  );
}

/** D2 Fine-tune: the exact percent per meal; Save only at exactly 100%. Shows as "Custom". */
function FineTune({ onSaved }: { onSaved: () => void }) {
  const profile = useAppStore((s) => s.userProfile);
  const dailyKcal = useAppStore((s) => s.targets.calories);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  const slots = profile ? slotsForMealsPerDay(profile) : [];
  const [draft, setDraft] = useState<CustomShares>(() => (profile ? currentSplit(profile, slots) : {}));
  if (!profile) return null;
  const total = slots.reduce((a, s) => a + (draft[s] ?? 0), 0);
  const saved = currentSplit(profile, slots);
  const changed = slots.some((s) => draft[s] !== saved[s]);

  const bump = (slot: MealSlotId, delta: number) =>
    setDraft((d) => ({ ...d, [slot]: Math.min(90, Math.max(5, (d[slot] ?? 0) + delta)) }));

  const save = () => {
    const shares: CustomShares = {};
    for (const s of slots) shares[s] = draft[s];
    const kcal = (s: MealSlotId) => Math.round((((shares[s] ?? 0) / 100) * dailyKcal) / 10) * 10;
    setProfileFields(
      { customShares: shares },
      `Meal split: ${slots.map((s) => `${SLOT_LABELS[s]} about ${kcal(s).toLocaleString()} kcal`).join(", ")}`,
    );
    onSaved();
  };

  return (
    <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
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
      <button
        type="button"
        disabled={total !== 100 || !changed}
        onClick={save}
        className="min-h-[44px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
      >
        Save exact split
      </button>
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const chip = (on: boolean) =>
  `min-h-[40px] rounded-xl border-2 px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700"
  }`;
const stepper = "flex h-9 w-9 items-center justify-center rounded-full border-2 border-slate-200 text-lg font-semibold text-slate-700";
