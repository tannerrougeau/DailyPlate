import { useState } from "react";
import { PlaceField, UpdateQuestion } from "@/components/SaveQuestions";
import { useAppStore } from "@/store/useAppStore";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import { recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { namedFrom, recentPlaces, splitPlace } from "@/utils/mealPlace";
import { findSavedCopy, updateSavedCopy, type FoundCopy, type SavedCopy } from "@/utils/savedCopy";
import { savedMealSlot } from "@/utils/savedMeals";

/** The meal as it's shown: its foods and totals, and when it was logged. */
export type SavableLog = Pick<MealTrackingEntry, "foods" | "calories" | "protein"> & { loggedAt?: string };

/** "Saved as recipe", "Saved (The Worx)". */
export function savedLabel({ copy }: FoundCopy): string {
  if (copy.kind === "recipe") return "Saved as recipe";
  const { place } = splitPlace(copy.meal.name);
  return place ? `Saved (${place})` : "Saved as restaurant item";
}

const button = "min-h-[44px] flex-1 basis-[9rem] rounded-xl border px-3 text-sm font-semibold disabled:opacity-40";
const toSave = `${button} border-[#2563EB] bg-white text-[#2563EB]`;
const isSaved = `${button} flex items-center justify-center border-slate-200 bg-slate-50 text-slate-500`;

/**
 * B6: Save as recipe and Save as restaurant item, the same when a meal is logged, on its card and in the meal opened. Once saved they
 * say so, and a meal changed since offers Update saved. asking: that question is open from the start.
 */
export function SaveChoices({
  log,
  name,
  slot,
  lines,
  busy = false,
  asking = false,
  onSaved,
  onDone,
}: {
  log: SavableLog;
  name: string;
  slot: MealSlotId | undefined;
  lines: () => AddedLine[];
  /** Its foods are still loading. */
  busy?: boolean;
  asking?: boolean;
  /** The meal was saved or updated. */
  onSaved?: () => void;
  /** Something was saved, or the saved meal was left as it is. */
  onDone?: () => void;
}) {
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const saveTrackingMeal = useAppStore((s) => s.saveTrackingMeal);
  const addUserRecipe = useAppStore((s) => s.addUserRecipe);
  const [updating, setUpdating] = useState(asking);
  /** The restaurant name box, once it's open. */
  const [place, setPlace] = useState<string | null>(null);
  /** Another meal is already saved under the name with its restaurant. */
  const [taken, setTaken] = useState<SavedCopy | null>(null);
  const recipe = findSavedCopy(name, log, [], userRecipes);
  const item = findSavedCopy(name, log, savedSnacks, []);
  const changed = [recipe, item].some((f) => f?.same) ? null : (item ?? recipe);

  function saved() {
    close();
    onSaved?.();
  }
  function close() {
    setUpdating(false);
    setPlace(null);
    setTaken(null);
    onDone?.();
  }
  function choose(copy: SavedCopy, update: boolean) {
    if (!update) return close();
    updateSavedCopy(copy, lines(), { saveTrackingMeal, addUserRecipe });
    saved();
  }
  function saveRecipe() {
    addUserRecipe(recipeFromAddedMeal({ name, slot: savedMealSlot(slot), lines: lines(), made: 1, nextNumber: 10_000 + userRecipes.length + 1 }));
    saved();
  }
  function saveItem() {
    const full = namedFrom(name, place ?? "");
    const old = findSavedCopy(full, { ...log, loggedAt: undefined }, savedSnacks, []);
    if (old && !old.same) {
      setTaken(old.copy);
      return;
    }
    saveTrackingMeal({ name: full, slot: savedMealSlot(slot), lines: lines() });
    saved();
  }

  if (taken) return <UpdateQuestion onChoose={(update) => choose(taken, update)} />;
  if (changed) {
    return updating ? (
      <UpdateQuestion onChoose={(update) => choose(changed.copy, update)} />
    ) : (
      <button type="button" disabled={busy} onClick={() => setUpdating(true)} className={`${toSave} w-full`}>
        Update saved
      </button>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Save this meal">
        {recipe ? (
          recipe.same && <p className={isSaved}>{savedLabel(recipe)}</p>
        ) : (
          <button type="button" disabled={busy} onClick={saveRecipe} className={toSave}>
            Save as recipe
          </button>
        )}
        {item ? (
          item.same && <p className={isSaved}>{savedLabel(item)}</p>
        ) : (
          <button
            type="button"
            disabled={busy}
            aria-expanded={place != null}
            onClick={() => setPlace((p) => (p == null ? splitPlace(name).place || (recentPlaces(savedSnacks)[0] ?? "") : null))}
            className={toSave}
          >
            Save as restaurant item
          </button>
        )}
      </div>
      {place != null && !item && (
        <>
          <PlaceField value={place} onChange={setPlace} />
          <button type="button" disabled={busy} onClick={saveItem} className="mt-2 min-h-[44px] w-full rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white disabled:opacity-40">
            Save
          </button>
        </>
      )}
    </div>
  );
}
