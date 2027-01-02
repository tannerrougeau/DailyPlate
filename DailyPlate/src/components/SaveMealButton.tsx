import { useState } from "react";
import { PlanOrTrack } from "@/components/MealBuilder";
import { PlaceField, UpdateQuestion } from "@/components/SaveQuestions";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { recipeFromAddedMeal } from "@/utils/addedMeal";
import { reopenMeal } from "@/utils/eatenMeal";
import { withPlace } from "@/utils/mealPlace";
import { findSavedCopy, updateSavedCopy, type SavedCopy } from "@/utils/savedCopy";
import { savedMealSlot } from "@/utils/savedMeals";
import { keepInPlace } from "@/utils/scrollAnchor";

/** B6: save a logged meal from its card. It reads "Saved" after, and "Update saved" once the meal is changed. */
export function SaveMealButton({ entry, title, slot }: { entry: MealTrackingEntry; title: string; slot: MealSlotId | undefined }) {
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const saveTrackingMeal = useAppStore((s) => s.saveTrackingMeal);
  const addUserRecipe = useAppStore((s) => s.addUserRecipe);
  const [asking, setAsking] = useState(false);
  /** Restaurant was picked: where it's from. */
  const [place, setPlace] = useState<string | null>(null);
  /** Another meal is already saved under the name with its place. */
  const [taken, setTaken] = useState<SavedCopy | null>(null);
  const found = findSavedCopy(title, entry, savedSnacks, userRecipes);
  if (found?.same) return <p className="flex min-h-[40px] items-center text-sm font-semibold text-slate-500">Saved</p>;

  const lines = () => reopenMeal(entry, title).foods.map((f) => f.line);
  function close() {
    setAsking(false);
    setPlace(null);
    setTaken(null);
  }
  function choose(copy: SavedCopy, update: boolean) {
    if (update) updateSavedCopy(copy, lines(), { saveTrackingMeal, addUserRecipe });
    close();
  }
  function saveAs(trackOnly: boolean) {
    if (trackOnly) {
      setPlace("");
      return;
    }
    addUserRecipe(recipeFromAddedMeal({ name: title, slot: savedMealSlot(slot), lines: lines(), made: 1, nextNumber: 10_000 + userRecipes.length + 1 }));
    close();
  }
  function saveRestaurant() {
    const name = withPlace(title, place ?? "");
    const old = findSavedCopy(name, { ...entry, loggedAt: undefined }, savedSnacks, userRecipes);
    if (old && !old.same) {
      setTaken(old.copy);
      return;
    }
    saveTrackingMeal({ name, slot: savedMealSlot(slot), lines: lines() });
    close();
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={asking}
        aria-label={found ? `Update saved ${title}` : `Save ${title}`}
        onClick={(e) => keepInPlace(e.currentTarget, () => (asking ? close() : setAsking(true)))}
        className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
      >
        {found ? "Update saved" : "Save"}
      </button>
      {asking && (
        <div className="pb-2">
          {found || taken ? (
            <UpdateQuestion update={null} onChoose={(update) => choose(taken ?? found!.copy, update)} />
          ) : (
            <>
              <PlanOrTrack trackOnly={place == null ? null : true} onChange={saveAs} />
              {place != null && (
                <>
                  <PlaceField value={place} onChange={setPlace} />
                  <button type="button" onClick={saveRestaurant} className="mt-2 min-h-[44px] w-full rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white">
                    Save meal
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
