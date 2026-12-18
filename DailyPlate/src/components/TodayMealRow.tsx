import { useEffect, useState } from "react";
import { BudgetFriendlyTag } from "@/components/BudgetFriendlyTag";
import { isBudgetFriendly } from "@/utils/recipeFit";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChefHat, Heart, MoreHorizontal, ThumbsDown, X } from "lucide-react";
import { AdjustServingsSheet } from "@/components/AdjustServingsSheet";
import { BoughtMealCard } from "@/components/BoughtMealCard";
import { isBoughtMeal, isSourceSlot } from "@/utils/boughtMeals";
import { AddMealSheet } from "@/components/AddMealSheet";
import { isEatenInstead, mealCardActions } from "@/utils/mealActions";
import { AddToMealSheet } from "@/components/AddToMealSheet";
import { FREEZE_NOTE, isFreezerPortion, isLeftoverMeal, LEFTOVER_LABEL } from "@/utils/leftovers";
import { additionLabel } from "@/utils/freeAdditions";
import { RecipeDetailsBody } from "@/components/RecipeDetailsBody";
import { RecipeImage } from "@/components/RecipeImage";
import { ReplaceMealSheet } from "@/components/ReplaceMealSheet";
import type {
  BeverageId,
  DaySize,
  CarbVariationId,
  FatVariationId,
  MealTrackingEntry,
  PlannedMeal,
} from "@/types";
import {
  BEVERAGES,
  beverageOptionLabel,
  mealMacrosWithBeverage,
  resolveBeverage,
} from "@/utils/beverages";
import { fitNotice, servingSummary, sideSuggestionFor } from "@/utils/mealPortions";
import { sideLabel } from "@/utils/mealSides";
import {
  countsFromOverride,
  formatHouseholdServesLine,
  householdMultiplierFor,
} from "@/utils/household";
import { foodLogForServings, trackingLabel } from "@/utils/mealTracking";
import { variationIsMealPrep } from "@/utils/mealPrep";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import {
  effectiveCarbVariationId,
  effectiveFatVariationId,
  effectiveVariationId,
  mealDisplayName,
} from "@/utils/recipeDisplay";
import { useAppStore } from "@/store/useAppStore";
import { isMealLocked } from "@/utils/mealLocks";
import { keepInPlace } from "@/utils/scrollAnchor";
import { DaySizeRow, daySizeText } from "@/components/DaySizeRow";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { useDisplayPrefs } from "@/hooks/useDisplayPrefs";

