import { useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import { TradeOffSheet } from "@/components/TradeOffSheet";
import { belowFloorText, proteinClash, proteinClashText } from "@/utils/conflicts";
import { belowFloor, calorieFloor, computeDailyTargets, customCalories } from "@/utils/tdee";
import { SaveCancel } from "@/components/GoalWeightSettings";
import { targetChangeLine } from "@/utils/settingsWords";

type Pending =
  | { step: "floor"; kcal: number }
  | { step: "protein"; kcal: number; belowFloorOk: boolean }
  | { step: "confirm"; kcal: number; belowFloorOk: boolean; recommendedProtein?: number };

/**
 * Settings → "My daily calories (optional)". A typed value is hand-set (T5): kept as typed and never
 * recalculated. Below the floor it's explained and confirmed (T8); a clash with a typed protein
 * minimum is shown as a trade-off (T7).
 */
export function CustomCaloriesField({
  onProteinReset,
}: {
  /** The protein minimum went back to the recommended amount (so a form showing it can follow). */
  onProteinReset?: () => void;
} = {}) {
  const profile = useAppStore((s) => s.userProfile);
  const targets = useAppStore((s) => s.targets);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  const typed = profile ? customCalories(profile) : null;
  const [input, setInput] = useState(typed != null ? String(typed) : "");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!profile) return null;

  const save = (kcal: number, belowFloorOk: boolean, useRecommendedProtein?: number) => {
    setProfileFields(
      {
        customCaloriesKcal: kcal,
        customCaloriesBelowFloorOk: belowFloorOk,
        ...(useRecommendedProtein != null ? { minimumProteinGrams: useRecommendedProtein, minimumProteinCustom: false } : {}),
      },
      `Daily calories set to ${kcal.toLocaleString("en-US")} kcal`,
    );
    setInput(String(kcal));
    setPending(null);
    if (useRecommendedProtein != null) onProteinReset?.();
  };

  /** After the floor step: check the protein minimum, then show the new target with Save / Cancel. */
  const checkProtein = (kcal: number, belowFloorOk: boolean) => {
    if (proteinClash(profile, kcal)) setPending({ step: "protein", kcal, belowFloorOk });
    else setPending({ step: "confirm", kcal, belowFloorOk });
  };

  const submit = () => {
    const n = Math.round(Number(input));
    if (!input.trim() || !Number.isFinite(n) || n < 800 || n > 6000) {
      setError("Enter a number between 800 and 6,000 kcal.");
      return;
    }
    setError(null);
    if (belowFloor(n, profile.sex)) setPending({ step: "floor", kcal: n });
    else checkProtein(n, false);
  };

  const clear = () => {
    setProfileFields({ customCaloriesKcal: null, customCaloriesBelowFloorOk: false }, "Daily calories back to automatic");
    setInput("");
  };

  const floor = calorieFloor(profile.sex);
  /** The daily target a Save would give (calories as typed, protein as chosen). */
  const confirmTarget = (p: Extract<Pending, { step: "confirm" }>) =>
    computeDailyTargets({
      ...profile,
      customCaloriesKcal: p.kcal,
      customCaloriesBelowFloorOk: p.belowFloorOk,
      ...(p.recommendedProtein != null ? { minimumProteinGrams: p.recommendedProtein, minimumProteinCustom: false } : {}),
    });
  const clash = pending?.step === "protein" ? proteinClash(profile, pending.kcal) : null;

  return (
    <section className="space-y-2 border-b border-slate-100 pb-5">
      <h3 className="text-base font-semibold text-slate-900">Daily calories</h3>
      <p className="text-sm text-slate-600">
        {typed != null
          ? `You set ${typed.toLocaleString("en-US")} kcal. It stays until you change or clear it.`
          : `Worked out for you: ${targets.calories.toLocaleString("en-US")} kcal. Type a number to set your own.`}
      </p>
      <div className="flex gap-2">
        <input
          type="number"
          inputMode="numeric"
          aria-label="My daily calories"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={String(targets.calories)}
          className="min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-base text-slate-900 outline-none focus:border-[#2563EB]"
        />
        <button type="button" onClick={submit} className="min-h-[48px] rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white">
          Set
        </button>
      </div>
      {typed != null && (
        <button type="button" onClick={clear} className="text-sm font-semibold text-slate-500 underline-offset-2 hover:underline">
          Clear (use the worked-out number)
        </button>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {pending?.step === "floor" && (
        <TradeOffSheet
          title="Lower than we usually plan"
          text={belowFloorText(pending.kcal, profile.sex)}
          choices={[
            { label: `Use ${pending.kcal.toLocaleString("en-US")} kcal`, onChoose: () => checkProtein(pending.kcal, true), primary: true },
            { label: `Keep ${floor.toLocaleString("en-US")} kcal`, onChoose: () => checkProtein(floor, false) },
          ]}
        />
      )}
      {pending?.step === "protein" && clash && (
        <TradeOffSheet
          title="That's a lot of protein for this many calories"
          text={proteinClashText(clash)}
          choices={[
            {
              label: `Keep ${clash.proteinG} g`,
              onChoose: () => setPending({ step: "confirm", kcal: pending.kcal, belowFloorOk: pending.belowFloorOk }),
              primary: true,
            },
            {
              label: `Use ${clash.recommendedG} g instead`,
              onChoose: () =>
                setPending({ step: "confirm", kcal: pending.kcal, belowFloorOk: pending.belowFloorOk, recommendedProtein: clash.recommendedG }),
            },
            { label: "Cancel", onChoose: () => setPending(null) },
          ]}
        />
      )}
      {pending?.step === "confirm" && (
        <SaveCancel
          line={targetChangeLine(targets, confirmTarget(pending))}
          onSave={() => save(pending.kcal, pending.belowFloorOk, pending.recommendedProtein)}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  );
}
