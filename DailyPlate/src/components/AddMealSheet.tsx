import { useRef, useState } from "react";
import { X } from "lucide-react";
import type { MealSlotId, MealTrackingEntry, PlannedMeal } from "@/types";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { MealBuilder, type FoodListHandle } from "@/components/MealBuilder";
import { QuickEstimatePanel } from "@/components/QuickEstimatePanel";
import { ScanButton } from "@/components/ScanButton";
import { ScanPanel } from "@/components/ScanPanel";
import { estimateEntry } from "@/utils/quickEstimate";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import { mealDisplayName } from "@/utils/recipeDisplay";
import { plannedMealForScan } from "@/utils/scan/scanFlow";

const chip = (on: boolean) =>
  `min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
  }`;

/**
 * L9: "Add meal" for a meal cooked on your own, and "I ate something else" on a planned meal. Both
 * open on Describe it, with Scan, label entry, recent foods and search as smaller options below.
 * Add meal first asks which meal it was, and also offers the home-cooked quick estimate.
 */
export function AddMealSheet({
  dateKey,
  openSlots,
  unloggedMeals = [],
  onLogSlot,
  onLogPlanned,
  onLogExtra,
  onClose,
  fixedSlot,
  plannedName,
}: {
  dateKey: string;
  /** Today's planned meals not logged yet. */
  openSlots: MealSlotId[];
  /** Add meal: the unlogged planned meals a scan can match (L5). Bought meals have no recipe to match. */
  unloggedMeals?: PlannedMeal[];
  onLogSlot: (slot: MealSlotId, entry: MealTrackingEntry) => void;
  /** The scan was the planned meal: logs the recipe itself, not something in its place. */
  onLogPlanned?: (slot: MealSlotId, entry: MealTrackingEntry) => void;
  onLogExtra: (entry: MealTrackingEntry) => void;
  onClose: () => void;
  /** "I ate something else" on a meal card: this meal only, no "Which meal" question. */
  fixedSlot?: MealSlotId;
  /** The planned meal it replaces, for the subtitle. */
  plannedName?: string;
}) {
  useOverlayBack(true, onClose);
  const [slot, setSlot] = useState<MealSlotId | "extra" | null>(
    fixedSlot ?? (openSlots.length === 0 ? "extra" : null),
  );
  const [estimating, setEstimating] = useState(false);
  const [scanFile, setScanFile] = useState<File | null>(null);
  /** A scan adds its foods to the list. */
  const list = useRef<FoodListHandle>(null);
  /** The planned meal a scan logged while the list still had foods. */
  const [plannedLogged, setPlannedLogged] = useState<string | null>(null);
  const logSlot = slot === "extra" || slot === null ? undefined : slot;

  function finish(entry: MealTrackingEntry) {
    if (slot === "extra") onLogExtra(entry);
    else if (slot) onLogSlot(slot, entry);
    onClose();
  }

  const scanMeal = onLogPlanned ? plannedMealForScan(logSlot, unloggedMeals, fixedSlot) : null;

  function logPlanned(meal: PlannedMeal, entry: MealTrackingEntry) {
    onLogPlanned?.(meal.slot, entry);
    if (!list.current?.hasFoods()) {
      onClose();
      return;
    }
    // Foods already in the list aren't lost: the sheet stays open with them as an extra meal.
    setPlannedLogged(mealDisplayName(meal));
    setSlot("extra");
    setScanFile(null);
  }

  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-meal-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 id="add-meal-title" className="text-lg font-bold text-slate-900">
              {fixedSlot ? `I ate something else for ${SLOT_LABELS[fixedSlot].toLowerCase()}` : "Add meal"}
            </h2>
            <p className="text-xs text-slate-500">
              {fixedSlot && plannedName ? `Instead of ${plannedName}` : "Something you cooked yourself"}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pt-4">
          {/* Hidden during a scan, which is for the meal already chosen. */}
          {!fixedSlot && !scanFile && (
          <section className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">Which meal was it?</p>
            <div className="flex flex-wrap gap-2">
              {openSlots.map((s) => (
                <button key={s} type="button" className={chip(slot === s)} onClick={() => setSlot(s)}>
                  {SLOT_LABELS[s]} (instead of the plan)
                </button>
              ))}
              <button type="button" className={chip(slot === "extra")} onClick={() => setSlot("extra")}>
                An extra meal
              </button>
            </div>
          </section>
          )}

          {slot && (
            <>
              {plannedLogged && !scanFile && (
                <p role="status" className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-slate-700">
                  {plannedLogged} is logged. The foods below aren't logged yet.
                </p>
              )}
              {scanFile && (
                <div className="pb-4">
                  <ScanPanel
                    file={scanFile}
                    dateKey={dateKey}
                    slot={logSlot}
                    plannedMeal={scanMeal}
                    onLogPlanned={(entry) => scanMeal && logPlanned(scanMeal, entry)}
                    onAdd={(foods) => {
                      list.current?.addScanned(foods);
                      setScanFile(null);
                    }}
                    onDone={() => setScanFile(null)}
                  />
                </div>
              )}
              {estimating && !scanFile && (
                <div className="space-y-2 pb-4">
                  <button
                    type="button"
                    onClick={() => setEstimating(false)}
                    className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
                  >
                    ← Back to Describe it
                  </button>
                  <QuickEstimatePanel home onLog={(e) => finish(estimateEntry(dateKey, logSlot, e))} />
                </div>
              )}
              {/* Hidden, not removed, during a scan or estimate: the foods already added stay in the list. */}
              <div className={scanFile || estimating ? "hidden" : "pb-4"}>
                <MealBuilder
                  ref={list}
                  dateKey={dateKey}
                  slot={logSlot}
                  onLog={finish}
                  readyToType
                  scan={<ScanButton onPhoto={setScanFile} />}
                  otherWays={() =>
                    // L9: Add meal only. Bought meals have their own (F6).
                    !fixedSlot && (
                      <button
                        type="button"
                        onClick={() => setEstimating(true)}
                        className="block min-h-[40px] text-sm font-semibold text-[#2563EB]"
                      >
                        Quick estimate
                      </button>
                    )
                  }
                />
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
