import { MealParts } from "@/components/MealParts";
import { useEffect, useRef, useState } from "react";
import { AddMealSheet } from "@/components/AddMealSheet";
import { extraPortionsText, isLeftoverMeal, leftoverOffer } from "@/utils/leftovers";
import { isBoughtMeal } from "@/utils/boughtMeals";
import { Plus, X } from "lucide-react";
import { AddSnackSheet } from "@/components/AddSnackSheet";
import { MealPrepSheet } from "@/components/MealPrepSheet";
import type { MealSlotId, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import { FeedbackCheckInButton } from "@/components/FeedbackCheckIn";
import { CheckInSheet } from "@/components/CheckInSheet";
import { PersonalizeTopicSheet } from "@/components/PersonalizeTopicSheet";
import type { PersonalizeTopic } from "@/utils/personalizeTopics";
import { SettingsSheet } from "@/components/SettingsSheet";
import { TodayHeader } from "@/components/TodayHeader";
import { TodayHouseholdSheet } from "@/components/TodayHouseholdSheet";
import { TodayMealRow, UndoToast } from "@/components/TodayMealRow";
import { DayDetailsSheet } from "@/components/DayDetailsSheet";
import { findRecipe } from "@/recipes/recipePool";
import { dayDetails } from "@/utils/dayNutrients";
import { TodayProgressCard } from "@/components/TodayProgressCard";
import { TodayMessage } from "@/components/TodayMessage";
import { isMessageClosed } from "@/utils/closedMessages";
import { previewRebalance, useAppStore } from "@/store/useAppStore";
import { mealMacrosWithBeverage } from "@/utils/beverages";
import { slotsForMealsPerDay } from "@/utils/generateDayPlan";
import {
  freedShareNote,
  mealAboveCeiling,
  mealSetupKey,
  mealShareNote,
  shouldAskMealCeiling,
  slotName,
  splitPrefs,
} from "@/utils/mealTargets";
import { calorieFloorApplies } from "@/utils/tdee";
import { dayGap, openMeals, rebalanceOffer, skipOfferText, slotList } from "@/utils/dayOffers";
import {
  MealCeilingNotice,
  RebalanceOffer,
  calorieFloorText,
} from "@/components/DayBalanceNotes";
import { OtherDay } from "@/components/OtherDay";
import { fromDateKey, stepDay } from "@/utils/date";
import {
  countsFromOverride,
  formatHouseholdChip,
  resolveHouseholdCounts,
  householdMultiplierFor,
} from "@/utils/household";
import { MealLines } from "@/components/MealLines";
import { shownDay, shownExtra } from "@/utils/loggedDish";
import { SaveMealButton } from "@/components/SaveMealButton";
import { EatenMealSheet } from "@/components/EatenMealSheet";
import { loggedTitle } from "@/utils/eatenMeal";
import { mealDisplayName } from "@/utils/recipeDisplay";
import { linesOfMeal, logsOutsideMeals } from "@/utils/mealLines";
import { mealsForDateKey, sumTrackedMacros, trackingLabel } from "@/utils/mealTracking";
import { remainingToday } from "@/utils/snackItems";
import { QuestionCard } from "@/components/QuestionCard";
import { useDisplayPrefs } from "@/hooks/useDisplayPrefs";
import { canAskOnOpen, MAX_ON_OPEN, nextQuestions, questionsAllowed, type Question } from "@/utils/questionQueue";
import { REGENERATE_TODAY } from "@/utils/confirmWords";

const fallbackOrder: MealSlotId[] = ["breakfast", "lunch", "dinner", "snack", "snack_2", "snack_3"];

function isRecentCheckIn(iso?: string | null, days = 14): boolean {
  if (!iso) return false;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return false;
  return Date.now() - then < days * 24 * 60 * 60 * 1000;
}

type UndoState = {
  message: string;
  undo: () => void;
};

/** D7 / D10: an open offer to re-balance today after a log, or around a skipped meal. */
type Offer =
  /** Its text is worked out as it's shown, from what would really change (P8). */
  | { kind: "day" }
  | { kind: "slot"; slot: MealSlotId; text: string }
  /** S10 (b): "Made the whole recipe?" */
  | { kind: "leftovers"; slot: MealSlotId; portionsCooked: number; text: string };


export function TodayScreen() {
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettingsOnStart = useAppStore((s) => s.openSettingsOnStart);
  const consumeOpenSettingsRequest = useAppStore((s) => s.consumeOpenSettingsRequest);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [mealPrep, setMealPrep] = useState<{ recipe: Recipe; variationId?: string } | null>(
    null,
  );
  const [snackOpen, setSnackOpen] = useState(false);
  const [addMealOpen, setAddMealOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const [topicOpen, setTopicOpen] = useState<PersonalizeTopic | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const display = useDisplayPrefs();
  const recordUsage = useAppStore((s) => s.recordUsage);
  const refreshQuestions = useAppStore((s) => s.refreshQuestions);
  const answerQuestion = useAppStore((s) => s.answerQuestion);
  const restoreCheckpoint = useAppStore((s) => s.restoreCheckpoint);
  const [householdSheetOpen, setHouseholdSheetOpen] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [expandedSlot, setExpandedSlot] = useState<MealSlotId | "init" | null>("init");
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const placeBatchLeftovers = useAppStore((s) => s.placeBatchLeftovers);
  const restoreSkippedBatch = useAppStore((s) => s.restoreSkippedBatch);
  const acceptLeftoverOffer = useAppStore((s) => s.acceptLeftoverOffer);
  const declineLeftoverOffer = useAppStore((s) => s.declineLeftoverOffer);
  const restoreDailyPlans = useAppStore((s) => s.restoreDailyPlans);
  const undoTimer = useRef<number | null>(null);

  const targets = useAppStore((s) => s.targets);
  const plannedMeals = useAppStore((s) => s.plannedMeals);
  const dailyPlans = useAppStore((s) => s.dailyPlans);
  const slotSourceOverrides = useAppStore((s) => s.slotSourceOverrides);
  const mealTracking = useAppStore((s) => s.mealTracking);
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  // D12: one-time note when the app planned today by itself.
  const showAutoPlanNote = useAppStore((s) => s.autoPlannedDateKey === s.todayDateKey && !s.autoPlanNoteSeen);
  const dismissAutoPlanNote = useAppStore((s) => s.dismissAutoPlanNote);
  const userProfile = useAppStore((s) => s.userProfile);
  const todayHouseholdOverride = useAppStore((s) => s.todayHouseholdOverride);
  const setTodayHouseholdOverride = useAppStore((s) => s.setTodayHouseholdOverride);
  const regenerateToday = useAppStore((s) => s.regenerateToday);
  const restoreDay = useAppStore((s) => s.restoreDay);
  const ateSomethingElse = useAppStore((s) => s.ateSomethingElse);
  const setMealTracking = useAppStore((s) => s.setMealTracking);
  const snackLogs = useAppStore((s) => s.snackLogs);
  const addSnackLog = useAppStore((s) => s.addSnackLog);
  const removeSnackLog = useAppStore((s) => s.removeSnackLog);
  const logMealLines = useAppStore((s) => s.logMealLines);
  const editEatenMeal = useAppStore((s) => s.editEatenMeal);
  const editExtraMeal = useAppStore((s) => s.editExtraMeal);
  /** L11: the extra meal that's open. */
  const [openExtra, setOpenExtra] = useState<MealTrackingEntry | null>(null);
  const todayNoteDismissed = useAppStore((s) => s.dismissedUsageNotes.today);
  const dismissUsageNote = useAppStore((s) => s.dismissUsageNote);
  const lockedMeals = useAppStore((s) => s.lockedMeals);
  const setRebalance = useAppStore((s) => s.setRebalance);
  const setDeclineFreedShare = useAppStore((s) => s.setDeclineFreedShare);
  const setMealCeiling = useAppStore((s) => s.setMealCeiling);
  const undoMealCeiling = useAppStore((s) => s.undoMealCeiling);
  const floorNoteDismissed = useAppStore((s) => s.dismissedUsageNotes.calorieFloor === true);
  const personalizationInsight = useAppStore((s) => s.personalizationInsight);
  const closedMessages = useAppStore((s) => s.closedMessages);
  const closeMessage = useAppStore((s) => s.closeMessage);
  // Q7: closed with ✕ in the last week.
  const open = (key: string) => !isMessageClosed(closedMessages, key);

  const profileSlots = userProfile ? slotsForMealsPerDay(userProfile) : [];
  const prefs = userProfile ? splitPrefs(userProfile, profileSlots) : null;
  // D4: where freed calories went, with Decline; a Large-only setup keeps the plain note.
  // D2: with the user's own split, these notes about Light/Large and skipped meals don't apply.
  // Calories only go to meals still to come, never to one already logged.
  const loggedSlots = Object.keys(mealTracking[todayDateKey] ?? {}) as MealSlotId[];
  const freedNote = prefs && !prefs.custom
    ? freedShareNote(profileSlots, prefs.sizes, targets.calories, prefs.declineFreed, prefs.pattern, loggedSlots)
    : null;
  const shareNote = prefs && !prefs.custom && !freedNote ? mealShareNote(profileSlots, prefs.sizes, loggedSlots) : null;
  // A different meal setup is a different message, so its note isn't hidden by an older ✕.
  const setupKey = prefs ? mealSetupKey(profileSlots, prefs.sizes, prefs.pattern) : "";
  const shareKey = `share:${setupKey}`;
  const ceilingKey = `ceiling:${setupKey}`;
  // D9: one meal above 60% of the day.
  const overCeiling = prefs ? mealAboveCeiling(profileSlots, prefs, targets.calories) : null;
  const askCeiling =
    prefs != null &&
    shouldAskMealCeiling(overCeiling, userProfile?.mealCeiling, setupKey);
  // T8: said once.
  const showFloorNote =
    userProfile != null && !floorNoteDismissed && calorieFloorApplies(userProfile, targets.calories);

  const slotOrder = userProfile
    ? slotsForMealsPerDay(userProfile)
    : [...fallbackOrder];

  const todayCountsOverride = countsFromOverride(todayHouseholdOverride, todayDateKey);
  const householdChip = formatHouseholdChip(userProfile, todayCountsOverride);
  const currentCounts = resolveHouseholdCounts(userProfile, todayCountsOverride);

  /** D15: the day showing. A new day at 2 am (D14) moves the ends, and a day past them goes back to today. */
  const viewKey = (pickedDay && stepDay(pickedDay, 0, todayDateKey)) || todayDateKey;
  const isToday = viewKey === todayDateKey;
  const goTo = (by: number) => {
    const next = stepDay(viewKey, by, todayDateKey);
    return next ? () => setPickedDay(next === todayDateKey ? null : next) : undefined;
  };
  const mealsForViewDate = mealsForDateKey(
    todayDateKey,
    dailyPlans,
    plannedMeals,
    todayDateKey,
  );
  // D11: only what the user marked counts toward the day.
  const dayTracking = mealTracking[todayDateKey];
  const todaySnacks = snackLogs[todayDateKey] ?? [];
  const { eaten, loggedCount } = sumTrackedMacros(
    mealsForViewDate,
    dayTracking,
    todaySnacks,
  );
  const sortedMeals = [...mealsForViewDate].sort(
    (a, b) => slotOrder.indexOf(a.slot) - slotOrder.indexOf(b.slot),
  );
  /** B6: a food logged with a meal shows there, not under Snacks. */
  const listedSnacks = logsOutsideMeals(todaySnacks, sortedMeals);
  const nextUnlogged = sortedMeals.find((meal) => !dayTracking?.[meal.slot])?.slot ?? null;
  const resolvedExpanded: MealSlotId | null =
    expandedSlot === "init" ? nextUnlogged : expandedSlot;
  const checkInRecent = isRecentCheckIn(userProfile?.lastCheckInAt);
  // Basic mode and paused questions: no suggestions and no check-in reminder.
  const suggestionsOn = userProfile ? questionsAllowed(userProfile, new Date()) : false;
  const checkInDue = !checkInRecent && suggestionsOn;

  // App open: count the meal cards shown, then maybe ask one question (3-day spacing).
  useEffect(() => {
    recordUsage("cards", mealsForViewDate.length);
    refreshQuestions();
    const s = useAppStore.getState();
    if (!s.questionsAllowedNow()) return;
    if (!canAskOnOpen(s.lastQuestionAskedAt, new Date(), s.questionSkipStreak)) return;
    const queue = s.questionQueue.filter((q) => !isMessageClosed(s.closedMessages, `question:${q.id}`));
    setQuestion(nextQuestions(queue, s.questionLog, new Date(), MAX_ON_OPEN)[0] ?? null);
    // Once per visit to Today.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dev panel: show a forced question right away.
  const devForcedQuestionId = useAppStore((s) => s.devForcedQuestionId);
  useEffect(() => {
    if (!devForcedQuestionId) return;
    const forced = useAppStore.getState().questionQueue.find((x) => x.id === devForcedQuestionId);
    if (forced) setQuestion(forced);
    useAppStore.getState().clearDevForcedQuestion();
  }, [devForcedQuestionId]);

  function handleAnswer(q: Question, answer: Parameters<typeof answerQuestion>[1]) {
    setQuestion(null);
    const cp = answerQuestion(q.id, answer);
    // "Open a check-in?" changes nothing by itself; Yes opens the check-in.
    if (answer === "yes" && q.change.kind === "openCheckIn") setFeedbackOpen(true);
    // A question skipped in onboarding: Yes opens that question here.
    if (answer === "yes" && q.change.kind === "askTopic") setTopicOpen(q.change.topic);
    if (cp) {
      showUndo({ message: `${cp.what}.`, undo: () => restoreCheckpoint(cp.id) }, 10000);
    }
  }

  useEffect(() => {
    if (!openSettingsOnStart) return;
    setSettingsOpen(true);
    consumeOpenSettingsRequest();
  }, [openSettingsOnStart, consumeOpenSettingsRequest]);

  useEffect(() => {
    return () => {
      if (undoTimer.current != null) window.clearTimeout(undoTimer.current);
    };
  }, []);

  function handleRegenerateToday() {
    const result = regenerateToday();
    if (!result.ok) return;
    const { previous } = result;
    setExpandedSlot("init");
    showUndo(
      {
        message: "Today's meals were replaced.",
        undo: () => restoreDay(previous.dateKey, previous.meals, previous.tracking),
      },
      10000,
    );
  }

  function showUndo(next: UndoState, ms = 5000) {
    if (undoTimer.current != null) window.clearTimeout(undoTimer.current);
    setUndo(next);
    undoTimer.current = window.setTimeout(() => setUndo(null), ms);
  }

  /** Meals still open today (not logged, kept or locked), other than `except`. */
  function openMealsExcept(except: MealSlotId | null) {
    return openMeals(sortedMeals, dayTracking, lockedMeals, todayDateKey).filter((m) => m.slot !== except);
  }

  function clearSlotOffer(slot: MealSlotId) {
    setOffer((o) => (o?.kind === "slot" && o.slot === slot ? null : o));
  }

  /** D7: after a log, offer to re-balance the meals left. It shows only while the day is off target (rebalanceOffer). */
  function offerRest(except: MealSlotId | null) {
    setOffer(openMealsExcept(except).length > 0 ? { kind: "day" } : null);
  }
  const clearDayOffer = () => setOffer((o) => (o?.kind === "day" ? null : o));

  const alsoText = (also: MealTrackingEntry[]) => also.map((e) => ` and ${e.note}`).join("");

  function handleLog(slot: MealSlotId, entry: MealTrackingEntry | null, fromCircle: boolean, also?: MealTrackingEntry[]) {
    const previous = dayTracking?.[slot] ?? null;
    setMealTracking(todayDateKey, slot, entry);
    // B6: only a described meal says what else was had with it.
    const undoLines = also && logMealLines(todayDateKey, slot, also);
    if (entry === null) {
      setUndo(null);
      clearSlotOffer(slot);
      clearDayOffer();
      return;
    }
    const remaining = sortedMeals.find((meal) => meal.slot !== slot && !dayTracking?.[meal.slot]);
    setExpandedSlot(remaining?.slot ?? null);
    // D10: offer to move a skipped meal's calories; nothing changes without a Yes.
    const meal = sortedMeals.find((m) => m.slot === slot);
    const moveText = entry.status === "skipped" && meal ? skipOfferText(meal, openMealsExcept(slot)) : null;
    if (moveText) {
      setOffer({ kind: "slot", slot, text: moveText });
    } else {
      offerRest(slot);
    }
    let message = fromCircle && entry.status === "all" ? "Marked eaten" : trackingLabel(entry) + alsoText(also ?? []);
    let plansBefore: Record<string, PlannedMeal[]> | null = null;
    if (entry.status === "skipped" && meal?.mealPrep && !isLeftoverMeal(meal)) {
      // G3: a skipped cook day isn't cooked; the leftover days get their regular meals back.
      const r = restoreSkippedBatch(todayDateKey, slot);
      if (r) {
        plansBefore = r.before;
        message += `. Regular meals back on ${r.restored.map(dayName).join(", ")}`;
      }
    }
    if (entry.status !== "skipped" && meal) {
      if (meal.mealPrep) {
        // S10 (a): the batch is cooked; its leftovers go on the next open days.
        const placed = placeBatchLeftovers(todayDateKey, slot);
        if (placed && placed.placed.length > 0) {
          plansBefore = placed.before;
          message += `. Leftovers on ${placed.placed.map(dayName).join(", ")}`;
        }
        const extra = placed ? extraPortionsText(placed.extra) : null;
        if (extra) message += `. ${extra}`;
      } else if ((entry.source ?? "recipe") === "recipe" && (entry.recipeId ?? meal.recipe.id) === meal.recipe.id) {
        // S10 (b): cooked the whole recipe? Asked once; nothing changes without a Yes.
        const s = useAppStore.getState();
        const o = leftoverOffer({
          view: {
            dailyPlans: s.dailyPlans,
            mealTracking: s.mealTracking,
            lockedDays: s.lockedDays,
            lockedMeals: s.lockedMeals,
            isBought: (d, sl) => isBoughtMeal(s.userProfile, s.slotSourceOverrides, d, sl),
          },
          dateKey: todayDateKey,
          meal,
          householdMult: householdMultiplierFor(userProfile, todayCountsOverride),
          declined: s.leftoverOfferDeclined,
        });
        if (o) setOffer({ kind: "leftovers", slot, portionsCooked: o.portionsCooked, text: o.text });
      }
    }
    showUndo({
      message,
      undo: () => {
        setMealTracking(todayDateKey, slot, previous);
        undoLines?.();
        if (plansBefore) restoreDailyPlans(plansBefore);
        clearSlotOffer(slot);
        clearDayOffer();
        setOffer((o) => (o?.kind === "leftovers" && o.slot === slot ? null : o));
      },
    });
  }

  /**
   * Swap → "Describe what you're having": it takes the planned meal's place today. The other meals stay as they
   * are; when the day is then off target, one line offers to re-size them (D7). Undo puts the planned meal and its log back.
   */
  function handleAteSomethingElse(slot: MealSlotId, entry: MealTrackingEntry, also: MealTrackingEntry[] = []) {
    const previous = ateSomethingElse(todayDateKey, slot, entry);
    if (!previous) {
      handleLog(slot, entry, false, also);
      return;
    }
    const undoLines = logMealLines(todayDateKey, slot, also);
    offerRest(slot);
    const remaining = sortedMeals.find((meal) => meal.slot !== slot && !dayTracking?.[meal.slot]);
    setExpandedSlot(remaining?.slot ?? null);
    const name = entry.note?.trim() || "something else";
    showUndo({
      message: `Logged ${name} for ${slotName(slot)}${alsoText(also)}`,
      undo: () => {
        restoreDay(todayDateKey, previous.meals, previous.tracking);
        undoLines();
        clearDayOffer();
      },
    });
  }

  /** L11: a change to an eaten meal's log, with an undo. extra: a meal that isn't on the plan. */
  function edited(undo: (() => void) | null, name: string, slot: MealSlotId | null) {
    if (!undo) return;
    offerRest(slot);
    showUndo({
      message: `Updated ${name}`,
      undo: () => {
        undo();
        clearDayOffer();
      },
    });
  }
  function handleEdit(meal: PlannedMeal, change: () => MealTrackingEntry, also?: MealTrackingEntry[]) {
    let title = mealDisplayName(meal);
    const undo = editEatenMeal(
      todayDateKey,
      meal.slot,
      () => {
        const entry = change();
        title = entry.source === "recipe" ? title : loggedTitle(entry, meal);
        return entry;
      },
      also,
    );
    edited(undo, title, meal.slot);
  }

  /** "Tue" style short day name for a date key. */
  function dayName(dateKey: string): string {
    return fromDateKey(dateKey).toLocaleDateString(undefined, { weekday: "short" });
  }

  const isBoughtToday = (slot: MealSlotId) => {
    const s = useAppStore.getState();
    return isBoughtMeal(s.userProfile, s.slotSourceOverrides, todayDateKey, slot);
  };

  // A bought meal shows its target; the others show the plate as it's sized.
  const shownKcal = (m: PlannedMeal | undefined) =>
    !m ? 0 : isBoughtToday(m.slot) ? (m.portion?.target.calories ?? 0) : mealMacrosWithBeverage(m).calories;
  /** D11: meals not marked yet are still planned, not missing. */
  function stillPlanned() {
    const open = sortedMeals.filter((m) => !dayTracking?.[m.slot]);
    return { meals: slotList(open.map((m) => m.slot)), calories: open.reduce((a, m) => a + shownKcal(m), 0) };
  }

  /** D7: what a Yes would do to the meals left, in words, and the logs it re-balances around. */
  function restOfToday() {
    const s = useAppStore.getState();
    const preview = previewRebalance(s, todayDateKey, sortedMeals);
    const open = openMealsExcept(null);
    const changes = open.map((m) => ({
      slot: m.slot,
      before: Math.round(shownKcal(m)),
      after: Math.round(shownKcal(preview.meals.find((x) => x.slot === m.slot))),
    }));
    const fixed = sortedMeals
      .filter((m) => !dayTracking?.[m.slot] && !open.includes(m))
      .reduce((a, m) => a + shownKcal(m), 0);
    const offer = rebalanceOffer(changes, { target: targets.calories, eaten: eaten.calories, fixed });
    return offer && { ...offer, targets: preview.targets };
  }

  function acceptOffer(o: Offer) {
    setOffer(null);
    if (o.kind === "leftovers") {
      const r = acceptLeftoverOffer(todayDateKey, o.slot, o.portionsCooked);
      if (!r) return;
      const extra = extraPortionsText(r.extra);
      showUndo(
        {
          message: `Leftovers on ${r.placed.map(dayName).join(", ") || "no open days"}${extra ? `. ${extra}` : ""}`,
          undo: () => restoreDailyPlans(r.before),
        },
        10000,
      );
      return;
    }
    if (o.kind === "slot") {
      setRebalance(todayDateKey, { kind: "slot", slot: o.slot }, true);
      showUndo({
        message: `Moved ${slotName(o.slot)}'s calories to ${slotList(openMealsExcept(o.slot).map((m) => m.slot))}`,
        undo: () => setRebalance(todayDateKey, { kind: "slot", slot: o.slot }, false),
      });
    } else {
      const on = restOfToday()?.targets ?? [];
      for (const t of on) setRebalance(todayDateKey, t, true);
      showUndo({
        message: "The rest of today now fits",
        undo: () => on.forEach((t) => setRebalance(todayDateKey, t, false)),
      });
    }
  }

  function chooseCeiling(choice: "keep" | "spread") {
    if (!overCeiling) return;
    const slot = overCeiling.slot;
    const result = setMealCeiling(choice);
    if (!result) return;
    const message =
      choice === "keep"
        ? `Large ${slot}s: allowed. You can reset this in Settings.`
        : result.addedSnack
          ? `Added a snack and spread some of ${slot} into it`
          : `Spread some of ${slot} into your snack`;
    showUndo({ message, undo: () => undoMealCeiling(result) }, 10000);
  }

  function handleSnackLogged(entry: MealTrackingEntry, also: MealTrackingEntry[] = []) {
    addSnackLog(todayDateKey, entry);
    const undoLines = logMealLines(todayDateKey, undefined, also);
    showUndo({
      message: `Logged ${entry.note ?? "snack"}${alsoText(also)} · ${Math.round([entry, ...also].reduce((a, e) => a + (e.calories ?? 0), 0)).toLocaleString()} kcal`,
      undo: () => {
        removeSnackLog(todayDateKey, entry.loggedAt);
        undoLines();
        clearDayOffer();
      },
    });
    // D7: offer to re-balance the rest of the day; nothing changes without a Yes.
    if ((entry.calories ?? 0) > 0) offerRest(null);
  }

  const dayOffer = offer?.kind === "day" ? restOfToday() : null;
  // One message at a time: while the offer shows, the cards don't repeat it.
  const planned = stillPlanned();
  const cardGap = dayOffer ? 0 : dayGap(targets.calories, eaten.calories, planned.calories);

  return (
    <div className="mx-auto max-w-lg px-4 pb-32 pt-3 lg:max-w-5xl lg:pb-12">
      <TodayHeader
        viewDate={fromDateKey(viewKey)}
        onBack={goTo(-1)}
        onForward={goTo(1)}
        onToday={isToday ? undefined : () => setPickedDay(null)}
        householdChip={householdChip}
        onHousehold={() => setHouseholdSheetOpen(true)}
        onSettings={() => setSettingsOpen(true)}
      />

      {!isToday && <OtherDay key={viewKey} dateKey={viewKey} />}
      {isToday && (
      <>
      {!todayNoteDismissed && (
        <div className="section-gap">
          <TodayMessage onClose={() => dismissUsageNote("today")}>
            Tap the circle to log a meal.
          </TodayMessage>
        </div>
      )}

      {showFloorNote && userProfile && (
        <div className="section-gap">
          <TodayMessage onClose={() => dismissUsageNote("calorieFloor")}>
            {calorieFloorText(targets.calories, userProfile.sex)}
          </TodayMessage>
        </div>
      )}

      {question && (
        <div className="section-gap">
          <QuestionCard
            question={question}
            onAnswer={(a) => handleAnswer(question, a)}
            onClose={() => {
              closeMessage(`question:${question.id}`);
              handleAnswer(question, "not_now");
            }}
            onPaused={() => setQuestion(null)}
          />
        </div>
      )}

      {display.insightBanners && suggestionsOn && checkInRecent && open("checkInUpdate") && (
        <div className="section-gap">
          <TodayMessage onClose={() => closeMessage("checkInUpdate")}>Your plan uses your last check-in.</TodayMessage>
        </div>
      )}

      {display.insightBanners && suggestionsOn && personalizationInsight?.plain && open("insight") && (
        <div className="section-gap">
          <TodayMessage onClose={() => closeMessage("insight")}>{personalizationInsight.message}</TodayMessage>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6">
      <aside className="lg:sticky lg:top-4 lg:order-2">
        <div className="section-gap">
          <TodayProgressCard targets={targets} eaten={eaten} planned={planned} />
          {userProfile && (
            <button
              type="button"
              onClick={() => setDetailsOpen(true)}
              className="mt-2 flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-[#2563EB] shadow-sm"
            >
              Day details
            </button>
          )}
        </div>
        <div className="section-gap flex justify-center">
          <FeedbackCheckInButton due={checkInDue} onOpen={() => setFeedbackOpen(true)} />
        </div>
      </aside>

      <div className="lg:order-1">
      <section aria-label="Today's meals" className="section-gap space-y-3">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="text-lg font-bold text-slate-900">Meals</h2>
          {sortedMeals.length > 0 && (
            <p className="text-xs text-slate-400">
              {loggedCount > 0
                ? `${loggedCount}/${sortedMeals.length} logged`
                : "Tap the circle to log"}
            </p>
          )}
        </div>

        {showAutoPlanNote && sortedMeals.length > 0 && (
          <TodayMessage onClose={dismissAutoPlanNote}>Today's meals are ready.</TodayMessage>
        )}
        {freedNote && prefs && sortedMeals.length > 0 && open(shareKey) && (
          <TodayMessage
            action={{
              label: prefs.declineFreed ? "Add it back" : "Undo",
              onClick: () => setDeclineFreedShare(!prefs.declineFreed),
            }}
            onClose={() => closeMessage(shareKey)}
          >
            {freedNote}
          </TodayMessage>
        )}
        {shareNote && sortedMeals.length > 0 && open(shareKey) && (
          <TodayMessage onClose={() => closeMessage(shareKey)}>{shareNote}</TodayMessage>
        )}
        {askCeiling && overCeiling && sortedMeals.length > 0 && open(ceilingKey) && (
          <MealCeilingNotice
            slot={overCeiling.slot}
            share={overCeiling.share}
            dailyKcal={targets.calories}
            onKeep={() => chooseCeiling("keep")}
            onSpread={() => chooseCeiling("spread")}
            onClose={() => closeMessage(ceilingKey)}
          />
        )}

        {sortedMeals.length === 0 ? (
          <div className="card-surface px-6 py-14 text-center">
            <p className="text-base leading-relaxed text-slate-500">
              No meals yet. Tap Regenerate today below.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {sortedMeals.map((meal) => (
              <li key={meal.slot}>
                <TodayMealRow
                  meal={meal}
                  dateKey={todayDateKey}
                  expanded={resolvedExpanded === meal.slot}
                  upNext={nextUnlogged === meal.slot}
                  trackingEntry={dayTracking?.[meal.slot]}
                  dayGap={cardGap}
                  mealLines={linesOfMeal(todaySnacks, meal.slot)}
                  onRemoveLine={(e) => {
                    removeSnackLog(todayDateKey, e.loggedAt);
                    clearDayOffer();
                  }}
                  onToggleExpand={() =>
                    setExpandedSlot((current) => {
                      const open = current === "init" ? nextUnlogged : current;
                      return open === meal.slot ? null : meal.slot;
                    })
                  }
                  onLog={(entry, also) => handleLog(meal.slot, entry, entry?.status === "all", also)}
                  onMealPrep={(recipe, variationId) => setMealPrep({ recipe, variationId })}
                  onSized={(message, undoSize) => showUndo({ message, undo: undoSize }, 8000)}
                  onEdit={(change, also) => handleEdit(meal, change, also)}
                  onAteSomethingElse={(entry, also) => handleAteSomethingElse(meal.slot, entry, also)}
                />
              </li>
            ))}
          </ul>
        )}

        {offer && (offer.kind !== "day" || dayOffer) && (
          <RebalanceOffer
            text={offer.kind === "day" ? dayOffer!.text : offer.text}
            yesLabel={offer.kind === "slot" ? "Move them" : offer.kind === "leftovers" ? "Place leftovers" : dayOffer!.yes}
            noLabel={offer.kind === "day" ? dayOffer!.no : undefined}
            onYes={() => acceptOffer(offer)}
            onNo={() => {
              if (offer.kind === "leftovers") declineLeftoverOffer(todayDateKey, offer.slot);
              setOffer(null);
            }}
          />
        )}

        {/* Under the meals so both are visible on a phone without scrolling past the day. */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSnackOpen(true)}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-[#2563EB] shadow-sm"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add snack
          </button>
          {/* L9: a meal cooked on your own. */}
          <button
            type="button"
            onClick={() => setAddMealOpen(true)}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-[#2563EB] shadow-sm"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add meal
          </button>
        </div>
        {!confirmRegenerate && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setConfirmRegenerate(true)}
              className="min-h-[36px] px-2 text-sm font-semibold text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
            >
              ↻ Regenerate today
            </button>
          </div>
        )}
      {confirmRegenerate && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-sm font-medium leading-relaxed text-slate-800">{REGENERATE_TODAY.line}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmRegenerate(false)}
              className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-600"
            >
              {REGENERATE_TODAY.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmRegenerate(false);
                handleRegenerateToday();
              }}
              className="min-h-[36px] rounded-xl bg-[#2563EB] px-3 text-sm font-semibold text-white"
            >
              {REGENERATE_TODAY.confirm}
            </button>
          </div>
        </div>
      )}
      </section>

      {listedSnacks.length > 0 && (
        <section aria-label="Snacks logged today" className="section-gap">
          <h2 className="px-1 text-lg font-bold text-slate-900">Snacks</h2>
          <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white">
            {listedSnacks.map(shownExtra).map(({ entry, lines }) => (
              <li key={entry.loggedAt} className="px-3 py-2">
               <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-slate-900">{entry.note}</span>
                  <MealParts foods={entry.foods} />
                  <span className="block text-xs tabular-nums text-slate-500">
                    {entry.calories ?? 0} kcal · {entry.protein ?? 0}g protein
                  </span>
                </span>
                {!entry.slot && (
                  <button type="button" onClick={() => setOpenExtra(todaySnacks.find((e) => e.loggedAt === entry.loggedAt) ?? null)} aria-label={`Open ${entry.note ?? "meal"}`} className="min-h-[36px] shrink-0 px-2 text-sm font-semibold text-[#2563EB]">
                    Open
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    removeSnackLog(todayDateKey, entry.loggedAt);
                    clearDayOffer();
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-50"
                  aria-label={`Remove ${entry.note ?? "snack"}`}
                >
                  <X className="h-4 w-4" />
                </button>
               </div>
               <MealLines entries={lines} />
               {/* An extra meal made of several foods. */}
               {!entry.slot && (entry.foods?.length ?? 0) > 1 && <SaveMealButton entry={entry} title={loggedTitle(entry)} slot={undefined} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      </div>
      </div>
      </>
      )}

      {openExtra && (
        <EatenMealSheet
          entry={shownExtra(openExtra).entry}
          title={loggedTitle(shownExtra(openExtra).entry)}
          also={shownExtra(openExtra).lines}
          dateKey={todayDateKey}
          slot={undefined}
          onSave={(entry, also) => edited(editExtraMeal(todayDateKey, openExtra.loggedAt, entry, also), loggedTitle(entry), null)}
          onClose={() => setOpenExtra(null)}
        />
      )}
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
      {feedbackOpen && <CheckInSheet onClose={() => setFeedbackOpen(false)} />}
      {topicOpen && <PersonalizeTopicSheet topic={topicOpen} onClose={() => setTopicOpen(null)} />}
      {householdSheetOpen && (
        <TodayHouseholdSheet
          profile={userProfile}
          current={currentCounts}
          onSave={(counts) =>
            setTodayHouseholdOverride({ dateKey: todayDateKey, ...counts })
          }
          onReset={() => setTodayHouseholdOverride(null)}
          onClose={() => setHouseholdSheetOpen(false)}
        />
      )}
      {mealPrep && (
        <MealPrepSheet
          recipe={mealPrep.recipe}
          variationId={mealPrep.variationId}
          defaultStartDateKey={todayDateKey}
          onClose={() => setMealPrep(null)}
        />
      )}
      {addMealOpen && (
        <AddMealSheet
          dateKey={todayDateKey}
          openSlots={sortedMeals.filter((m) => !dayTracking?.[m.slot]).map((m) => m.slot)}
          unloggedMeals={sortedMeals.filter(
            (m) => !dayTracking?.[m.slot] && !isBoughtMeal(userProfile, slotSourceOverrides, todayDateKey, m.slot),
          )}
          onLogSlot={handleAteSomethingElse}
          onLogPlanned={(slot, entry) => handleLog(slot, entry, false)}
          onLogExtra={handleSnackLogged}
          onClose={() => setAddMealOpen(false)}
        />
      )}
      {detailsOpen && userProfile && (
        <DayDetailsSheet
          {...dayDetails({
            ...shownDay(sortedMeals, dayTracking, todaySnacks),
            targets,
            age: userProfile.age,
            sex: userProfile.sex,
            isBought: (slot) => isBoughtMeal(userProfile, slotSourceOverrides, todayDateKey, slot),
            findRecipe: (id) => findRecipe(id, userRecipes),
          })}
          sex={userProfile.sex}
          onClose={() => setDetailsOpen(false)}
        />
      )}
      {snackOpen && (
        <AddSnackSheet
          dateKey={todayDateKey}
          remaining={remainingToday(targets, eaten)}
          onClose={() => setSnackOpen(false)}
          onLogged={handleSnackLogged}
        />
      )}
      {undo && (
        <UndoToast
          message={undo.message}
          onUndo={() => {
            undo.undo();
            setUndo(null);
            if (undoTimer.current != null) window.clearTimeout(undoTimer.current);
          }}
          onDismiss={() => {
            setUndo(null);
            if (undoTimer.current != null) window.clearTimeout(undoTimer.current);
          }}
        />
      )}
    </div>
  );
}
