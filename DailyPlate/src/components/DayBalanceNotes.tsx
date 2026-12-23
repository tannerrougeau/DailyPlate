import type { ReactNode } from "react";
import { useAppStore } from "@/store/useAppStore";
import type { MealSourceSlot } from "@/types/profile";

const smallButton =
  "min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700";
const primaryButton = "min-h-[36px] rounded-xl bg-[#2563EB] px-3 text-sm font-semibold text-white";

/** D4: one line under the meals header saying where freed calories went, with Decline / Move back. */
export function FreedShareNote({
  text,
  declined,
  onToggle,
}: {
  text: string;
  declined: boolean;
  onToggle: () => void;
}) {
  return (
    <p className="px-1 text-xs leading-snug text-slate-500">
      {text}{" "}
      <button
        type="button"
        onClick={onToggle}
        className="font-semibold text-[#2563EB] underline-offset-2 hover:underline"
      >
        {declined ? "Move them back" : "Decline"}
      </button>
    </p>
  );
}

function OfferCard({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div role="status" className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <p className="text-sm leading-relaxed text-slate-800">{children}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </div>
  );
}

/** D7 / D10: an offer to re-balance the day. Nothing changes without a Yes. */
export function RebalanceOffer({
  text,
  yesLabel,
  onYes,
  onNo,
}: {
  text: string;
  yesLabel: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <OfferCard
      actions={
        <>
          <button type="button" onClick={onNo} className={smallButton}>
            No thanks
          </button>
          <button type="button" onClick={onYes} className={primaryButton}>
            {yesLabel}
          </button>
        </>
      }
    >
      {text}
    </OfferCard>
  );
}

/** D9 in kcal, not percent: "Dinner is about 1,300 of today's 2,000 kcal. …" */
export function mealCeilingText(slot: MealSourceSlot, share: number, dailyKcal: number): string {
  const meal = (Math.round((share * dailyKcal) / 10) * 10).toLocaleString();
  const day = Math.round(dailyKcal).toLocaleString();
  return `${slot.charAt(0).toUpperCase()}${slot.slice(1)} is about ${meal} of today's ${day} kcal. Keep it that way, or spread some into a snack?`;
}

/** D9: one meal above 60% of the day. Keep is remembered for this meal setup. */
export function MealCeilingNotice({
  slot,
  share,
  dailyKcal,
  onKeep,
  onSpread,
}: {
  slot: MealSourceSlot;
  share: number;
  dailyKcal: number;
  onKeep: () => void;
  onSpread: () => void;
}) {
  return (
    <OfferCard
      actions={
        <>
          <button type="button" onClick={onKeep} className={smallButton}>
            Keep
          </button>
          <button type="button" onClick={onSpread} className={primaryButton}>
            Spread out
          </button>
        </>
      }
    >
      {mealCeilingText(slot, share, dailyKcal)}
    </OfferCard>
  );
}

export function calorieFloorText(calories: number, sex: string | null | undefined): string {
  const who = sex === "male" ? " for men" : sex === "female" ? " for women" : "";
  return `Your plan uses ${calories.toLocaleString()} kcal a day, the lowest DailyPlate plans${who}, so it's a little above what your goal alone would give.`;
}

/** T8: said once, when the calorie floor applies. */
export function CalorieFloorNote({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <OfferCard
      actions={
        <button type="button" onClick={onDismiss} className={smallButton}>
          Got it
        </button>
      }
    >
      {text}
    </OfferCard>
  );
}

/**
 * Settings: remembered day-balance answers, each with a way back. D9 "Large dinners: allowed ·
 * Reset"; D4 "Calories from skipped or light meals: not moved · Move them again".
 */
export function DayBalanceSettings() {
  const profile = useAppStore((s) => s.userProfile);
  const setMealCeiling = useAppStore((s) => s.setMealCeiling);
  const setDeclineFreedShare = useAppStore((s) => s.setDeclineFreedShare);
  const ceiling = profile?.mealCeiling;
  const declined = profile?.declineFreedShare === true;
  if (!ceiling && !declined) return null;
  const link = "font-semibold text-[#2563EB] underline-offset-2 hover:underline";
  return (
    <div className="space-y-1.5 text-sm text-slate-700">
      {ceiling && (
        <p>
          Large {ceiling.slot}s: {ceiling.choice === "keep" ? "allowed" : "spread into snacks"} ·{" "}
          <button type="button" className={link} onClick={() => setMealCeiling(null)}>
            Reset
          </button>
        </p>
      )}
      {declined && (
        <p>
          Calories from skipped or light meals: not moved ·{" "}
          <button type="button" className={link} onClick={() => setDeclineFreedShare(false)}>
            Move them again
          </button>
        </p>
      )}
    </div>
  );
}
