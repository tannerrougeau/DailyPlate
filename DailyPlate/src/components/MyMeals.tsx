import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, X } from "lucide-react";
import { confirmAction } from "@/components/ConfirmHost";
import { FoodRow } from "@/components/MealBuilder";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { useAppStore } from "@/store/useAppStore";
import { linesTotal } from "@/utils/addedMeal";
import { fetchPortions } from "@/utils/foodSearch";
import { addPortions, scannedLine, sizedLine, type BuilderLine } from "@/utils/mealBuilder";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import type { RecipeCategory } from "@/utils/recipeProteinSource";
import { matchingSavedMeals, savedMeals, savedMealsIn, type SavedMeal } from "@/utils/savedMeals";

const SHOWN = 4;

/** L9: Recipes → "My meals", the meals saved for tracking only. Not shown until there is one. */
export function MyMeals({ query, category = "all", onNotice }: { query: string; category?: RecipeCategory; onNotice: (text: string) => void }) {
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const meals = useMemo(() => savedMealsIn(savedMeals(savedSnacks), category), [savedSnacks, category]);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<SavedMeal | null>(null);
  const found = query.trim() ? matchingSavedMeals(query, meals) : meals;
  const shown = showAll ? found : found.slice(0, SHOWN);

  return (
    <>
      {found.length > 0 && (
        <section aria-labelledby="my-meals-title" className="mb-4">
          <h2 id="my-meals-title" className="text-base font-bold text-slate-900">
            My meals
          </h2>
          <p className="text-xs text-slate-500">Quick to log. Never put into a plan.</p>
          <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white">
            {shown.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setEditing(m)} className="flex min-h-[56px] w-full items-center gap-2 px-3 py-2 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-slate-900">
                      {m.name}
                      <span className="ml-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">Tracking only</span>
                    </span>
                    <span className="block text-xs tabular-nums text-slate-500">
                      {m.calories} kcal · {m.protein}g protein
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {found.length > SHOWN && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="min-h-[40px] text-sm font-semibold text-[#2563EB]">
              {showAll ? "Show fewer" : `Show all ${found.length}`}
            </button>
          )}
        </section>
      )}
      {editing &&
        createPortal(<SavedMealSheet saved={editing} onNotice={onNotice} onClose={() => setEditing(null)} />, document.body)}
    </>
  );
}

/** Rename it, change its amounts, let plans use it, or delete it. */
export function SavedMealSheet({ saved, onNotice, onClose }: { saved: SavedMeal; onNotice: (text: string) => void; onClose: () => void }) {
  useOverlayBack(true, onClose);
  const editTrackingMeal = useAppStore((s) => s.editTrackingMeal);
  const planTrackingMeal = useAppStore((s) => s.planTrackingMeal);
  const deleteSavedSnack = useAppStore((s) => s.deleteSavedSnack);
  const [name, setName] = useState(saved.name);
  const [rows, setRows] = useState<BuilderLine[]>(() => saved.meal.lines.map((l, i) => scannedLine(`food${i}`, l)));
  const [touched, setTouched] = useState(false);

  const change = (key: string, edit: (line: BuilderLine) => BuilderLine) => setRows((rs) => rs.map((r) => (r.key === key ? edit(r) : r)));
  // USDA's other portions for the unit menus; the saved amounts already work without them.
  useEffect(() => {
    let open = true;
    for (const { key, food } of rows) {
      if (food.generic) void fetchPortions(food).then((portions) => open && portions.length > 0 && change(key, (l) => addPortions(l, portions)));
    }
    return () => {
      open = false;
    };
    // Once, for the foods it opened with.
  }, []);

  const lines = rows.flatMap((r) => sizedLine(r) ?? []);
  const total = linesTotal(lines);
  const ready = name.trim() !== "" && rows.length > 0 && lines.length === rows.length;

  function save() {
    // Foods that weren't touched keep exactly what was saved.
    editTrackingMeal(saved.id, { name: name.trim(), lines: touched ? lines : saved.meal.lines });
  }

  async function remove() {
    if (!(await confirmAction({ line: `Delete ${saved.name}? Days you logged it stay as they are.`, confirm: "Delete", cancel: "Keep", destructive: true }))) return;
    deleteSavedSnack(saved.id);
    onClose();
  }

  function plan() {
    save();
    const recipe = planTrackingMeal(saved.id);
    if (recipe) onNotice(`${recipe.name} can now be planned for ${SLOT_LABELS[recipe.mealSlots[0]!].toLowerCase()}. It's with your recipes.`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-meal-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 id="saved-meal-title" className="text-lg font-bold text-slate-900">
              Edit meal
            </h2>
            <p className="text-xs text-slate-500">Tracking only. Days you already logged don&apos;t change.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <label className="block text-sm font-medium text-slate-700">
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base"
            />
          </label>
          <ul className="space-y-2" aria-label="Foods in this meal">
            {rows.map((r) => (
              <FoodRow
                key={r.key}
                line={r}
                onChange={(edit) => {
                  setTouched(true);
                  change(r.key, edit);
                }}
                onRemove={() => {
                  setTouched(true);
                  setRows((rs) => rs.filter((x) => x.key !== r.key));
                }}
              />
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-5">
            <button type="button" disabled={!ready} onClick={plan} className="min-h-[44px] text-sm font-semibold text-[#2563EB] disabled:opacity-40">
              Change to &ldquo;Can be planned&rdquo;
            </button>
            <button type="button" onClick={() => void remove()} className="min-h-[44px] text-sm font-semibold text-red-700">
              Delete
            </button>
          </div>
        </div>
        <div className="shrink-0 border-t border-slate-100 px-4 py-3">
          <p className="text-sm font-semibold tabular-nums text-slate-900">
            {Math.round(total.calories)} kcal · {Math.round(total.protein)} g protein
          </p>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              save();
              onClose();
            }}
            className="mt-2 min-h-[48px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
          >
            Save
          </button>
        </div>
      </section>
    </div>
  );
}
