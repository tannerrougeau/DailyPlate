import { useEffect, useMemo, useState } from "react";
import { BudgetFriendlyTag } from "@/components/BudgetFriendlyTag";
import { isBudgetFriendly } from "@/utils/recipeFit";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChefHat, Heart, MoreHorizontal, ThumbsDown, X } from "lucide-react";
import { AdjustServingsSheet } from "@/components/AdjustServingsSheet";
import { BoughtMealCard } from "@/components/BoughtMealCard";
import { isBoughtMeal, isSourceSlot } from "@/utils/boughtMeals";
import { isEatenInstead, mealCardActions } from "@/utils/mealActions";
import { isKept } from "@/utils/snackFoods";
import { AddToMealSheet } from "@/components/AddToMealSheet";
import { FREEZE_NOTE, isFreezerPortion, isLeftoverMeal, LEFTOVER_LABEL } from "@/utils/leftovers";
import { additionLabel } from "@/utils/freeAdditions";
import { EatenMealSheet } from "@/components/EatenMealSheet";
import { isDescribedLog, loggedTitle } from "@/utils/eatenMeal";
import { shownMeal } from "@/utils/loggedDish";
import { recipeImageUrl } from "@/utils/recipeImage";
import { SaveMealButton } from "@/components/SaveMealButton";
import { MealLines } from "@/components/MealLines";
import { MealParts } from "@/components/MealParts";
import { RecipeDetailsBody } from "@/components/RecipeDetailsBody";
import { RecipeImage } from "@/components/RecipeImage";
import { SwapMealSheet } from "@/components/SwapMealSheet";
import type {
  BeverageId,
  DaySize,
  CarbVariationId,
  FatVariationId,
  LogMeal, MealTrackingEntry,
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
import { foodLogForServings, formatServings, hasNoNutrition, loggedNutrition, servingsOf, trackingLabel } from "@/utils/mealTracking";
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
  meal: plannedMeal,
  dateKey,
  expanded,
  upNext,
  trackingEntry: loggedEntry,
  dayGap,
  mealLines: loggedLines = [],
  onRemoveLine,
  onToggleExpand,
  onLog,
  onMealPrep,
  onSized,
  onAteSomethingElse,
  onEdit,
}: {
  meal: PlannedMeal;
  dateKey: string;
  expanded: boolean;
  upNext: boolean;
  trackingEntry?: MealTrackingEntry;
  /** D7: what today is missing with the meals still planned counted; 0 while an offer already says so. */
  dayGap?: number;
  /** B6: other foods logged with this meal, on lines of their own. */
  mealLines?: MealTrackingEntry[];
  onRemoveLine?: (entry: MealTrackingEntry) => void;
  onToggleExpand: () => void;
  onLog: (entry: MealTrackingEntry | null, also?: MealTrackingEntry[]) => void;
  onMealPrep?: (recipe: PlannedMeal["recipe"], variationId?: string) => void;
  /** After "Size today" changes: a message and how to undo it. */
  onSized?: (message: string, undo: () => void) => void;
  /** Swap → "Describe what you're having": logged in this meal's place; the rest of the day re-sizes. */
  onAteSomethingElse?: LogMeal;
  /** L11: change what was logged for this eaten meal; the change can also change the plan first. */
  onEdit?: (change: () => MealTrackingEntry, also?: MealTrackingEntry[]) => void;
}) {
  /** B6: separate foods that make a sandwich show as one meal. The logs themselves stay as they are. */
  const { meal, entry: trackingEntry, lines: mealLines } = useMemo(
    () => shownMeal(plannedMeal, loggedEntry, loggedLines),
    [plannedMeal, loggedEntry, loggedLines],
  );
  /** A food logged inside the meal's own entry is removed by opening the meal. */
  const isOwnLog = (e: MealTrackingEntry) => loggedLines.includes(e);
  const { recipe, slot } = meal;
  const freezer = useAppStore((s) => isFreezerPortion(meal, dateKey, s.dailyPlans));
  const [menuOpen, setMenuOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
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
  const canSizeToday = !trackingEntry && !isKept(meal) && !mealLocked;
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
  /** Cook a bought meal, this day only. A meal marked as bought for the day in an older version just loses the mark. */
  const cookToday = () => {
    if (!isSourceSlot(slot)) return;
    const before = slotSourceOverrides[dateKey]?.[slot] ?? null;
    setSlotSourceOverride(dateKey, slot, usualSource === "cook" ? null : "cook");
    onSized?.(`Cooking ${slot} today`, () => setSlotSourceOverride(dateKey, slot, before));
  };

  const householdCounts =
    dateKey === todayDateKey
      ? countsFromOverride(todayHouseholdOverride, todayDateKey)
      : null;
  const householdMult = householdMultiplierFor(userProfile, householdCounts);
  // An eaten meal shows what was logged, not the plan (L1).
  const loggedMacros = loggedNutrition(meal, trackingEntry);
  const macros = loggedMacros ?? mealMacrosWithBeverage(meal);
  const noNutrition = loggedMacros != null && hasNoNutrition(loggedMacros);
  const serving = servingSummary(meal, householdMult);
  const notice = trackingEntry ? null : fitNotice(meal, dayGap);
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
    pickedSnack: meal.pickedSnack != null,
  });
  /** Q3: dislike this recipe; the store takes it off today (if not eaten) and future days, with Undo. */
  function thumbsDown() {
    toggleDislike(recipe.id);
  }

  if (bought && isSourceSlot(slot)) {
    return (
      <BoughtMealCard
        meal={meal}
        slot={slot}
        dateKey={dateKey}
        target={meal.portion?.target ?? { calories: macros.calories, protein: macros.protein }}
        trackingEntry={trackingEntry}
        mealLines={mealLines}
        canRemoveLine={isOwnLog}
        onRemoveLine={onRemoveLine}
        onEdit={onEdit}
        onLog={onLog}
        onCookInstead={cookToday}
      />
    );
  }

  const described = onEdit != null && isDescribedLog(trackingEntry, meal);
  /** L11: an eaten meal opens like any other, a recipe on its details and a described meal on its parts. */
  function open() {
    if (described) {
      setEditOpen(true);
      return;
    }
    if (checked && !expanded && !detailsOpen) {
      recordUsage("details");
      setDetailsOpen(true);
    }
    onToggleExpand();
  }
  /** Changes to the recipe of an eaten meal change its log too. */
  function changeRecipe(change: () => void) {
    if (!checked || !onEdit || !trackingEntry) {
      change();
      return;
    }
    onEdit(() => {
      change();
      const now = useAppStore.getState().dailyPlans[dateKey]?.find((m) => m.slot === slot) ?? meal;
      return foodLogForServings(dateKey, now, servingsOf(trackingEntry));
    });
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
          onClick={(e) => keepInPlace(e.currentTarget, open)}
          aria-expanded={described ? undefined : expanded}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          {recipeImageUrl(recipe) && (
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-100">
              <RecipeImage recipe={recipe} fill />
            </div>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {SLOT_LABELS[slot]}
              {isLeftoverMeal(meal) && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-amber-900">
                  {LEFTOVER_LABEL}
                </span>
              )}
              {upNext && !trackingEntry && (
                <span className="rounded-full bg-[#2563EB]/10 px-1.5 py-0.5 text-[10px] font-bold normal-case tracking-normal text-[#2563EB]">
                  Up next
                </span>
              )}
              {trackingEntry && trackingEntry.status !== "all" && (
                <span className="min-w-0 break-words text-[10px] font-semibold normal-case tracking-normal text-slate-500">
                  {trackingLabel(trackingEntry)}
                </span>
              )}
            </span>
            <span
              className={`mt-0.5 block break-words text-sm font-bold leading-snug ${
                skipped ? "text-slate-400 line-through" : "text-slate-900"
              }`}
            >
              {mealDisplayName(meal)}
            </span>
            {trackingEntry?.status === "custom" && <MealParts foods={trackingEntry.foods} />}
            {freezer && <span className="mt-0.5 block text-xs font-medium text-sky-800">{FREEZE_NOTE}</span>}
            <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
              {noNutrition ? "No calories found." : `${kcal} kcal · ${protein}g protein`}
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

      <MealLines entries={mealLines} onRemove={onRemoveLine} canRemove={isOwnLog} />
      {described && trackingEntry && !noNutrition && (
        <div className="border-t border-slate-100 px-3 py-1">
          <SaveMealButton entry={trackingEntry} title={loggedTitle(trackingEntry, meal)} slot={slot} />
        </div>
      )}

      {(actions.ateIt || actions.swap || actions.dislike || noNutrition || skipped) && (
        <div className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 py-1.5">
          {actions.ateIt && (
            <button type="button" onClick={() => onLog(foodLogForServings(dateKey, meal, 1))} className={actionButton}>
              Ate it
            </button>
          )}
          {actions.skip && (
            <button type="button" onClick={() => onLog(foodLogForServings(dateKey, meal, 0))} className={actionButton}>
              Skip
            </button>
          )}
          {skipped && (
            <button type="button" onClick={() => onLog(null)} className={actionButton}>
              Undo skip
            </button>
          )}
          {actions.swap && (
            <button type="button" onClick={() => setSwapOpen(true)} className={actionButton}>
              Swap
            </button>
          )}
          {noNutrition && (
            <button type="button" onClick={() => setSwapOpen(true)} className={actionButton}>
              Fix it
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

      {expanded && (
        <div className="border-t border-slate-100 px-3 pb-3 pt-2">
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-slate-600">
            {!noNutrition && (
              <span>
                Calories <span className="font-semibold text-slate-800">{kcal}</span>
              </span>
            )}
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
              {checked && trackingEntry ? `You ate ${formatServings(servingsOf(trackingEntry))}. Change` : "Adjust"}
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
                changeRecipe(() => setMealBeverage(dateKey, slot, e.target.value as BeverageId))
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
          {!isEatenInstead(recipe) && !meal.pickedSnack && (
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
                  changeRecipe(() => setMealVariation(dateKey, slot, id));
                }}
                carbVariationId={carbVariationId}
                onCarbVariationChange={(id) => {
                  setCarbVariationId(id);
                  changeRecipe(() => setMealCarbVariation(dateKey, slot, id));
                }}
                fatVariationId={fatVariationId}
                onFatVariationChange={(id) => {
                  setFatVariationId(id);
                  changeRecipe(() => setMealFatVariation(dateKey, slot, id));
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
            swapLabel={
              trackingEntry
                ? { label: "Change what you ate", hint: "Describe it, search or scan" }
                : { label: "Swap", hint: actions.pickRecipe ? "Describe what you're having, or pick a recipe" : "Describe what you're having" }
            }
            onSwap={() => setSwapOpen(true)}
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
          onChoose={(servings) => (checked && onEdit ? onEdit(() => foodLogForServings(dateKey, meal, servings)) : onLog(foodLogForServings(dateKey, meal, servings)))}
          onClose={() => setAdjustOpen(false)}
        />
      )}
      {editOpen &&
        trackingEntry &&
        onEdit &&
        createPortal(
          <EatenMealSheet
            entry={trackingEntry}
            title={loggedTitle(trackingEntry, meal)}
            also={mealLines}
            dateKey={dateKey}
            slot={slot}
            onSave={(entry, also) => onEdit(() => entry, also)}
            onClose={() => setEditOpen(false)}
          />,
          document.body,
        )}
      {addOpen && createPortal(<AddToMealSheet dateKey={dateKey} slot={slot} onClose={() => setAddOpen(false)} />, document.body)}
      {swapOpen &&
        createPortal(
          <SwapMealSheet
            meal={meal}
            dateKey={dateKey}
            excludeRecipeIds={
              new Set((dayMeals ?? []).filter((m) => m.slot !== slot).map((m) => m.recipe.id))
            }
            logged={Boolean(trackingEntry)}
            onLog={onAteSomethingElse ?? onLog}
            onPick={actions.pickRecipe ? (recipeId) => replaceMealSlot(dateKey, slot, recipeId) : undefined}
            onClose={() => setSwapOpen(false)}
          />,
          document.body,
        )}
    </article>
  );
}

export function TodayLogMenu({
  mealName,
  onClose,
  onSkip,
  onAdjust,
  swapLabel,
  onSwap,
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
  swapLabel: { label: string; hint: string };
  onSwap: () => void;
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
            <h2 id="today-log-title" className="mt-0.5 break-words text-base font-bold text-slate-900">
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
          <LogAction label={swapLabel.label} hint={swapLabel.hint} onClick={() => run(onSwap)} />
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
