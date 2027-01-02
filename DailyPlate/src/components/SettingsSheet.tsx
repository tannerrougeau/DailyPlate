import { useEffect, useRef, useState } from "react";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { X } from "lucide-react";
import { AccountSection, syncStatusText } from "@/components/AccountSection";
import { AvoidList } from "@/components/FoodListBox";
import { PantrySheet } from "@/components/PantrySheet";
import { pantrySummary } from "@/utils/pantry";
import { SettingsSection } from "@/components/SettingsSection";
import { useSyncUi } from "@/sync/syncEngine";
import { customTokens } from "@/utils/chipMatching";
import { CustomCaloriesField } from "@/components/CustomCaloriesField";
import { MealSplitEditor } from "@/components/MealSplitEditor";
import { FeedbackCheckInButton } from "@/components/FeedbackCheckIn";
import { CheckInSheet } from "@/components/CheckInSheet";
import { HouseholdPicker } from "@/components/HouseholdPicker";
import { HouseholdDetailsSection } from "@/components/HouseholdDetailsSection";
import { useAppStore } from "@/store/useAppStore";
import { targetsAfterProfileChange } from "@/utils/tdee";
import { MealPatternSection } from "@/components/MealPatternSection";
import { ProteinPreferenceSection } from "@/components/ProteinPreferenceSection";
import { LikedProteinsPref, SkippedProteinsPref, SnackStylePref, type PlanningPrefsValue } from "@/components/PlanningPrefsSection";
import { CookingShoppingSection } from "@/components/CookingShoppingSection";
import type { RecipeMealSlotId } from "@/types";
import type { HouseholdMember, MacroSplitPreference, ProteinPreference, UserProfile } from "@/types/profile";
import {
  clampAdults,
  clampChildren,
  householdPresetFromCounts,
  resolveHouseholdCounts,
  resolveHouseholdMembers,
  syncHouseholdMembers,
} from "@/utils/household";
import { MinimumProteinSettings } from "@/components/MinimumProteinSettings";
import { MACRO_SPLIT_OPTIONS } from "@/utils/macroSplit";
import { DisplaySettings } from "@/components/DisplaySettings";
import { HowIEatSettings } from "@/components/HowIEatSettings";
import { SnackSettings } from "@/components/SnackSettings";
import { GoalWeightSettings } from "@/components/GoalWeightSettings";
import { PersonalizationSettings } from "@/components/PersonalizationSettings";
import { ScanSettings } from "@/components/ScanSettings";
import { withMealSourcePlan } from "@/utils/fitYourLife";
import { DevPanel } from "@/components/DevPanel";
import { versionLabel } from "@/utils/buildInfo";
import {
  accountSummary,
  avoidItems,
  avoidSummary,
  checkInSummary,
  cookingSummary,
  displaySummary,
  householdSummary,
  howIEatSummary,
  likesSummary,
  mealsSummary,
  personalizationSummary,
  scanSummary,
  snacksSummary,
  targetsSummary,
} from "@/utils/settingsSummary";
import { useDisplayPrefs } from "@/hooks/useDisplayPrefs";
import { DayBalanceSettings } from "@/components/DayBalanceNotes";
import { CuisinePreferenceSection } from "@/components/CuisinePreferenceSection";
import {
  DEFAULT_COOKING_EVENTS,
  DEFAULT_EATEN_MEALS,
  DEFAULT_INGREDIENT_VARIETY,
  DEFAULT_KITCHEN_EQUIPMENT,
  DEFAULT_LEFTOVER_STREAK,
  DEFAULT_MAX_PREP_MINUTES,
  DEFAULT_PROTEIN_PREFERENCE,
  DEFAULT_SHOPPING_TRIPS,
  DEFAULT_SNACK_STYLE,
  DEFAULT_SNACKS_PER_DAY,
  DEFAULT_WEEKLY_PREP_SLOT,
  deriveCookingFlags,
  mealsPerDayFromSelections,
  resolveEatenMeals,
  resolveSnacksPerDay,
} from "@/utils/planningPrefs";
import {
  goalLinkedProteinGrams,
  isCustomProteinOverride,
  migrateProteinPreference,
} from "@/utils/proteinMinimum";

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const display = useDisplayPrefs();
  // Hidden Dev panel: tap the version 5 times.
  const [versionTaps, setVersionTaps] = useState(0);
  const [devOpen, setDevOpen] = useState(false);
  const userProfile = useAppStore((s) => s.userProfile);
  const setUserProfile = useAppStore((s) => s.setUserProfile);
  const setTargets = useAppStore((s) => s.setTargets);
  const targets = useAppStore((s) => s.targets);
  const groceryOwnedKeys = useAppStore((s) => s.groceryOwnedKeys);
  const pantryAmounts = useAppStore((s) => s.pantryAmounts);
  const [pantryOpen, setPantryOpen] = useState(false);
  const removePreference = useAppStore((s) => s.removePreference);
  const scanCorrections = useAppStore((s) => s.scanCorrections);
  const signedIn = useAppStore((s) => s.authSession != null);
  const syncStatus = useSyncUi((s) => s.status);
  const lastSyncedAt = useSyncUi((s) => s.lastSyncedAt);

  const [adults, setAdults] = useState(2);
  const [childrenCount, setChildrenCount] = useState(0);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [householdAvoidChips, setHouseholdAvoidChips] = useState<string[]>([]);
  const [householdAvoidCustom, setHouseholdAvoidCustom] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const lastFeedbackSubmittedAt = useAppStore((s) => s.lastFeedbackSubmittedAt);
  const adaptiveTdeeEstimate = useAppStore((s) => s.adaptiveTdeeEstimate);
  const [minProteinGrams, setMinProteinGrams] = useState("");
  const [macroSplitPreference, setMacroSplitPreference] =
    useState<MacroSplitPreference>("balanced");
  const [preferredCuisines, setPreferredCuisines] = useState<string[]>([]);
  const [proteinPreference, setProteinPreference] =
    useState<ProteinPreference>(DEFAULT_PROTEIN_PREFERENCE);
  const [eatenMeals, setEatenMeals] = useState<RecipeMealSlotId[]>(() => [...DEFAULT_EATEN_MEALS]);
  const [snacksPerDay, setSnacksPerDay] = useState(DEFAULT_SNACKS_PER_DAY);
  const [planningPrefs, setPlanningPrefs] = useState<PlanningPrefsValue>({
    shoppingTripsPerWeek: DEFAULT_SHOPPING_TRIPS,
    cookingEventsPerWeek: DEFAULT_COOKING_EVENTS,
    maxLeftoverStreakDays: DEFAULT_LEFTOVER_STREAK,
    ingredientVariety: DEFAULT_INGREDIENT_VARIETY,
    maxPrepMinutes: DEFAULT_MAX_PREP_MINUTES,
    weeklyMealPrepSlot: DEFAULT_WEEKLY_PREP_SLOT,
    snackStyle: DEFAULT_SNACK_STYLE,
    preferredProteinSources: [],
    avoidedProteinSources: [],
    foodsToAvoid: "",
    kitchenEquipment: [...DEFAULT_KITCHEN_EQUIPMENT],
  });
  useOverlayBack(userProfile != null, onClose);

  // Load the form once when the sheet opens; sections that apply right away (Personalization,
  // How I eat) must not wipe unsaved edits here.
  const loaded = useRef(false);
  // True from the first render that shows the loaded form (never save the empty defaults).
  const [draftReady, setDraftReady] = useState(false);
  useEffect(() => {
    if (!userProfile || loaded.current) return;
    loaded.current = true;
    setDraftReady(true);
    const counts = resolveHouseholdCounts(userProfile);
    setAdults(counts.adults);
    setChildrenCount(counts.children);
    setMembers(resolveHouseholdMembers(userProfile));
    setHouseholdAvoidChips(userProfile.householdFoodAvoidChips ?? []);
    setHouseholdAvoidCustom(userProfile.householdFoodAvoidCustom ?? "");
    const preference = migrateProteinPreference(userProfile.proteinPreference);
    setMinProteinGrams(
      (userProfile.minimumProteinCustom ??
        isCustomProteinOverride(userProfile.minimumProteinGrams, {
          goal: userProfile.goal,
          preference,
          weightKg: userProfile.weightKg,
          heightCm: userProfile.heightCm,
        }))
        ? String(userProfile.minimumProteinGrams)
        : "",
    );
    setMacroSplitPreference(userProfile.macroSplitPreference ?? "balanced");
    setPreferredCuisines(userProfile.preferredCuisines ?? []);
    setProteinPreference(preference);
    setEatenMeals(resolveEatenMeals(userProfile));
    setSnacksPerDay(resolveSnacksPerDay(userProfile));
    setPlanningPrefs({
      shoppingTripsPerWeek: userProfile.shoppingTripsPerWeek ?? DEFAULT_SHOPPING_TRIPS,
      cookingEventsPerWeek: userProfile.cookingEventsPerWeek ?? DEFAULT_COOKING_EVENTS,
      maxLeftoverStreakDays: userProfile.maxLeftoverStreakDays ?? DEFAULT_LEFTOVER_STREAK,
      ingredientVariety: userProfile.ingredientVariety ?? DEFAULT_INGREDIENT_VARIETY,
      maxPrepMinutes:
        userProfile.maxPrepMinutes === undefined
          ? DEFAULT_MAX_PREP_MINUTES
          : userProfile.maxPrepMinutes,
      weeklyMealPrepSlot: userProfile.weeklyMealPrepSlot ?? DEFAULT_WEEKLY_PREP_SLOT,
      snackStyle: userProfile.snackStyle ?? DEFAULT_SNACK_STYLE,
      preferredProteinSources: userProfile.preferredProteinSources ?? [],
      avoidedProteinSources: userProfile.avoidedProteinSources ?? [],
      foodsToAvoid: "",
      kitchenEquipment: userProfile.kitchenEquipment ?? [...DEFAULT_KITCHEN_EQUIPMENT],
    });
  }, [userProfile]);

  // D13: every change saves right away (closing never loses it). Meals on or off save at once,
  // so the meal split and today's plan follow; typed fields save after a short pause.
  const saveRef = useRef<() => void>(() => undefined);
  saveRef.current = () => {
    const current = useAppStore.getState().userProfile;
    if (!draftReady || !current) return;
    const next = withMealSourcePlan(buildProfile(current));
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    setUserProfile(next);
    // Keep current targets (e.g. an applied recommendation) unless a target input changed.
    setTargets(
      targetsAfterProfileChange(current, useAppStore.getState().userProfile ?? next, useAppStore.getState().targets),
    );
  };
  const mealsKey = `${eatenMeals.join(",")}|${snacksPerDay}`;
  useEffect(() => {
    saveRef.current();
  }, [mealsKey]);
  const draftKey = JSON.stringify([
    adults,
    childrenCount,
    members,
    householdAvoidChips,
    householdAvoidCustom,
    minProteinGrams,
    macroSplitPreference,
    preferredCuisines,
    proteinPreference,
    planningPrefs,
  ]);
  useEffect(() => {
    const t = window.setTimeout(() => saveRef.current(), 400);
    return () => window.clearTimeout(t);
  }, [draftKey]);
  // Save anything still waiting when the sheet closes.
  useEffect(() => () => saveRef.current(), []);

  if (!userProfile) return null;

  function buildProfile(userProfile: UserProfile): UserProfile {
    const nextAdults = clampAdults(adults);
    const nextChildren = clampChildren(childrenCount);
    const parsedProtein = Number(minProteinGrams);
    const next: UserProfile = {
      ...userProfile,
      householdAdults: nextAdults,
      householdChildren: nextChildren,
      householdMembers: syncHouseholdMembers(nextAdults, nextChildren, members),
      householdFoodAvoidChips: householdAvoidChips,
      householdFoodAvoidCustom: householdAvoidCustom,
      householdPreset: householdPresetFromCounts(nextAdults, nextChildren),
      householdCustomCount: null,
      prioritizeMinProtein: userProfile.prioritizeMinProtein ?? true,
      macroSplitPreference,
      // Meal sizes are saved by Settings → Meal split (MealSplitEditor), not by this form.
      preferredCuisines,
      ...deriveCookingFlags(planningPrefs),
      proteinPreference,
      eatenMeals,
      snacksPerDay,
      mealsPerDay: mealsPerDayFromSelections(eatenMeals, snacksPerDay),
      shoppingTripsPerWeek: planningPrefs.shoppingTripsPerWeek,
      cookingEventsPerWeek: planningPrefs.cookingEventsPerWeek,
      maxLeftoverStreakDays: planningPrefs.maxLeftoverStreakDays,
      ingredientVariety: planningPrefs.ingredientVariety,
      maxPrepMinutes: planningPrefs.maxPrepMinutes,
      snackStyle: planningPrefs.snackStyle,
      preferredProteinSources: planningPrefs.preferredProteinSources,
      avoidedProteinSources: planningPrefs.avoidedProteinSources,
      kitchenEquipment: planningPrefs.kitchenEquipment,
      // Typed value = set by hand (kept as-is); empty = follows goal, weight and preference.
      minimumProteinCustom:
        minProteinGrams.trim() !== "" && Number.isFinite(parsedProtein) && parsedProtein > 0,
      minimumProteinGrams:
        minProteinGrams.trim() !== "" && Number.isFinite(parsedProtein) && parsedProtein > 0
          ? Math.round(parsedProtein)
          : goalLinkedProteinGrams({
              goal: userProfile.goal,
              preference: proteinPreference,
              weightKg: userProfile.weightKg,
              heightCm: userProfile.heightCm,
            }),
    };
    return next;
  }

  const avoided = avoidItems(userProfile.dislikedFoodChips, userProfile.dislikedFoodCustom);
  function removeAvoided(key: string) {
    const item = avoided.find((i) => i.key === key);
    if (item?.chip) removePreference("avoidChip", item.chip);
    else if (item?.word) removePreference("avoidCustom", item.word);
  }
  function addAvoided(words: string[]) {
    const now = useAppStore.getState().userProfile;
    if (!now) return;
    setUserProfile({
      ...now,
      // "Nothing to avoid" no longer holds.
      dislikedFoodChips: (now.dislikedFoodChips ?? []).filter((id) => id !== "none"),
      dislikedFoodCustom: [...new Set([...customTokens(now.dislikedFoodCustom ?? ""), ...words])].join(", "),
    });
  }

  return (
    <>
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close settings"
        className="absolute inset-0 bg-slate-900/40"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-labelledby="settings-title"
        className="relative z-[81] flex max-h-[90dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="settings-title" className="text-xl font-bold text-slate-900">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <GoalWeightSettings />

        <SettingsSection title="Calories and protein" summary={targetsSummary(targets)}>
          <CustomCaloriesField onProteinReset={() => setMinProteinGrams("")} />
          <MinimumProteinSettings
            derivedGrams={goalLinkedProteinGrams({
              goal: userProfile.goal,
              preference: proteinPreference,
              weightKg: userProfile.weightKg,
              heightCm: userProfile.heightCm,
            })}
            weightKg={userProfile.weightKg}
            heightCm={userProfile.heightCm}
            goal={userProfile.goal}
            preference={proteinPreference}
            proteinGrams={minProteinGrams}
            onProteinGramsChange={setMinProteinGrams}
          />
          <ProteinPreferenceSection
            value={proteinPreference}
            onChange={setProteinPreference}
            goal={userProfile.goal}
            weightKg={userProfile.weightKg}
            heightCm={userProfile.heightCm}
            eatenMeals={eatenMeals}
            snacksPerDay={snacksPerDay}
          />
          {display.macroSplitSetting && (
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              Preferred macro split
            </h3>
            <p className="text-sm text-slate-600">
              Protein target is always met first. Remaining calories are split between carbs and fat
              using this preference when possible.
            </p>
            <div className="flex flex-col gap-2">
              {MACRO_SPLIT_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setMacroSplitPreference(o.id)}
                  className={`rounded-2xl border-2 px-4 py-3 text-left transition-colors ${
                    macroSplitPreference === o.id
                      ? "border-[#2563EB] bg-blue-50 text-blue-900"
                      : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"
                  }`}
                >
                  <span className="block text-sm font-semibold">{o.label}</span>
                  <span className="mt-0.5 block text-xs font-normal text-slate-600">
                    {o.description}
                  </span>
                </button>
              ))}
            </div>
          </section>
          )}
        </SettingsSection>

        <SettingsSection title="Meals" summary={mealsSummary(userProfile)}>
          <MealPatternSection
            eatenMeals={eatenMeals}
            snacksPerDay={snacksPerDay}
            onEatenMealsChange={setEatenMeals}
            onSnacksPerDayChange={setSnacksPerDay}
            compact
          />
          <MealSplitEditor />
          <DayBalanceSettings />
        </SettingsSection>

        <SettingsSection title="Snacks" summary={snacksSummary(userProfile)}>
          <SnackSettings />
          <SnackStylePref value={planningPrefs} onChange={setPlanningPrefs} />
        </SettingsSection>

        <SettingsSection title="How I eat" summary={howIEatSummary(userProfile)}>
          <HowIEatSettings
            onApplied={(p) =>
              setPlanningPrefs((prev) => ({
                ...prev,
                cookingEventsPerWeek: p.cookingEventsPerWeek ?? prev.cookingEventsPerWeek,
                maxPrepMinutes: p.maxPrepMinutes === undefined ? prev.maxPrepMinutes : p.maxPrepMinutes,
                maxLeftoverStreakDays: p.maxLeftoverStreakDays ?? prev.maxLeftoverStreakDays,
                weeklyMealPrepSlot: p.weeklyMealPrepSlot ?? prev.weeklyMealPrepSlot,
              }))
            }
          />
        </SettingsSection>

        <SettingsSection title="Cooking and shopping" summary={cookingSummary(userProfile)}>
          <CookingShoppingSection value={planningPrefs} onChange={setPlanningPrefs} hideTitle />
        </SettingsSection>

        <SettingsSection title="Pantry" summary={pantrySummary({ groceryOwnedKeys, pantryAmounts })}>
          <p className="text-sm text-slate-600">Foods you have at home. Your grocery list subtracts them.</p>
          <button type="button" onClick={() => setPantryOpen(true)} className="min-h-[48px] w-full rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700">
            Open pantry
          </button>
        </SettingsSection>

        <SettingsSection title="Foods I like" summary={likesSummary(userProfile)}>
          <LikedProteinsPref value={planningPrefs} onChange={setPlanningPrefs} />
          <CuisinePreferenceSection selected={preferredCuisines} onChange={setPreferredCuisines} />
        </SettingsSection>

        <SettingsSection title="Foods to avoid" summary={avoidSummary(userProfile)}>
          <AvoidList items={avoided} onRemove={removeAvoided} onAdd={addAvoided} />
          <SkippedProteinsPref value={planningPrefs} onChange={setPlanningPrefs} />
        </SettingsSection>

        <SettingsSection title="Household" summary={householdSummary(userProfile)}>
          <HouseholdPicker
            adults={adults}
            childrenCount={childrenCount}
            onAdultsChange={(n) => {
              setAdults(n);
              setMembers(syncHouseholdMembers(n, childrenCount, members));
            }}
            onChildrenChange={(n) => {
              setChildrenCount(n);
              setMembers(syncHouseholdMembers(adults, n, members));
            }}
            compact
          />
          {adults + childrenCount > 1 && (
            <HouseholdDetailsSection
              members={members}
              onMembersChange={setMembers}
              avoidChips={householdAvoidChips}
              avoidCustom={householdAvoidCustom}
              onAvoidChipsChange={setHouseholdAvoidChips}
              onAvoidCustomChange={setHouseholdAvoidCustom}
              avoidList={
                <AvoidList
                  items={avoidItems([], householdAvoidCustom)}
                  onRemove={(key) => setHouseholdAvoidCustom((c) => customTokens(c).filter((w) => `word:${w}` !== key).join(", "))}
                  onAdd={(words) => {
                    setHouseholdAvoidChips((c) => c.filter((id) => id !== "none"));
                    setHouseholdAvoidCustom((c) => [...new Set([...customTokens(c), ...words])].join(", "));
                  }}
                />
              }
            />
          )}
        </SettingsSection>

        <SettingsSection title="Display" summary={displaySummary(display)}>
          <DisplaySettings />
        </SettingsSection>

        <SettingsSection title="Personalization" summary={personalizationSummary(userProfile)}>
          <PersonalizationSettings />
        </SettingsSection>

        <SettingsSection title="Scanning" summary={scanSummary(scanCorrections)}>
          <ScanSettings />
        </SettingsSection>

        <SettingsSection title="Check-in" summary={checkInSummary(lastFeedbackSubmittedAt)}>
          <p className="text-sm text-slate-600">
            Optional — open anytime to refine your calorie target, food preferences, and meal
            planning experience. All responses are saved to your profile.
          </p>
          {lastFeedbackSubmittedAt && (
            <p className="text-xs text-slate-500">
              Last check-in:{" "}
              {new Date(lastFeedbackSubmittedAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
              {adaptiveTdeeEstimate != null &&
                ` · Personal TDEE ~${adaptiveTdeeEstimate.toLocaleString()} kcal`}
            </p>
          )}
          <FeedbackCheckInButton variant="card" onOpen={() => setFeedbackOpen(true)} />
        </SettingsSection>

        <SettingsSection title="Account and sync" summary={accountSummary(signedIn, syncStatusText(syncStatus, lastSyncedAt))}>
          <AccountSection />
        </SettingsSection>

        <p className="mt-6 text-center text-xs text-slate-500">Changes save as you make them.</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-3 min-h-[52px] w-full rounded-2xl bg-[#2563EB] py-3 text-base font-semibold text-white"
        >
          Done
        </button>
        <button
          type="button"
          onClick={() => {
            const next = versionTaps + 1;
            if (next >= 5) {
              setVersionTaps(0);
              setDevOpen(true);
            } else {
              setVersionTaps(next);
            }
          }}
          className="mt-6 block w-full text-center text-xs text-slate-400"
        >
          {versionLabel()}
        </button>
      </div>
    </div>
    {pantryOpen && <PantrySheet onClose={() => setPantryOpen(false)} />}
    {feedbackOpen && <CheckInSheet onClose={() => setFeedbackOpen(false)} />}
    {devOpen && <DevPanel onClose={() => setDevOpen(false)} />}
    </>
  );
}
