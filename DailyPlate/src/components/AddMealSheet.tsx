import { useState } from "react";
import { X } from "lucide-react";
import type { MealSlotId, MealTrackingEntry } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { useAppStore } from "@/store/useAppStore";
import { FoodPickConfirm } from "@/components/FoodPickConfirm";
import { FoodSearchPanel } from "@/components/FoodSearchPanel";
import { QuickEstimatePanel } from "@/components/QuickEstimatePanel";
import { addedMealEntry, eatenFromPot, recipeFromAddedMeal, type AddedLine } from "@/utils/addedMeal";
import { estimateEntry } from "@/utils/quickEstimate";
import { SLOT_LABELS } from "@/utils/planningPrefs";

const chip = (on: boolean) =>
  `min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
  }`;

/**
 * L9: "Add meal" for a meal cooked on your own. Pick which meal it was (or an extra meal), then log
 * it by ingredients or a quick estimate. By ingredients, it can be saved as a recipe.
 */
export function AddMealSheet({
  dateKey,
  openSlots,
  onLogSlot,
  onLogExtra,
  onClose,
  fixedSlot,
  plannedName,
}: {
  dateKey: string;
  /** Today's planned meals not logged yet. */
  openSlots: MealSlotId[];
  onLogSlot: (slot: MealSlotId, entry: MealTrackingEntry) => void;
  onLogExtra: (entry: MealTrackingEntry) => void;
  onClose: () => void;
  /** "I ate something else" on a meal card: this meal only, no "Which meal" question. */
  fixedSlot?: MealSlotId;
  /** The planned meal it replaces, for the subtitle. */
  plannedName?: string;
}) {
  useOverlayBack(true, onClose);
  const addUserRecipe = useAppStore((s) => s.addUserRecipe);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const [slot, setSlot] = useState<MealSlotId | "extra" | null>(
    fixedSlot ?? (openSlots.length === 0 ? "extra" : null),
  );
  const [tab, setTab] = useState<"ingredients" | "estimate">("ingredients");
  const [lines, setLines] = useState<AddedLine[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<FoodItem | null>(null);
  const [name, setName] = useState("");
  const [made, setMade] = useState(1);
  const [ate, setAte] = useState(1);
  // L9 offers to save it; off until the user ticks it.
  const [saveRecipe, setSaveRecipe] = useState(false);
  const eaten = eatenFromPot(lines, made, ate);

  function finish(entry: MealTrackingEntry) {
    if (slot === "extra") onLogExtra(entry);
    else if (slot) onLogSlot(slot, entry);
    onClose();
  }

  function logIngredients() {
    if (!slot || lines.length === 0) return;
    const recipeSlot: MealSlotId = slot === "extra" ? "dinner" : slot;
    if (saveRecipe) {
      addUserRecipe(
        recipeFromAddedMeal({ name, slot: recipeSlot, lines, made, nextNumber: 10000 + userRecipes.length + 1 }),
      );
    }
    finish(addedMealEntry({ dateKey, slot: slot === "extra" ? undefined : slot, name, lines, made, ate }));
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
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {!fixedSlot && (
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
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ["ingredients", "By ingredients"],
                    ["estimate", "Quick estimate"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`min-h-[40px] rounded-xl text-sm font-semibold ${tab === id ? "bg-[#2563EB] text-white" : "bg-slate-100 text-slate-600"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === "estimate" ? (
                <QuickEstimatePanel home onLog={(e) => finish(estimateEntry(dateKey, slot === "extra" ? undefined : slot, e))} />
              ) : picked ? (
                <FoodPickConfirm
                  food={picked}
                  target={null}
                  forLabel="in this meal"
                  onBack={() => setPicked(null)}
                  onLog={(servings, sized) => {
                    setLines((l) => [...l, { food: sized, servings }]);
                    setPicked(null);
                    setSearching(false);
                  }}
                />
              ) : searching ? (
                <div className="space-y-2">
                  <button type="button" onClick={() => setSearching(false)} className="text-sm font-semibold text-[#2563EB]">
                    ← Back to the meal
                  </button>
                  <FoodSearchPanel onPick={setPicked} />
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-slate-700">
                    Name
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Chicken stir fry"
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-base"
                    />
                  </label>
                  <ul className="space-y-1.5">
                    {lines.map((l, i) => (
                      <li key={`${l.food.id}-${i}`} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
                        <span>
                          {l.food.name}
                          <span className="text-slate-500"> · {l.servings === 1 ? l.food.servingLabel : `${l.servings} × ${l.food.servingLabel}`}</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${l.food.name}`}
                          onClick={() => setLines((all) => all.filter((_, j) => j !== i))}
                          className="rounded-full p-1 text-slate-500"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => setSearching(true)} className="min-h-[44px] w-full rounded-xl border-2 border-dashed border-slate-300 text-sm font-semibold text-slate-700">
                    + Add an ingredient
                  </button>
                  {lines.length > 0 && (
                    <>
                      <div className="flex gap-4">
                        <Stepper label="This made" value={made} onChange={setMade} min={1} suffix={made === 1 ? "serving" : "servings"} />
                        <Stepper label="I ate" value={ate} onChange={setAte} min={0.5} step={0.5} max={made} suffix="" />
                      </div>
                      <p className="text-sm font-semibold text-slate-900">
                        About {Math.round(eaten.calories / 10) * 10} kcal · {Math.round(eaten.protein)} g protein
                      </p>
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={saveRecipe} onChange={(e) => setSaveRecipe(e.target.checked)} />
                        Save as a recipe (nutrition from these ingredients)
                      </label>
                      <button
                        type="button"
                        onClick={logIngredients}
                        className="min-h-[48px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white"
                      >
                        Log meal
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max?: number;
  step?: number;
  suffix: string;
}) {
  const text = value % 1 === 0.5 ? `${Math.floor(value) || ""}½` : String(value);
  return (
    <div className="text-sm text-slate-700">
      <p className="font-medium">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <button type="button" aria-label={`Less: ${label}`} onClick={() => onChange(Math.max(min, value - step))} className="h-9 w-9 rounded-full border-2 border-slate-200 font-semibold">
          −
        </button>
        <span className="min-w-[3ch] text-center font-semibold tabular-nums">{text}</span>
        <button
          type="button"
          aria-label={`More: ${label}`}
          onClick={() => onChange(max != null ? Math.min(max, value + step) : value + step)}
          className="h-9 w-9 rounded-full border-2 border-slate-200 font-semibold"
        >
          +
        </button>
        {suffix && <span>{suffix}</span>}
      </div>
    </div>
  );
}
