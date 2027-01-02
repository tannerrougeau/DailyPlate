import { useRef, useState } from "react";
import { X } from "lucide-react";
import { MealBuilder, type FoodListHandle } from "@/components/MealBuilder";
import { ScanButton } from "@/components/ScanButton";
import { ScanPanel } from "@/components/ScanPanel";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import type { LogMeal, MealSlotId, MealTrackingEntry } from "@/types";
import { reopenMeal } from "@/utils/eatenMeal";

/** L11: a described meal that was eaten, opened on its parts. Saving updates its log; closing changes nothing. */
export function EatenMealSheet({
  entry,
  title,
  also = [],
  dateKey,
  slot,
  onSave,
  onClose,
}: {
  entry: MealTrackingEntry;
  title: string;
  /** The foods on lines of their own in it (B6). */
  also?: MealTrackingEntry[];
  dateKey: string;
  /** undefined = an extra meal. */
  slot: MealSlotId | undefined;
  onSave: LogMeal;
  onClose: () => void;
}) {
  useOverlayBack(true, onClose);
  const [meal] = useState(() => reopenMeal(entry, title, also));
  const [scanFile, setScanFile] = useState<File | null>(null);
  const list = useRef<FoodListHandle>(null);
  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="eaten-meal-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0">
            <h2 id="eaten-meal-title" className="break-words text-lg font-bold text-slate-900">
              {title}
            </h2>
            <p className="text-xs text-slate-500">Eaten. Changes update what you logged.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
          {scanFile && (
            <div className="pb-4">
              <ScanPanel
                file={scanFile}
                dateKey={dateKey}
                slot={slot}
                onAdd={(foods) => {
                  list.current?.addScanned(foods);
                  setScanFile(null);
                }}
                onDone={() => setScanFile(null)}
              />
            </div>
          )}
          {/* Hidden, not removed, during a scan: changes already made stay in the list. */}
          <div className={scanFile ? "hidden" : "pb-4"}>
            <MealBuilder
              ref={list}
              reopened={meal}
              dateKey={dateKey}
              slot={slot}
              onLog={(next, lines) => {
                onSave(entry.source === "scan" ? { ...next, source: "scan" } : next, lines);
                onClose();
              }}
              scan={<ScanButton onPhoto={setScanFile} />}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
