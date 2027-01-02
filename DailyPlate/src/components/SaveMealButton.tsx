import { useState } from "react";
import { PlanOrTrack } from "@/components/MealBuilder";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { recipeFromAddedMeal } from "@/utils/addedMeal";
import { reopenMeal } from "@/utils/eatenMeal";
import { isMealSaved, savedMealSlot } from "@/utils/savedMeals";
import { keepInPlace } from "@/utils/scrollAnchor";

/** B6: save a logged meal from its card. It asks what it's saved as, then reads "Saved". */
export function SaveMealButton({ entry, title, slot }: { entry: MealTrackingEntry; title: string; slot: MealSlotId | undefined }) {
  const saved = useAppStore((s) => isMealSaved(title, s.savedSnacks, s.userRecipes));
  const saveTrackingMeal = useAppStore((s) => s.saveTrackingMeal);
  const addUserRecipe = useAppStore((s) => s.addUserRecipe);
  const [asking, setAsking] = useState(false);
  if (saved) return <p className="flex min-h-[40px] items-center text-sm font-semibold text-slate-500">Saved</p>;

  function save(trackOnly: boolean) {
    const meal = { name: title, slot: savedMealSlot(slot), lines: reopenMeal(entry, title).foods.map((f) => f.line) };
    if (trackOnly) saveTrackingMeal(meal);
    else addUserRecipe(recipeFromAddedMeal({ ...meal, made: 1, nextNumber: 10_000 + useAppStore.getState().userRecipes.length + 1 }));
    setAsking(false);
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={asking}
        aria-label={`Save ${title}`}
        onClick={(e) => keepInPlace(e.currentTarget, () => setAsking((a) => !a))}
        className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
      >
        Save
      </button>
      {asking && (
        <div className="pb-2">
          <PlanOrTrack trackOnly={null} onChange={save} />
        </div>
      )}
    </div>
  );
}
