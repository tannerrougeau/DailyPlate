import { useState } from "react";
import { SaveChoices, savedLabel } from "@/components/SaveChoices";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { reopenMeal } from "@/utils/eatenMeal";
import { findSavedCopy } from "@/utils/savedCopy";
import { keepInPlace } from "@/utils/scrollAnchor";

/** B6: Save on a made meal's card opens the same two choices as the meal itself. */
export function SaveMealButton({ entry, title, slot }: { entry: MealTrackingEntry; title: string; slot: MealSlotId | undefined }) {
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const [open, setOpen] = useState(false);
  const found = findSavedCopy(title, entry, savedSnacks, userRecipes);
  if (found?.same) return <p className="flex min-h-[40px] items-center text-sm font-semibold text-slate-500">{savedLabel(found)}</p>;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-label={found ? `Update saved ${title}` : `Save ${title}`}
        onClick={(e) => keepInPlace(e.currentTarget, () => setOpen((o) => !o))}
        className="my-1 min-h-[40px] rounded-xl border border-[#2563EB] px-4 text-sm font-semibold text-[#2563EB]"
      >
        {found ? "Update saved" : "Save"}
      </button>
      {open && (
        <div className="pb-2 pt-1">
          <SaveChoices log={entry} name={title} slot={slot} lines={() => reopenMeal(entry, title).foods.map((f) => f.line)} asking={found != null} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
