import type { ReactNode } from "react";
import { CloseMessageButton } from "@/components/TodayMessage";
import { useAppStore } from "@/store/useAppStore";
import type { MealSourceSlot } from "@/types/profile";

const smallButton =
  "min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700";
const primaryButton = "min-h-[36px] rounded-xl bg-[#2563EB] px-3 text-sm font-semibold text-white";

function OfferCard({ children, actions, onClose }: { children: ReactNode; actions: ReactNode; onClose?: () => void }) {
  return (
    <div role="status" className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm leading-relaxed text-slate-800">{children}</p>
        {onClose && <CloseMessageButton onClose={onClose} />}
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </div>
  );
}

/** D7 / D10: an offer to re-balance the day. Nothing changes without a Yes. */
export function RebalanceOffer({
  text,
  yesLabel,
  noLabel = "No thanks",
  onYes,
  onNo,
}: {
  text: string;
  yesLabel: string;
  noLabel?: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <OfferCard
      actions={
        <>
          <button type="button" onClick={onNo} className={smallButton}>
            {noLabel}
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

/** D9 in kcal, not percent. */
export function mealCeilingText(slot: MealSourceSlot, share: number, dailyKcal: number): string {
  const meal = (Math.round((share * dailyKcal) / 10) * 10).toLocaleString();
  const day = Math.round(dailyKcal).toLocaleString();
  return `${slot.charAt(0).toUpperCase()}${slot.slice(1)} is about ${meal} of ${day} kcal. Move some to a snack?`;
}

/** D9: one meal above 60% of the day. Keep is remembered for this meal setup; ✕ only closes the note. */
export function MealCeilingNotice({
  slot,
  share,
  dailyKcal,
  onKeep,
  onSpread,
  onClose,
}: {
  slot: MealSourceSlot;
  share: number;
  dailyKcal: number;
  onKeep: () => void;
  onSpread: () => void;
  onClose: () => void;
}) {
  return (
    <OfferCard
      onClose={onClose}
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

/** T8: said once, when the calorie floor applies. */
export function calorieFloorText(calories: number, sex: string | null | undefined): string {
  const who = sex === "male" ? " for men" : sex === "female" ? " for women" : "";
  return `Your plan is ${calories.toLocaleString()} kcal a day, the lowest we go${who}.`;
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
