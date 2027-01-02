import { X } from "lucide-react";
import type { MealTrackingEntry } from "@/types";

/** B6: foods logged with a meal on lines of their own ("Coffee, brewed · 5 kcal"). */
export function MealLines({ entries, onRemove, canRemove = () => true }: { entries: MealTrackingEntry[]; onRemove?: (entry: MealTrackingEntry) => void; canRemove?: (entry: MealTrackingEntry) => boolean }) {
  if (entries.length === 0) return null;
  return (
    <ul aria-label="Also in this meal" className="divide-y divide-slate-100 border-t border-slate-100">
      {entries.map((entry) => (
        <li key={entry.loggedAt} className="flex items-center gap-2 px-3 py-1">
          <span className="min-w-0 flex-1 break-words text-sm text-slate-900">
            {entry.note}
            <span className="text-xs tabular-nums text-slate-500">
              {" "}
              · {entry.calories ?? 0} kcal · {entry.protein ?? 0}g protein
            </span>
          </span>
          {onRemove && canRemove(entry) && (
            <button
              type="button"
              onClick={() => onRemove(entry)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-50"
              aria-label={`Remove ${entry.note ?? "food"}`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
