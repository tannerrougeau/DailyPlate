import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BudgetFriendlyTag } from "@/components/BudgetFriendlyTag";
import { isBudgetFriendly } from "@/utils/recipeFit";
import { createPortal } from "react-dom";
import {
  ChefHat,
  ChevronDown,
  GripVertical,
  Heart,
  Lock,
  MoreHorizontal,
  ThumbsDown,
} from "lucide-react";
import { MealActionsMenu } from "@/components/MealActionsMenu";
import { isEatenInstead, mealCardActions } from "@/utils/mealActions";
import { EatenMealSheet } from "@/components/EatenMealSheet";
import { AdjustServingsSheet } from "@/components/AdjustServingsSheet";
import { isDescribedLog, loggedTitle } from "@/utils/eatenMeal";
import { linesOfMeal } from "@/utils/mealLines";
import { foodLogForServings, formatServings, hasNoNutrition, loggedNutrition, servingsOf } from "@/utils/mealTracking";
import { AddToMealSheet } from "@/components/AddToMealSheet";
import { additionLabel } from "@/utils/freeAdditions";
import { daySizeText } from "@/components/DaySizeRow";
import { UndoToast } from "@/components/TodayMealRow";
import { SwapMealSheet } from "@/components/SwapMealSheet";
import { RecipeDetailsBody } from "@/components/RecipeDetailsBody";
import { shownMeal } from "@/utils/loggedDish";
import { recipeImageUrl } from "@/utils/recipeImage";
import { RecipeImage } from "@/components/RecipeImage";
import { SwipeableRow } from "@/components/SwipeableRow";
import type { BeverageId, CarbVariationId, FatVariationId, LoggedFood, MealSlotId, MealTrackingEntry, PlannedMeal } from "@/types";
import {
  BEVERAGES,
  beverageOptionLabel,
  mealMacrosWithBeverage,
  resolveBeverage,
} from "@/utils/beverages";
import { fitNotice, servingSummary, sideSuggestionFor } from "@/utils/mealPortions";
import { sideLabel } from "@/utils/mealSides";
import { useAppStore } from "@/store/useAppStore";
import { isMealLocked } from "@/utils/mealLocks";
import {
  countsFromOverride,
  formatHouseholdServesLine,
  householdMultiplierFor,
} from "@/utils/household";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import {
  effectiveCarbVariationId,
  effectiveFatVariationId,
  effectiveVariationId,
  mealDisplayName,
} from "@/utils/recipeDisplay";
import { MealMacroLine } from "@/components/MealMacroLine";
import { useDisplayPrefs } from "@/hooks/useDisplayPrefs";
import { trackingBadgeClass, trackingLabel } from "@/utils/mealTracking";
import { variationIsMealPrep } from "@/utils/mealPrep";
import { isLowComplexityLeftover, isMealPrepBatchBadge } from "@/utils/mealPrepDisplay";
import { FREEZE_NOTE, isFreezerPortion, isLeftoverMeal, LEFTOVER_LABEL } from "@/utils/leftovers";
import { fromDateKey } from "@/utils/date";
import { openMeals, skipOfferText } from "@/utils/dayOffers";
import { mealsForDateKey } from "@/utils/mealTracking";
import { RebalanceOffer } from "@/components/DayBalanceNotes";

import { SLOT_LABELS } from "@/utils/planningPrefs";
import { keepInPlace } from "@/utils/scrollAnchor";

const slotLabel = SLOT_LABELS;

function tagLine(recipe: PlannedMeal["recipe"]) {
  const extra = recipe.tags[0]?.replace(/_/g, " ") ?? "balanced";
  return `${recipe.cuisine} · ${extra}`;
}

