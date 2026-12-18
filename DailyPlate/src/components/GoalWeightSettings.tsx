import { useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import type { MainGoal } from "@/types/profile";
import { GOAL_OPTIONS, goalLabel } from "@/utils/goals";
import { goalWeightChange, type GoalWeightChange } from "@/utils/goalWeight";
import { kgToDisplayWeight, weightKgFromInput, type WeightUnit } from "@/utils/bodyMeasurements";

const chip = (on: boolean) =>
  `min-h-[40px] rounded-xl border-2 px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700"
  }`;
const changeButton = "min-h-[36px] rounded-xl border-2 border-slate-200 px-3 text-sm font-semibold text-[#2563EB]";

export function weightText(kg: number): string {
  return `${kgToDisplayWeight(kg, "lbs")} lb (${kgToDisplayWeight(kg, "kg")} kg)`;
}

/**
 * T9: Your goal and Current weight, always at the top of Settings. A change shows the current and
 * new calories and protein side by side and is applied only with a Yes (P5). Hand-set values stay
 * (T5) and the floor still applies (T8); today and future days re-size, past days don't.
 */
export function GoalWeightSettings() {
  const profile = useAppStore((s) => s.userProfile);
  const [open, setOpen] = useState<"goal" | "weight" | null>(null);
  if (!profile) return null;
  return (
    <section className="space-y-3 border-b border-slate-100 pb-5" aria-label="Goal and weight">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your goal</p>
          <p className="text-base font-semibold text-slate-900">{goalLabel(profile.goal)}</p>
        </div>
        <button type="button" className={changeButton} aria-expanded={open === "goal"} onClick={() => setOpen(open === "goal" ? null : "goal")}>
          Change
        </button>
      </div>
      {open === "goal" && <GoalPanel onDone={() => setOpen(null)} />}

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Current weight</p>
          <p className="text-base font-semibold text-slate-900">{weightText(profile.weightKg)}</p>
        </div>
        <button type="button" className={changeButton} aria-expanded={open === "weight"} onClick={() => setOpen(open === "weight" ? null : "weight")}>
          Change
        </button>
      </div>
      {open === "weight" && <WeightPanel onDone={() => setOpen(null)} />}
    </section>
  );
}

function GoalPanel({ onDone }: { onDone: () => void }) {
  const profile = useAppStore((s) => s.userProfile)!;
  const [goal, setGoal] = useState<MainGoal>(profile.goal);
  return (
    <div className="space-y-3 rounded-2xl bg-slate-50 p-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Goal">
        {GOAL_OPTIONS.map((o) => (
          <button key={o.id} type="button" aria-pressed={goal === o.id} onClick={() => setGoal(o.id)} className={chip(goal === o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      {goal !== profile.goal && <Compare change={{ goal }} what={`Goal: ${goalLabel(goal)}`} onDone={onDone} />}
    </div>
  );
}

function WeightPanel({ onDone }: { onDone: () => void }) {
  const profile = useAppStore((s) => s.userProfile)!;
  const [unit, setUnit] = useState<WeightUnit>("lbs");
  const [value, setValue] = useState(() => kgToDisplayWeight(profile.weightKg, "lbs"));
  const kg = weightKgFromInput(value, unit);
  const switchUnit = (next: WeightUnit) => {
    if (next === unit) return;
    if (kg != null) setValue(kgToDisplayWeight(kg, next));
    setUnit(next);
  };
  return (
    <div className="space-y-3 rounded-2xl bg-slate-50 p-3">
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="decimal"
          aria-label="Current weight"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-[44px] w-28 rounded-xl border-2 border-slate-200 px-3 text-base"
        />
        <div className="flex gap-1.5" role="group" aria-label="Weight unit">
          {(["lbs", "kg"] as const).map((u) => (
            <button key={u} type="button" aria-pressed={unit === u} onClick={() => switchUnit(u)} className={chip(unit === u)}>
              {u === "lbs" ? "lb" : "kg"}
            </button>
          ))}
        </div>
      </div>
      {kg == null ? (
        <p className="text-sm text-amber-700">Enter a weight between 66 and 551 lb (30–250 kg).</p>
      ) : (
        kg !== profile.weightKg && (
          <Compare
            change={{ weightKg: kg }}
            what={`Current weight: ${unit === "lbs" ? `${kgToDisplayWeight(kg, "lbs")} lb` : `${kgToDisplayWeight(kg, "kg")} kg`}`}
            onDone={onDone}
          />
        )
      )}
    </div>
  );
}

/** Current vs new calories and protein; nothing is saved until Yes (P5). */
function Compare({ change, what, onDone }: { change: GoalWeightChange; what: string; onDone: () => void }) {
  const profile = useAppStore((s) => s.userProfile)!;
  const targets = useAppStore((s) => s.targets);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  const p = goalWeightChange(profile, targets, change);
  const same = p.current.calories === p.next.calories && p.current.protein === p.next.protein;
  return (
    <div className="space-y-2">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="font-medium" />
            <th className="font-medium">Now</th>
            <th className="font-medium">New</th>
          </tr>
        </thead>
        <tbody className="text-slate-800">
          <tr>
            <td className="py-0.5 text-slate-600">Calories</td>
            <td>{p.current.calories.toLocaleString()} kcal</td>
            <td className="font-semibold">{p.next.calories.toLocaleString()} kcal</td>
          </tr>
          <tr>
            <td className="py-0.5 text-slate-600">Protein</td>
            <td>{p.current.protein} g</td>
            <td className="font-semibold">{p.next.protein} g</td>
          </tr>
        </tbody>
      </table>
      {same && <p className="text-xs text-slate-600">Your targets stay the same.</p>}
      {p.kept.length > 0 && (
        <p className="text-xs text-slate-600">Kept because you set them: {p.kept.join("; ")}.</p>
      )}
      {p.floorNote && <p className="text-xs text-slate-600">{p.floorNote}</p>}
      <p className="text-xs text-slate-500">Today and upcoming days re-size; past days and logs stay as they are.</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setProfileFields(p.fields, what);
            onDone();
          }}
          className="min-h-[44px] flex-1 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white"
        >
          Yes, use these
        </button>
        <button type="button" onClick={onDone} className="min-h-[44px] flex-1 rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700">
          Not now
        </button>
      </div>
    </div>
  );
}
