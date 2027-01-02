import { useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { MealBuilder, type FoodListHandle } from "@/components/MealBuilder";
import { RecipeImage } from "@/components/RecipeImage";
import { ScanButton } from "@/components/ScanButton";
import { ScanPanel } from "@/components/ScanPanel";
import { TradeOffSheet } from "@/components/TradeOffSheet";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { allRecipes } from "@/recipes/recipePool";
import { useAppStore } from "@/store/useAppStore";
import type { LogMeal, PlannedMeal, Recipe } from "@/types";
import { tasteClash, type TasteClash } from "@/utils/conflicts";
import { fromDateKey } from "@/utils/date";
import type { RecipeFit } from "@/utils/macroRedistribution";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import { recipeImageUrl } from "@/utils/recipeImage";
import { mealDisplayName } from "@/utils/recipeDisplay";
import { recipesForSwap, searchSwapRecipes, suggestedSwaps } from "@/utils/swapRecipes";

/**
 * Swap on a meal card (L9): "Describe what you're having" logs it in this meal's place (today only, D8),
 * and "Pick a recipe" changes the plan without logging. A logged meal can only be described again.
 */
export function SwapMealSheet({
  meal,
  dateKey,
  excludeRecipeIds,
  logged = false,
  onLog,
  onPick,
  onClose,
}: {
  meal: PlannedMeal;
  dateKey: string;
  /** Recipes on the day's other meals: not suggested, and marked in search. */
  excludeRecipeIds: Set<string>;
  /** The meal is already logged: this replaces what was logged. */
  logged?: boolean;
  /** Today only: log what was eaten in this meal's place. */
  onLog?: LogMeal;
  /** Omitted for a logged or locked meal. */
  onPick?: (recipeId: string) => void;
  onClose: () => void;
}) {
  useOverlayBack(true, onClose);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const list = useRef<FoodListHandle>(null);
  const word = SLOT_LABELS[meal.slot].toLowerCase();

  const recipes = onPick && (
    <PickRecipe
      meal={meal}
      dateKey={dateKey}
      excludeRecipeIds={excludeRecipeIds}
      onPick={(id) => {
        onPick(id);
        onClose();
      }}
    />
  );

  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="swap-meal-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0">
            <h2 id="swap-meal-title" className="text-lg font-bold text-slate-900">
              {logged ? `Change what you ate for ${word}` : `Swap ${word}`}
            </h2>
            <p className="truncate text-xs text-slate-500">Instead of {mealDisplayName(meal)}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
          {onLog ? (
            <>
              {scanFile && (
                <div className="pb-4">
                  <ScanPanel
                    file={scanFile}
                    dateKey={dateKey}
                    slot={meal.slot}
                    onAdd={(foods) => {
                      list.current?.addScanned(foods);
                      setScanFile(null);
                    }}
                    onDone={() => setScanFile(null)}
                  />
                </div>
              )}
              {/* Hidden, not removed, during a scan: the foods already added stay in the list. */}
              <div className={scanFile ? "hidden" : "pb-4"}>
                <h3 className="text-sm font-bold text-slate-900">Describe what you're having</h3>
                <p className="mb-2 text-xs text-slate-500">Logs it for {word} today.</p>
                <MealBuilder
                  ref={list}
                  oneBox
                  dateKey={dateKey}
                  slot={meal.slot}
                  onLog={(entry, also) => {
                    onLog(entry, also);
                    onClose();
                  }}
                  scan={<ScanButton onPhoto={setScanFile} />}
                  below={recipes && <div className="border-t border-slate-200 pt-4">{recipes}</div>}
                />
              </div>
            </>
          ) : (
            <div className="pb-4">{recipes}</div>
          )}
        </div>
      </section>
    </div>
  );
}