export function TodayMealRow({
  meal,
  dateKey,
  expanded,
  upNext,
  trackingEntry: shownEntry,
  onToggleExpand,
  onLog,
  onMealPrep,
  onSized,
  onAteSomethingElse,
}: {
  meal: PlannedMeal;
  dateKey: string;
  expanded: boolean;
  upNext: boolean;
  trackingEntry?: MealTrackingEntry;
  onToggleExpand: () => void;
  onLog: (entry: MealTrackingEntry | null) => void;
  onMealPrep?: (recipe: PlannedMeal["recipe"], variationId?: string) => void;
  /** After "Size today" changes: a message and how to undo it. */
  onSized?: (message: string, undo: () => void) => void;
  /** "I ate something else": logged in this meal's place; the rest of the day re-sizes. */
  onAteSomethingElse?: (entry: MealTrackingEntry) => void;
}) {
  const { recipe, slot } = meal;
  // D11: an assumed meal counts in the day's progress but isn't a log; its controls stay open.
  const assumed = shownEntry?.assumed === true;
  const trackingEntry = assumed ? undefined : shownEntry;
  const unassumeMeal = useAppStore((s) => s.unassumeMeal);
  const freezer = useAppStore((s) => isFreezerPortion(meal, dateKey, s.dailyPlans));
  const [menuOpen, setMenuOpen] = useState(false);
  const [elseOpen, setElseOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  // Q3: after a thumbs-down, offer a swap once.
  const [askSwap, setAskSwap] = useState(false);
  const [variationId, setVariationId] = useState(() => effectiveVariationId(meal));
  const [carbVariationId, setCarbVariationId] = useState<CarbVariationId>(() =>
    effectiveCarbVariationId(meal),
  );
  const [fatVariationId, setFatVariationId] = useState<FatVariationId>(() =>
    effectiveFatVariationId(meal),
  );

  useEffect(() => {
    setVariationId(effectiveVariationId(meal));
    setCarbVariationId(effectiveCarbVariationId(meal));
    setFatVariationId(effectiveFatVariationId(meal));
  }, [
    meal.selectedVariationId,
    meal.selectedCarbVariationId,
    meal.selectedFatVariationId,
    meal.recipe.id,
  ]);

  const favoriteIds = useAppStore((s) => s.favoriteIds);
  const dislikedIds = useAppStore((s) => s.dislikedIds);
  const userProfile = useAppStore((s) => s.userProfile);
  const targets = useAppStore((s) => s.targets);
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  const todayHouseholdOverride = useAppStore((s) => s.todayHouseholdOverride);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleDislike = useAppStore((s) => s.toggleDislike);
  const setMealVariation = useAppStore((s) => s.setMealVariation);
  const setMealCarbVariation = useAppStore((s) => s.setMealCarbVariation);
  const setMealFatVariation = useAppStore((s) => s.setMealFatVariation);
  const setMealBeverage = useAppStore((s) => s.setMealBeverage);
  const keepMeal = useAppStore((s) => s.keepMeal);
  const setMealDaySize = useAppStore((s) => s.setMealDaySize);
  const mealLocked = useAppStore((s) => isMealLocked(s.lockedMeals, dateKey, slot));
  const dayLocked = useAppStore((s) => s.lockedDays.includes(dateKey));
  // Eaten, kept or locked meals keep their amounts, so there's nothing to resize.
  const canSizeToday = !shownEntry && !meal.kept && !mealLocked;
  function chooseDaySize(size: DaySize | null) {
    const previous = setMealDaySize(dateKey, slot, size);
    if (previous === undefined || previous === size) return;
    const name = mealDisplayName(meal);
    onSized?.(
      size ? `${name}: ${daySizeText(size)} size today` : `${name}: normal size today`,
      () => setMealDaySize(dateKey, slot, previous),
    );
  }
  const display = useDisplayPrefs();
  const recordUsage = useAppStore((s) => s.recordUsage);
  const addMealSides = useAppStore((s) => s.addMealSides);
  const replaceMealSlot = useAppStore((s) => s.replaceMealSlot);
  const dayMeals = useAppStore((s) => s.dailyPlans[dateKey]);
  const slotSourceOverrides = useAppStore((s) => s.slotSourceOverrides);
  const setSlotSourceOverride = useAppStore((s) => s.setSlotSourceOverride);
  const usualSource = isSourceSlot(slot) ? (userProfile?.mealSources?.[slot] ?? "cook") : "cook";
  const bought = isBoughtMeal(userProfile, slotSourceOverrides, dateKey, slot);
  /** One-day change; clears the override when it matches the usual setting. */
  const setSourceToday = (source: "buy" | "cook") => {
    if (!isSourceSlot(slot)) return;
    setSlotSourceOverride(dateKey, slot, source === usualSource ? null : source);
  };

  const householdCounts =
    dateKey === todayDateKey
      ? countsFromOverride(todayHouseholdOverride, todayDateKey)
      : null;
  const householdMult = householdMultiplierFor(userProfile, householdCounts);
  const macros = mealMacrosWithBeverage(meal);
  const serving = servingSummary(meal, householdMult);
  const notice = fitNotice(meal);
  const side = notice ? sideSuggestionFor(meal) : null;
  const fav = favoriteIds.includes(recipe.id);
  const dislike = dislikedIds.includes(recipe.id);
  const kcal = Math.round(macros.calories);
  const protein = Math.round(macros.protein);
  const servingLine = formatHouseholdServesLine(userProfile, householdCounts);
  const skipped = trackingEntry?.status === "skipped";
  const checked = Boolean(trackingEntry) && !skipped;
  const actions = mealCardActions({
    isToday: dateKey === todayDateKey,
    isPast: dateKey < todayDateKey,
    logged: Boolean(trackingEntry),
    locked: mealLocked || dayLocked,
    eatenInstead: isEatenInstead(recipe),
  });
  /** Q3: dislike this recipe only; a new dislike offers a swap. */
  function thumbsDown() {
    const adding = !dislike;
    toggleDislike(recipe.id);
    setAskSwap(adding && actions.swap);
  }

  if (bought && isSourceSlot(slot)) {
    return (
      <BoughtMealCard
        meal={meal}
        slot={slot}
        dateKey={dateKey}
        target={meal.portion?.target ?? { calories: macros.calories, protein: macros.protein }}
        trackingEntry={trackingEntry}
        onLog={onLog}
        onCookInstead={() => setSourceToday("cook")}
      />
    );
  }

  function handleCircle() {
    if (trackingEntry?.status === "all") {
      onLog(null);
      return;
    }
    onLog(foodLogForServings(dateKey, meal, 1));
  }

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors ${
        upNext && !trackingEntry
          ? "border-[#2563EB] ring-2 ring-[#2563EB]/15"
          : checked
            ? "border-emerald-200"
            : skipped
              ? "border-slate-200"
              : "border-slate-200/80"
      }`}
    >
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <button
          type="button"
          onClick={handleCircle}
          aria-label={checked ? "Undo eaten" : `Mark ${SLOT_LABELS[slot]} eaten`}
          aria-pressed={checked}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
            checked
              ? "border-emerald-500 bg-emerald-500 text-white"
              : skipped
                ? "border-slate-300 bg-slate-100 text-slate-400"
                : "border-slate-300 bg-white text-transparent hover:border-[#2563EB]"
          }`}
        >
          <Check className="h-6 w-6" strokeWidth={2.5} />
        </button>

        <button
          type="button"
          onClick={(e) => keepInPlace(e.currentTarget, onToggleExpand)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-100">
            <RecipeImage recipe={recipe} fill />
          </div>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {SLOT_LABELS[slot]}
              {assumed && (
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`Assumed eaten. Tap to unmark ${SLOT_LABELS[slot]}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    unassumeMeal(dateKey, slot);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      unassumeMeal(dateKey, slot);
                    }
                  }}
                  className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold normal-case tracking-normal text-emerald-700"
                >
                  Assumed ✕
                </span>
              )}
              {isLeftoverMeal(meal) && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-amber-900">
                  {LEFTOVER_LABEL}
                </span>
              )}
              {upNext && !trackingEntry && !assumed && (
                <span className="rounded-full bg-[#2563EB]/10 px-1.5 py-0.5 text-[10px] font-bold normal-case tracking-normal text-[#2563EB]">
                  Up next
                </span>
              )}
              {trackingEntry && trackingEntry.status !== "all" && (
                <span className="truncate text-[10px] font-semibold normal-case tracking-normal text-slate-500">
                  {trackingLabel(trackingEntry)}
                </span>
              )}
            </span>
            <span
              className={`mt-0.5 block truncate text-sm font-bold leading-snug ${
                skipped ? "text-slate-400 line-through" : "text-slate-900"
              }`}
            >
              {mealDisplayName(meal)}
            </span>
            {freezer && <span className="mt-0.5 block text-xs font-medium text-sky-800">{FREEZE_NOTE}</span>}
            <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
              {kcal} kcal · {protein}g protein
              {isBudgetFriendly(recipe, effectiveVariationId(meal)) && <BudgetFriendlyTag />}
            </span>
          </span>
        </button>

        <button
          type="button"
          aria-label="Log options"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-50 hover:text-slate-600"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>

      {(actions.ateIt || actions.swap || actions.ateSomethingElse || actions.dislike) && (
        <div className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 py-1.5">
          {actions.ateIt && (
            <button type="button" onClick={() => onLog(foodLogForServings(dateKey, meal, 1))} className={actionButton}>
              Ate it
            </button>
          )}
          {actions.swap && (
            <button type="button" onClick={() => setSwapOpen(true)} className={actionButton}>
              Swap
            </button>
          )}
          {actions.ateSomethingElse && (
            <button type="button" onClick={() => setElseOpen(true)} className={`${actionButton} min-w-0 flex-[1.6] truncate`}>
              I ate something else
            </button>
          )}
          {actions.dislike && (
            <button
              type="button"
              onClick={thumbsDown}
              aria-label={dislike ? "Undo dislike" : "Dislike this recipe"}
              aria-pressed={dislike}
              className={`ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                dislike ? "border-slate-400 bg-slate-100 text-slate-800" : "border-slate-200 text-slate-500"
              }`}
            >
              <ThumbsDown className={`h-4 w-4 ${dislike ? "fill-current" : ""}`} />
            </button>
          )}
        </div>
      )}
      {askSwap && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2" role="status">
          <p className="min-w-0 flex-1 text-xs font-medium text-slate-700">Swap it for something else?</p>
          <button
            type="button"
            onClick={() => {
              setAskSwap(false);
              setSwapOpen(true);
            }}
            className="rounded-lg bg-[#2563EB] px-3 py-1 text-xs font-semibold text-white"
          >
            Swap
          </button>
          <button type="button" onClick={() => setAskSwap(false)} className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-600">
            Not now
          </button>
        </div>
      )}

      {expanded && (
        <div className="border-t border-slate-100 px-3 pb-3 pt-2">
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs tabular-nums text-slate-600">
            <span>
              Protein <span className="font-semibold text-slate-800">{protein}g</span>
            </span>
            {display.cardMacros && (
              <>
                <span>
                  Carbs <span className="font-semibold text-slate-800">{Math.round(macros.carbs)}g</span>
                </span>
                <span>
                  Fat <span className="font-semibold text-slate-800">{Math.round(macros.fat)}g</span>
                </span>
              </>
            )}
            {display.cardFiber && (
            <span>
              Fiber{" "}
              <span className="font-semibold text-slate-800">{Math.round(macros.fiber ?? 0)}g</span>
            </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {serving && display.servingLine && (
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                className="block text-left text-[11px] font-semibold leading-snug text-slate-700 underline decoration-slate-300 underline-offset-2"
              >
                {serving.text}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAdjustOpen(true)}
              className="text-[11px] font-semibold text-[#2563EB]"
            >
              Adjust
            </button>
          </div>
          {meal.sides?.length ? (
            <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-600">
              With {meal.sides.map(sideLabel).join(" + ")}
            </p>
          ) : null}
{meal.additions?.length ? (
            <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-600">
              Added {meal.additions.map(additionLabel).join(" + ")}
            </p>
          ) : null}
          {meal.daySize && (
            <p className="mt-0.5 text-[11px] font-semibold text-[#2563EB]">{daySizeText(meal.daySize)} size today</p>
          )}
          {servingLine && (
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{servingLine}</p>
          )}
          {notice && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-2">
              <p className="min-w-0 flex-1 text-xs font-medium text-amber-950">{notice}</p>
            {side && (
              <button
                type="button"
                onClick={() => addMealSides(dateKey, slot, side.sides)}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950"
              >
                Add {side.label} (+{Math.round(side.nutrition.calories)} kcal)
              </button>
            )}
              <button
                type="button"
                onClick={() => setSwapOpen(true)}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950"
              >
                Swap meal
              </button>
              <button
                type="button"
                onClick={() => keepMeal(dateKey, slot)}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-amber-900"
              >
                Keep
              </button>
            </div>
          )}
          {display.drinkPicker && (
          <label className="mt-2 flex min-w-0 items-center gap-1 text-[11px] text-slate-600">
            <span className="shrink-0 font-medium text-slate-500">Drink:</span>
            <select
              value={resolveBeverage(meal.beverageId).id}
              aria-label="Drink"
              onChange={(e) =>
                setMealBeverage(dateKey, slot, e.target.value as BeverageId)
              }
              className="min-w-0 flex-1 truncate rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
            >
              {BEVERAGES.map((drink) => (
                <option key={drink.id} value={drink.id}>
                  {beverageOptionLabel(drink)}
                </option>
              ))}
            </select>
          </label>
          )}
          {!isEatenInstead(recipe) && (
          <div className="mt-2 flex gap-1">
            <button
              type="button"
              onClick={() => toggleFavorite(recipe.id)}
              className={`flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-lg border text-xs font-semibold ${
                fav
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${fav ? "fill-current" : ""}`} />
              Like
            </button>
          </div>
          )}
          {onMealPrep && !meal.mealPrep && variationIsMealPrep(recipe, variationId) && (
            <button
              type="button"
              onClick={() => onMealPrep(recipe, variationId)}
              className="mt-2 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 text-xs font-semibold text-violet-800"
            >
              <ChefHat className="h-3.5 w-3.5" />
              Prep this meal
            </button>
          )}
          <button
            type="button"
            aria-expanded={detailsOpen}
            onClick={(e) => {
              if (!detailsOpen) recordUsage("details");
              keepInPlace(e.currentTarget, () => setDetailsOpen((open) => !open));
            }}
            className="mt-2 flex min-h-[40px] w-full items-center justify-between rounded-lg px-1 text-sm font-semibold text-primary"
          >
            <span>Recipe/Prep details</span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>
          {detailsOpen && (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              <p className="text-xs leading-relaxed text-slate-500">
                Prep {recipe.prepMinutes} min · Cook {recipe.cookMinutes} min
              </p>
              <RecipeDetailsBody
                recipe={recipe}
                variationId={variationId}
                onVariationChange={(id) => {
                  setVariationId(id);
                  setMealVariation(dateKey, slot, id);
                }}
                carbVariationId={carbVariationId}
                onCarbVariationChange={(id) => {
                  setCarbVariationId(id);
                  setMealCarbVariation(dateKey, slot, id);
                }}
                fatVariationId={fatVariationId}
                onFatVariationChange={(id) => {
                  setFatVariationId(id);
                  setMealFatVariation(dateKey, slot, id);
                }}
                householdMult={householdMult}
                userProfile={userProfile}
                countsOverride={householdCounts}
                targets={targets}
                meal={{
                  ...meal,
                  selectedVariationId: variationId,
                  selectedCarbVariationId: carbVariationId,
                  selectedFatVariationId: fatVariationId,
                }}
                dateKey={dateKey}
              />
            </div>
          )}
        </div>
      )}

      {menuOpen &&
        createPortal(
          <TodayLogMenu
            mealName={mealDisplayName(meal)}
            onClose={() => setMenuOpen(false)}
            onSkip={() => onLog(foodLogForServings(dateKey, meal, 0))}
            onAdjust={() => setAdjustOpen(true)}
            onSomethingElse={() => setElseOpen(true)}
            onBuyToday={isSourceSlot(slot) ? () => setSourceToday("buy") : undefined}
            daySize={meal.daySize}
            onDaySize={canSizeToday ? chooseDaySize : undefined}
            onAddToMeal={canSizeToday ? () => setAddOpen(true) : undefined}
          />,
          document.body,
        )}

      {adjustOpen && (
        <AdjustServingsSheet
          title={mealDisplayName(meal)}
          servingGrams={serving?.grams ?? null}
          current={trackingEntry?.portionMultiplier}
          onChoose={(servings) => onLog(foodLogForServings(dateKey, meal, servings))}
          onClose={() => setAdjustOpen(false)}
        />
      )}
      {addOpen && createPortal(<AddToMealSheet dateKey={dateKey} slot={slot} onClose={() => setAddOpen(false)} />, document.body)}
      {elseOpen &&
        createPortal(
          <AddMealSheet
            dateKey={dateKey}
            openSlots={[slot]}
            fixedSlot={slot}
            plannedName={mealDisplayName(meal)}
            onLogSlot={(_slot, entry) => (onAteSomethingElse ? onAteSomethingElse(entry) : onLog(entry))}
            onLogExtra={() => undefined}
            onClose={() => setElseOpen(false)}
          />,
          document.body,
        )}
      {swapOpen &&
        createPortal(
          <ReplaceMealSheet
            meal={meal}
            dateKey={dateKey}
            excludeRecipeIds={
              new Set((dayMeals ?? []).filter((m) => m.slot !== slot).map((m) => m.recipe.id))
            }
            closestFit
            onClose={() => setSwapOpen(false)}
            onSelect={(recipeId) => replaceMealSlot(dateKey, slot, recipeId)}
          />,
          document.body,
        )}
    </article>
  );
}

function TodayLogMenu({
  mealName,
  onClose,
  onSkip,
  onAdjust,
  onSomethingElse,
  onBuyToday,
  onAddToMeal,
  daySize,
  onDaySize,
}: {
  mealName: string;
  /** S9: omitted once the meal is logged, kept or locked. */
  onAddToMeal?: () => void;
  daySize?: DaySize;
  /** Omitted when the meal is eaten, kept or locked. */
  onDaySize?: (size: DaySize | null) => void;
  onClose: () => void;
  onSkip: () => void;
  onAdjust: () => void;
  onSomethingElse: () => void;
  /** "Buy today": this meal is bought for one day; its usual setting doesn't change. */
  onBuyToday?: () => void;
}) {
  useOverlayBack(true, onClose);
  function run(action: () => void) {
    action();
    onClose();
  }
  return (
    <div className="fixed inset-0 z-[88] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close menu"
        className="absolute inset-0 bg-slate-900/40"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-labelledby="today-log-title"
        className="relative z-[89] w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-2 shadow-2xl sm:rounded-3xl sm:p-3"
      >
        <div className="flex items-start justify-between gap-3 px-3 pb-2 pt-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Log meal
            </p>
            <h2 id="today-log-title" className="mt-0.5 truncate text-base font-bold text-slate-900">
              {mealName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-1">
          <LogAction label="Skipped" hint="Don't count this meal" onClick={() => run(onSkip)} />
          <LogAction label="Adjust servings" hint="½, 1, 1½ or 2 servings, or grams eaten" onClick={() => run(onAdjust)} />
          <LogAction
            label="I ate something else"
            hint="Log it by ingredients or a quick estimate, in this meal's place"
            onClick={() => run(onSomethingElse)}
          />
          {onBuyToday && (
            <LogAction
              label="Buy today"
              hint="Show a target to buy for, just for today"
              onClick={() => run(onBuyToday)}
            />
          )}
          {onAddToMeal && (
            <LogAction label="Add to this meal" hint="Extra vegetables, fruit, sauce" onClick={() => run(onAddToMeal)} />
          )}
          {onDaySize && <DaySizeRow value={daySize} onChoose={(size) => run(() => onDaySize(size))} />}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-2 w-full rounded-2xl py-3 text-center text-sm font-semibold text-slate-500 hover:bg-slate-50"
        >
          Cancel
        </button>
      </section>
    </div>
  );
}

function LogAction({
  label,
  hint,
  onClick,
}: {
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[52px] w-full flex-col items-start justify-center rounded-2xl px-3 py-2 text-left hover:bg-slate-50"
    >
      <span className="text-sm font-semibold text-slate-900">{label}</span>
      <span className="text-xs text-slate-400">{hint}</span>
    </button>
  );
}

export function UndoToast({
  message,
  onUndo,
  onDismiss,
}: {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-24 z-[80] mx-auto flex max-w-lg items-center gap-3 px-4 lg:bottom-8 lg:pl-60"
    >
      <div className="flex w-full items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xl">
        <p className="flex-1 text-sm font-medium">{message}</p>
        <button
          type="button"
          onClick={onUndo}
          className="text-sm font-bold text-emerald-300"
        >
          Undo
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:text-white"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const actionButton =
  "min-h-[36px] flex-1 rounded-lg border border-slate-200 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50";