export function MealCard({
  meal,
  dateKey,
  onMealPrep,
  draggable = false,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  trackingEntry,
  onTrackTap,
  onAddNote,
  dayMeals,
  inlineDetailsDropdown = false,
  showEatenSkip = false,
  onEaten,
  onSkip,
}: {
  meal: PlannedMeal;
  dateKey?: string;
  onMealPrep?: (recipe: PlannedMeal["recipe"], variationId?: string) => void;
  draggable?: boolean;
  isDragOver?: boolean;
  onDragStart?: (event: React.DragEvent) => void;
  onDragOver?: (event: React.DragEvent) => void;
  onDragLeave?: (event: React.DragEvent) => void;
  onDrop?: (event: React.DragEvent) => void;
  onDragEnd?: (event: React.DragEvent) => void;
  trackingEntry?: MealTrackingEntry;
  onTrackTap?: () => void;
  onAddNote?: () => void;
  dayMeals?: PlannedMeal[];
  inlineDetailsDropdown?: boolean;
  showEatenSkip?: boolean;
  onEaten?: () => void;
  onSkip?: () => void;
}) {
  const { recipe, slot } = meal;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sizeUndo, setSizeUndo] = useState<{ message: string; undo: () => void } | null>(null);
  const setMealDaySize = useAppStore((s) => s.setMealDaySize);
  const moveLeftover = useAppStore((s) => s.moveLeftover);
  // S10: a manual meal-prep portion more than 4 days after cooking.
  const freezer = useAppStore((s) => isFreezerPortion(meal, dateKey ?? s.todayDateKey, s.dailyPlans));
  const restoreDailyPlans = useAppStore((s) => s.restoreDailyPlans);
  useEffect(() => {
    if (!sizeUndo) return;
    const t = window.setTimeout(() => setSizeUndo(null), 8000);
    return () => window.clearTimeout(t);
  }, [sizeUndo]);
  const [swapOpen, setSwapOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const editEatenMeal = useAppStore((s) => s.editEatenMeal);
  const dayLogs = useAppStore((s) => s.snackLogs[dateKey ?? s.todayDateKey]);
  const setMealTracking = useAppStore((s) => s.setMealTracking);
  const ateSomethingElse = useAppStore((s) => s.ateSomethingElse);
  const logMealLines = useAppStore((s) => s.logMealLines);
  const restoreDay = useAppStore((s) => s.restoreDay);
  const restoreSkippedBatch = useAppStore((s) => s.restoreSkippedBatch);
  const setRebalance = useAppStore((s) => s.setRebalance);
  /** D10: the offer to move a skipped meal's calories; gone once answered. */
  const [skipOffer, setSkipOffer] = useState<string | null>(null);
  const storedEntry = useAppStore((s) => (dateKey ? s.mealTracking[dateKey]?.[meal.slot] : undefined));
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

  useOverlayBack(detailsOpen, () => setDetailsOpen(false));

  const favoriteIds = useAppStore((s) => s.favoriteIds);
  const dislikedIds = useAppStore((s) => s.dislikedIds);
  const userProfile = useAppStore((s) => s.userProfile);
  const targets = useAppStore((s) => s.targets);
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  const todayHouseholdOverride = useAppStore((s) => s.todayHouseholdOverride);
  const lockedDays = useAppStore((s) => s.lockedDays);
  const lockedMeals = useAppStore((s) => s.lockedMeals);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleDislike = useAppStore((s) => s.toggleDislike);
  const toggleMealLock = useAppStore((s) => s.toggleMealLock);
  const regenerateSlot = useAppStore((s) => s.regenerateSlot);
  const replaceMealSlot = useAppStore((s) => s.replaceMealSlot);
  const removeMealSlot = useAppStore((s) => s.removeMealSlot);
  const setMealVariation = useAppStore((s) => s.setMealVariation);
  const setMealCarbVariation = useAppStore((s) => s.setMealCarbVariation);
  const setMealFatVariation = useAppStore((s) => s.setMealFatVariation);
  const setMealBeverage = useAppStore((s) => s.setMealBeverage);
  const keepMeal = useAppStore((s) => s.keepMeal);
  const addMealSides = useAppStore((s) => s.addMealSides);

  const effectiveDateKey = dateKey ?? todayDateKey;
  const dayLocked = lockedDays.includes(effectiveDateKey);
  const mealLocked = isMealLocked(lockedMeals, effectiveDateKey, slot);
  const actionsDisabled = mealLocked || dayLocked;
  const canDrag = draggable && !actionsDisabled;

  const excludeRecipeIds = useMemo(
    () => new Set((dayMeals ?? []).filter((m) => m.slot !== slot).map((m) => m.recipe.id)),
    [dayMeals, slot],
  );

  const householdCounts =
    effectiveDateKey === todayDateKey
      ? countsFromOverride(todayHouseholdOverride, todayDateKey)
      : null;
  const householdMult = householdMultiplierFor(userProfile, householdCounts);

  const loggedEntry = trackingEntry ?? storedEntry;
  /** B6: separate foods that make a sandwich show as one meal. Past days stay as they were logged (D8). */
  const shown = shownMeal(meal, loggedEntry, linesOfMeal(dayLogs, slot), effectiveDateKey < todayDateKey);
  // An eaten meal shows what was logged, not the plan (L1).
  const loggedMacros = loggedNutrition(meal, shown.entry);
  const macros = loggedMacros ?? mealMacrosWithBeverage(meal);
  const noNutrition = loggedMacros != null && hasNoNutrition(loggedMacros);
  const serving = servingSummary(meal, householdMult);
  const notice = fitNotice(meal);
  const side = notice ? sideSuggestionFor(meal) : null;
  const fav = favoriteIds.includes(recipe.id);
  const dislike = dislikedIds.includes(recipe.id);
  const kcal = Math.round(macros.calories);
  const protein = Math.round(macros.protein);
  const carbs = Math.round(macros.carbs);
  const fat = Math.round(macros.fat);
  const fiber = Math.round(macros.fiber ?? 0);
  const servingLine = formatHouseholdServesLine(userProfile, householdCounts);
  const actions = mealCardActions({
    isToday: effectiveDateKey === todayDateKey,
    isPast: effectiveDateKey < todayDateKey,
    logged: Boolean(loggedEntry),
    locked: actionsDisabled,
    eatenInstead: isEatenInstead(recipe),
  });

  function handleAteIt() {
    const previous = loggedEntry ?? null;
    setMealTracking(effectiveDateKey, slot, foodLogForServings(effectiveDateKey, meal, 1));
    setSizeUndo({ message: "Marked eaten", undo: () => setMealTracking(effectiveDateKey, slot, previous) });
  }

  const eatenToday = loggedEntry != null && loggedEntry.status !== "skipped" && effectiveDateKey === todayDateKey;
  const described = isDescribedLog(loggedEntry, meal);
  /** L11: change what was logged for this meal, with an undo. Past days never change (D8). */
  function editEaten(change: () => MealTrackingEntry, also?: MealTrackingEntry[]) {
    const undo = editEatenMeal(effectiveDateKey, slot, change, also);
    if (undo) setSizeUndo({ message: "Updated what you ate", undo });
  }
  /** Changes to the recipe of a meal eaten today change its log too. */
  function changeRecipe(change: () => void) {
    if (!eatenToday || described || !loggedEntry) {
      change();
      return;
    }
    editEaten(() => {
      change();
      const now = useAppStore.getState().dailyPlans[effectiveDateKey]?.find((m) => m.slot === slot) ?? meal;
      return foodLogForServings(effectiveDateKey, now, servingsOf(loggedEntry));
    });
  }

  /** D10: skipped for today, with an undo; its calories move only with a Yes. */
  function handleSkip() {
    const previous = loggedEntry ?? null;
    if (previous?.status === "skipped") {
      setMealTracking(effectiveDateKey, slot, null);
      setSkipOffer(null);
      return;
    }
    setMealTracking(effectiveDateKey, slot, foodLogForServings(effectiveDateKey, meal, 0));
    // G3: a skipped cook day isn't cooked, so the leftover days get their regular meals back.
    const batch = meal.mealPrep && !isLeftoverMeal(meal) ? restoreSkippedBatch(effectiveDateKey, slot) : null;
    const s = useAppStore.getState();
    const day = mealsForDateKey(effectiveDateKey, s.dailyPlans, s.plannedMeals, s.todayDateKey);
    setSkipOffer(skipOfferText(meal, openMeals(day, s.mealTracking[effectiveDateKey], s.lockedMeals, effectiveDateKey)));
    setSizeUndo({
      message: "Skipped",
      undo: () => {
        setMealTracking(effectiveDateKey, slot, previous);
        if (batch) restoreDailyPlans(batch.before);
        setSkipOffer(null);
      },
    });
  }

  /** Swap → "Describe what you're having": logged in this meal's place, and the rest of today re-sizes. */
  function handleDescribed(entry: MealTrackingEntry, also: MealTrackingEntry[] = []) {
    const previous = ateSomethingElse(effectiveDateKey, slot, entry);
    if (!previous) return;
    const undoLines = logMealLines(effectiveDateKey, slot, also);
    setSizeUndo({
      message: `Logged ${[entry, ...also].map((e) => e.note?.trim() || "something else").join(" and ")} instead. The rest of today now fits`,
      undo: () => {
        restoreDay(effectiveDateKey, previous.meals, previous.tracking);
        undoLines();
      },
    });
  }

  /** Q3: dislike this recipe; the store takes it off today (if not eaten) and future days, with Undo. */
  function handleDislike() {
    toggleDislike(recipe.id);
  }

  function handleVariationChange(nextVariationId: string) {
    setVariationId(nextVariationId);
    changeRecipe(() => setMealVariation(effectiveDateKey, slot, nextVariationId));
  }

  function handleCarbVariationChange(nextCarbId: CarbVariationId) {
    setCarbVariationId(nextCarbId);
    changeRecipe(() => setMealCarbVariation(effectiveDateKey, slot, nextCarbId));
  }

  function handleFatVariationChange(nextFatId: FatVariationId) {
    setFatVariationId(nextFatId);
    changeRecipe(() => setMealFatVariation(effectiveDateKey, slot, nextFatId));
  }

  function handleRemove() {
    if (actionsDisabled) return;
    removeMealSlot(effectiveDateKey, slot);
  }

  const mainContent = (
    <>
      {recipeImageUrl(recipe) && (
        <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden bg-slate-100 sm:h-[96px] sm:w-[96px]">
          <RecipeImage recipe={recipe} fill priority />
        </div>
      )}
      <MealCardMainContent
        freezer={freezer}
        meal={shown.meal}
        recipe={recipe}
        slot={slot}
        mealLocked={mealLocked}
        kcal={kcal}
        protein={protein}
        carbs={carbs}
        fat={fat}
        fiber={fiber}
        noNutrition={noNutrition}
        onFix={effectiveDateKey === todayDateKey ? () => setSwapOpen(true) : undefined}
        servingLine={servingLine}
        portionLine={serving?.text ?? null}
        sidesLine={
          [
            meal.sides?.length ? `With ${meal.sides.map(sideLabel).join(" + ")}` : null,
            meal.additions?.length ? `Added ${meal.additions.map(additionLabel).join(" + ")}` : null,
            meal.daySize ? `${daySizeText(meal.daySize)} size this day` : null,
          ]
            .filter(Boolean)
            .join(" · ") || null
        }
        onPortionTap={() => setDetailsOpen(true)}
        beverageId={resolveBeverage(meal.beverageId).id}
        onBeverageChange={(id) => changeRecipe(() => setMealBeverage(effectiveDateKey, slot, id))}
        trackingEntry={trackingEntry && shown.entry}
        showEatenSkip={showEatenSkip}
        onEaten={onEaten}
        onSkip={onSkip}
      />
    </>
  );

  const swipeableMain = onTrackTap && !showEatenSkip ? (
    <button
      type="button"
      onClick={onTrackTap}
      className="flex min-w-0 flex-1 gap-0 text-left"
      aria-label={`Log ${mealDisplayName(meal)}`}
    >
      {mainContent}
    </button>
  ) : (
    <div className="flex min-w-0 flex-1 gap-0">{mainContent}</div>
  );

  const actionButtons = (
    <div className="relative z-10 flex shrink-0 flex-col items-center gap-0 px-1 py-2.5">
      <QuickAction
        label={fav ? "Remove from favorites" : "Favorite"}
        onClick={() => toggleFavorite(recipe.id)}
        active={fav}
        activeClass="text-red-500"
      >
        <Heart className={`h-[18px] w-[18px] ${fav ? "fill-current" : ""}`} />
      </QuickAction>
      <QuickAction
        label={dislike ? "Remove dislike" : "Dislike"}
        onClick={() => toggleDislike(recipe.id)}
        active={dislike}
        activeClass="text-slate-700"
      >
        <ThumbsDown className={`h-[18px] w-[18px] ${dislike ? "fill-current" : ""}`} />
      </QuickAction>
      <button
        type="button"
        aria-label="More actions"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-50 hover:text-slate-600"
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>
    </div>
  );

  const cardBody = (
    <div className="flex gap-0 rounded-2xl">
      {canDrag && (
        <button
          type="button"
          aria-label="Drag to reorder meal"
          draggable
          onDragStart={(event) => {
            event.stopPropagation();
            onDragStart?.(event);
          }}
          onDragEnd={onDragEnd}
          className="relative z-10 flex w-6 shrink-0 cursor-grab items-center justify-center border-r border-slate-100 bg-slate-50/80 text-slate-400 active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}

      {actionsDisabled ? (
        <>
          {swipeableMain}
          {actionButtons}
        </>
      ) : (
        <>
          <SwipeableRow
            disabled={actionsDisabled}
            onSwipeLeft={() => regenerateSlot(slot, dateKey)}
            onSwipeRight={() => regenerateSlot(slot, dateKey)}
            leftLabel="New meal"
            rightLabel="Swap"
            roundedClassName="min-w-0 flex-1 rounded-none"
          >
            {swipeableMain}
          </SwipeableRow>
          {actionButtons}
        </>
      )}
    </div>
  );

  return (
    <>
      <article
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`rounded-2xl border bg-white shadow-sm transition-all duration-300 ${
          isDragOver ? "border-primary ring-2 ring-primary/20" : ""
        } ${
          trackingEntry
            ? "border-emerald-200/80 ring-1 ring-emerald-100"
            : mealLocked
              ? "border-amber-300/90 ring-1 ring-amber-200/80"
              : onTrackTap
                ? "border-slate-200/80 hover:border-primary/30 hover:shadow-md"
                : "border-slate-200/80"
        }`}
      >
        {cardBody}

        {notice && !actionsDisabled && (
          <div className="flex flex-wrap items-center gap-2 border-t border-amber-100 bg-amber-50/60 px-4 py-2.5">
            <p className="min-w-0 flex-1 text-xs font-medium text-amber-950">{notice}</p>
            {side && (
              <button
                type="button"
                onClick={() => addMealSides(effectiveDateKey, slot, side.sides)}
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
              onClick={() => keepMeal(effectiveDateKey, slot)}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-amber-900"
            >
              Keep
            </button>
          </div>
        )}

        {inlineDetailsDropdown && (
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={`meal-details-${slot}`}
            onClick={(e) => (described && eatenToday ? setEditOpen(true) : keepInPlace(e.currentTarget, () => setDetailsOpen((open) => !open)))}
            className="flex min-h-[44px] w-full items-center justify-between border-t border-slate-100 px-4 py-2.5 text-left text-sm font-semibold text-primary transition-colors hover:bg-slate-50/80"
          >
            <span>{described ? "What you ate" : "Recipe/Prep details"}</span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-primary transition-transform duration-200 ${
                detailsOpen ? "rotate-180" : ""
              }`}
              aria-hidden
            />
          </button>
        )}

        {detailsOpen && described && <LoggedFoods foods={shown.entry?.foods} />}
        {detailsOpen && !described && (
          <div
            id={`meal-details-${slot}`}
            className="border-t border-slate-100 px-4 py-3"
          >
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              {eatenToday && loggedEntry && (
                <button type="button" onClick={() => setAdjustOpen(true)} className="min-h-[40px] text-sm font-semibold text-[#2563EB]">
                  You ate {formatServings(servingsOf(loggedEntry))}. Change
                </button>
              )}
              <p className="leading-relaxed">
                Prep {recipe.prepMinutes} min · Cook {recipe.cookMinutes} min
              </p>
              <RecipeDetailsBody
                recipe={recipe}
                variationId={variationId}
                onVariationChange={handleVariationChange}
                carbVariationId={carbVariationId}
                onCarbVariationChange={handleCarbVariationChange}
                fatVariationId={fatVariationId}
                onFatVariationChange={handleFatVariationChange}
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
                dateKey={effectiveDateKey}
              />
            </div>
          </div>
        )}
      </article>

      {skipOffer && loggedEntry?.status === "skipped" && (
        <div className="mt-2">
          <RebalanceOffer
            text={skipOffer}
            yesLabel="Move them"
            onYes={() => {
              setRebalance(effectiveDateKey, { kind: "slot", slot }, true);
              setSkipOffer(null);
            }}
            onNo={() => setSkipOffer(null)}
          />
        </div>
      )}

      {addOpen &&
        createPortal(<AddToMealSheet dateKey={effectiveDateKey} slot={slot} onClose={() => setAddOpen(false)} />, document.body)}
      {menuOpen &&
        createPortal(
          <MealActionsMenu
            meal={meal}
            dateKey={effectiveDateKey}
            favorite={fav}
            mealLocked={mealLocked}
            dayLocked={dayLocked}
            actionsDisabled={actionsDisabled}
            onClose={() => setMenuOpen(false)}
            onSwap={actions.swap ? () => setSwapOpen(true) : undefined}
            swapHint={
              effectiveDateKey !== todayDateKey
                ? "Pick another recipe"
                : actions.pickRecipe
                  ? "Describe what you're having, or pick a recipe"
                  : "Describe what you're having"
            }
            onRegenerate={() => regenerateSlot(slot, dateKey)}
            onAteIt={actions.ateIt ? handleAteIt : undefined}
            onSkip={actions.skip || (loggedEntry?.status === "skipped" && effectiveDateKey === todayDateKey) ? handleSkip : undefined}
            skipped={loggedEntry?.status === "skipped"}
            onDislike={actions.dislike ? handleDislike : undefined}
            disliked={dislike}
            onRemove={handleRemove}
            onAddNote={onAddNote ?? onTrackTap}
            onToggleFavorite={() => toggleFavorite(recipe.id)}
            onToggleLock={() => toggleMealLock(effectiveDateKey, slot)}
            onMealPrep={
              onMealPrep && !isLeftoverMeal(meal) && variationIsMealPrep(recipe, variationId)
                ? () => onMealPrep(recipe, variationId)
                : undefined
            }
            onDetails={
              inlineDetailsDropdown ? undefined : () => (described && eatenToday ? setEditOpen(true) : setDetailsOpen(true))
            }
            onAddToMeal={actionsDisabled || mealLocked || trackingEntry || meal.kept ? undefined : () => setAddOpen(true)}
            moveTargets={
              // S10: a leftover not eaten yet can move within its fridge window.
              !actionsDisabled && !mealLocked && !trackingEntry && isLeftoverMeal(meal)
                ? useAppStore
                    .getState()
                    .leftoverMoveTargets(effectiveDateKey, slot)
                    .map((d) => ({ dateKey: d, label: fromDateKey(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) }))
                : undefined
            }
            onMoveLeftover={(to) => {
              const before = moveLeftover(effectiveDateKey, slot, to);
              if (!before) return;
              setSizeUndo({
                message: `Leftover moved to ${fromDateKey(to).toLocaleDateString(undefined, { weekday: "long" })}`,
                undo: () => restoreDailyPlans(before),
              });
            }}
            onDaySize={
              // Eaten, kept or locked meals (and past or locked days) keep their amounts.
              actionsDisabled || mealLocked || trackingEntry || meal.kept
                ? undefined
                : (size) => {
                    const previous = setMealDaySize(effectiveDateKey, slot, size);
                    if (previous === undefined || previous === size) return;
                    const name = mealDisplayName(meal);
                    setSizeUndo({
                      message: size ? `${name}: ${daySizeText(size)} size this day` : `${name}: normal size this day`,
                      undo: () => setMealDaySize(effectiveDateKey, slot, previous),
                    });
                  }
            }
          />,
          document.body,
        )}

      {sizeUndo &&
        createPortal(
          <UndoToast
            message={sizeUndo.message}
            onUndo={() => {
              sizeUndo.undo();
              setSizeUndo(null);
            }}
            onDismiss={() => setSizeUndo(null)}
          />,
          document.body,
        )}

      {editOpen &&
        loggedEntry &&
        createPortal(
          <EatenMealSheet
            entry={shown.entry!}
            title={loggedTitle(shown.entry!, shown.meal)}
            also={shown.lines}
            dateKey={effectiveDateKey}
            slot={slot}
            onSave={(entry, also) => editEaten(() => entry, also)}
            onClose={() => setEditOpen(false)}
          />,
          document.body,
        )}
      {adjustOpen &&
        loggedEntry &&
        createPortal(
          <AdjustServingsSheet
            title={mealDisplayName(meal)}
            servingGrams={serving?.grams ?? null}
            current={servingsOf(loggedEntry)}
            onChoose={(servings) => editEaten(() => foodLogForServings(effectiveDateKey, meal, servings))}
            onClose={() => setAdjustOpen(false)}
          />,
          document.body,
        )}
      {swapOpen &&
        createPortal(
          <SwapMealSheet
            meal={meal}
            dateKey={effectiveDateKey}
            excludeRecipeIds={excludeRecipeIds}
            logged={Boolean(loggedEntry)}
            onLog={effectiveDateKey === todayDateKey ? handleDescribed : undefined}
            onPick={actions.pickRecipe ? (recipeId) => replaceMealSlot(effectiveDateKey, slot, recipeId) : undefined}
            onClose={() => setSwapOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}

/** What was eaten, on a day that no longer changes (D8). */
function LoggedFoods({ foods }: { foods: LoggedFood[] | undefined }) {
  if (!foods?.length) return <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">Its foods weren&apos;t saved with this log.</p>;
  return (
    <ul aria-label="What you ate" className="border-t border-slate-100 px-4 py-3 text-sm text-slate-700">
      {foods.map((f, i) => (
        <li key={i} className="py-0.5">
          {f.name}
          <span className="text-xs tabular-nums text-slate-500">
            {" "}
            · {Math.round(f.amount * 100) / 100} {f.unit}
            {f.calories != null && ` · ${Math.round(f.calories)} kcal`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function MealCardMainContent({
  freezer,
  meal,
  recipe,
  slot,
  mealLocked,
  kcal,
  protein,
  carbs,
  fat,
  fiber,
  noNutrition,
  onFix,
  servingLine,
  portionLine,
  sidesLine,
  onPortionTap,
  beverageId,
  onBeverageChange,
  trackingEntry,
  showEatenSkip,
  onEaten,
  onSkip,
}: {
  freezer?: boolean;
  meal: PlannedMeal;
  recipe: PlannedMeal["recipe"];
  slot: PlannedMeal["slot"];
  mealLocked: boolean;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  /** Logged as eaten without any nutrition. */
  noNutrition?: boolean;
  /** Today only: past days never change (D8). */
  onFix?: () => void;
  servingLine: string | null;
  portionLine: string | null;
  sidesLine: string | null;
  onPortionTap: () => void;
  beverageId: BeverageId;
  onBeverageChange: (id: BeverageId) => void;
  trackingEntry?: MealTrackingEntry;
  showEatenSkip?: boolean;
  onEaten?: () => void;
  onSkip?: () => void;
}) {
  const display = useDisplayPrefs();
  return (
    <div className="min-w-0 flex-1 px-3 py-3">
      <p className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        {slotLabel[slot]}
        {mealLocked && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-amber-900">
            <Lock className="h-2.5 w-2.5" aria-hidden />
            Locked
          </span>
        )}
        {(isLowComplexityLeftover(meal) || (isLeftoverMeal(meal) && meal.mealPrep?.source !== "low_complexity")) && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-amber-900">
            {LEFTOVER_LABEL}
          </span>
        )}
        {isMealPrepBatchBadge(meal) && meal.mealPrep && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-violet-900">
            <ChefHat className="h-2.5 w-2.5" aria-hidden />
            Prep {meal.mealPrep.portionIndex}/{meal.mealPrep.portionsCooked}
          </span>
        )}
        {trackingEntry && !showEatenSkip && (
          <span
            className={`inline-flex max-w-full items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal ring-1 ${trackingBadgeClass(trackingEntry.status)}`}
          >
            {trackingLabel(trackingEntry)}
          </span>
        )}
      </p>
      <h3
        className={`mt-1 break-words text-[15px] font-bold leading-snug [overflow-wrap:anywhere] transition-colors duration-300 ${
          trackingEntry?.status === "skipped" ? "text-slate-400 line-through" : "text-slate-900"
        }`}
      >
        {mealDisplayName(meal)}
      </h3>
      {freezer && <p className="mt-0.5 text-xs font-medium text-sky-800">{FREEZE_NOTE}</p>}
      <p className="mt-0.5 line-clamp-1 text-xs capitalize text-slate-400">
        {tagLine(recipe)}
        {isBudgetFriendly(recipe, effectiveVariationId(meal)) && <BudgetFriendlyTag />}
      </p>
      {noNutrition ? (
        <p className="text-xs font-semibold text-slate-800">
          No calories found.{" "}
          {onFix && (
            <button type="button" onClick={onFix} className="min-h-[36px] text-[#2563EB]">
              Fix it
            </button>
          )}
        </p>
      ) : (
        <MealMacroLine
          compact
          kcal={kcal}
          protein={protein}
          carbs={carbs}
          fat={fat}
          fiber={fiber}
          showCarbsFat={display.cardMacros}
          showFiber={display.cardFiber}
        />
      )}
      {portionLine && display.servingLine && (
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onPortionTap();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onPortionTap();
            }
          }}
          className="mt-1 block cursor-pointer text-[11px] font-semibold leading-snug text-slate-700 underline decoration-slate-300 underline-offset-2"
        >
          {portionLine}
        </span>
      )}
      {sidesLine && (
        <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-600">{sidesLine}</p>
      )}
      {servingLine && (
        <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-500">{servingLine}</p>
      )}
      {display.drinkPicker && (
      <label className="mt-1.5 flex min-w-0 items-center gap-1 text-[11px] leading-snug text-slate-600">
        <span className="shrink-0 font-medium text-slate-500">Drink:</span>
        <select
          value={beverageId}
          aria-label="Drink"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation();
            onBeverageChange(e.target.value as BeverageId);
          }}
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
      {showEatenSkip && (
        <div className="mt-2.5 flex gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEaten?.();
            }}
            className={`min-h-[36px] flex-1 rounded-lg border text-xs font-semibold ${
              trackingEntry?.status === "all"
                ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            Eaten
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSkip?.();
            }}
            className={`min-h-[36px] flex-1 rounded-lg border text-xs font-semibold ${
              trackingEntry?.status === "skipped"
                ? "border-slate-400 bg-slate-100 text-slate-700"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            Skip
          </button>
        </div>
      )}
    </div>
  );
}

function QuickAction({
  children,
  label,
  onClick,
  active,
  activeClass = "text-primary",
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  activeClass?: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-slate-50 ${
        active ? activeClass : "text-slate-400"
      }`}
    >
      {children}
    </button>
  );
}

export type MealDragPayload = {
  dateKey: string;
  slot: MealSlotId;
};

export function parseMealDragPayload(data: string): MealDragPayload | null {
  try {
    const parsed = JSON.parse(data) as MealDragPayload;
    if (parsed.dateKey && parsed.slot) return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

export function mealDragPayload(dateKey: string, slot: MealSlotId): string {
  return JSON.stringify({ dateKey, slot });
}