function PickRecipe({
  meal,
  dateKey,
  excludeRecipeIds,
  onPick,
}: {
  meal: PlannedMeal;
  dateKey: string;
  excludeRecipeIds: Set<string>;
  onPick: (recipeId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [clash, setClash] = useState<{ recipe: Recipe; clash: TasteClash } | null>(null);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const userProfile = useAppStore((s) => s.userProfile);
  const dislikedIds = useAppStore((s) => s.dislikedIds);
  const applyQuestionChange = useAppStore((s) => s.applyQuestionChange);
  const word = SLOT_LABELS[meal.slot].toLowerCase();

  const library = useMemo(() => allRecipes(userRecipes), [userRecipes]);
  const suggested = useMemo(
    () => suggestedSwaps(library, meal, excludeRecipeIds, (r) => tasteClash(r, userProfile, dislikedIds) != null),
    [library, meal, excludeRecipeIds, userProfile, dislikedIds],
  );
  const searching = query.trim() !== "";
  const shown: { recipe: Recipe; fit?: RecipeFit }[] = searching
    ? searchSwapRecipes(library, meal, query).map((recipe) => ({ recipe }))
    : showAll
      ? recipesForSwap(library, meal).map((recipe) => ({ recipe }))
      : suggested;

  // T7: a pick that clashes with the avoid list or a "not for me" shows the trade-off first.
  const pick = (recipe: Recipe) => {
    const c = tasteClash(recipe, userProfile, dislikedIds);
    if (c) setClash({ recipe, clash: c });
    else onPick(recipe.id);
  };

  return (
    <section aria-labelledby="pick-recipe-title">
      <h3 id="pick-recipe-title" className="text-sm font-bold text-slate-900">
        Pick a recipe
      </h3>
      <p className="text-xs text-slate-500">
        Changes the plan and groceries for{" "}
        {fromDateKey(dateKey).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}. Nothing is logged.
      </p>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search all recipes and yours"
          aria-label="Search all recipes and yours"
          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-base outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20"
        />
      </div>
      {!searching && !showAll && shown.length > 0 && (
        <p className="mt-3 text-xs font-semibold text-slate-500">Suggested for {word}</p>
      )}
      <ul className="mt-1" aria-label="Recipes">
        {shown.length === 0 && <li className="py-6 text-center text-sm text-slate-500">No matching recipes.</li>}
        {shown.map(({ recipe, fit }) => (
          <li key={recipe.id}>
            <button
              type="button"
              onClick={() => pick(recipe)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-slate-50"
            >
              {recipeImageUrl(recipe) && (
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl">
                  <RecipeImage recipe={recipe} aspect="square" className="h-full w-full" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-bold text-slate-900">{recipe.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  <span className="first-letter:uppercase inline-block">{recipe.isUserRecipe ? "Your recipe" : recipe.cuisine}</span> · {Math.round(recipe.calories)} kcal
                </p>
                {fit && <p className="mt-0.5 text-[11px] font-medium text-emerald-800">{fitLabel(fit)}</p>}
                {excludeRecipeIds.has(recipe.id) && (
                  <p className="mt-0.5 text-[11px] font-medium text-amber-700">Already on this day</p>
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
      {!searching && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-[40px] text-sm font-semibold text-[#2563EB]"
        >
          Show all {word} recipes
        </button>
      )}
      {clash && (
        <TradeOffSheet
          title="Use this meal anyway?"
          text={clash.clash.text}
          choices={[
            { label: "Use it this time", primary: true, onChoose: () => onPick(clash.recipe.id) },
            ...clash.clash.unavoid.map((c) => ({
              label: `Take ${c.label} off my avoid list`,
              onChoose: () => {
                applyQuestionChange(c, `You picked ${clash.recipe.name}.`, "taste");
                onPick(clash.recipe.id);
              },
            })),
            { label: "Pick another", onChoose: () => setClash(null) },
          ]}
        />
      )}
    </section>
  );
}

function fitLabel(fit: RecipeFit): string {
  if (fit.fits) return "Fits your target";
  const gap = Math.round(Math.abs(fit.kcalGap) / 10) * 10;
  return fit.kcalGap < 0 ? `Closest fit · about ${gap} kcal under` : `Closest fit · about ${gap} kcal over`;
}
