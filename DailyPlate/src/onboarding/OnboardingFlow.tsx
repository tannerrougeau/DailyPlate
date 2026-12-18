import { useCallback, useRef, useState } from "react";
import { HouseholdPicker } from "@/components/HouseholdPicker";
import { MealPatternSection } from "@/components/MealPatternSection";
import { ProteinPreferenceSection } from "@/components/ProteinPreferenceSection";
import { profilePatchFromRefine, type RefineCardValues } from "@/components/ProfileRefineCards";
import type { RecipeMealSlotId } from "@/types";
import type {
  ActivityLevel,
  BiologicalSex,
  HouseholdMember,
  MainGoal,
  MealSizes,
  ProteinPreference,
  UserProfile,
} from "@/types/profile";
import { computeDailyTargets } from "@/utils/tdee";
import {
  clampAdults,
  clampChildren,
  householdPresetFromCounts,
  syncHouseholdMembers,
} from "@/utils/household";
import { mealsPerDayFromSelections, planningDefaultsForNewProfile } from "@/utils/planningPrefs";
import { goalLinkedProteinGrams } from "@/utils/proteinMinimum";
import { applyFitAnswers, type FitAnswers } from "@/utils/fitYourLife";
import {
  ChoiceScreen,
  PersonalizeQuestions,
  TopicBody,
  type PersonalizeProgress,
  type TopicContext,
} from "@/onboarding/PersonalizeQuestions";
import { type PersonalizeDraft, type PersonalizeTopic } from "@/utils/personalizeTopics";
import {
  ACTIVITY_OPTIONS,
  COUNTED_STEPS,
  GOAL_OPTIONS,
  nextStep,
  prevStep,
  SEX_OPTIONS,
  STATS_FIELDS,
  stepConfig,
  topicsFor,
  type StepId,
} from "@/onboarding/onboardingConfig";
import {
  defaultOnboardingAnswers,
  type OnboardingAnswers,
  type OnboardingChoice,
  type OnboardingResult,
  type OnboardingStart,
} from "@/onboarding/onboardingResult";
import {
  HEIGHT_CM_MAX,
  HEIGHT_CM_MIN,
  WEIGHT_KG_MAX,
  WEIGHT_KG_MIN,
  heightCmFromFeetInches,
  kgToDisplayWeight,
  weightKgFromInput,
  type WeightUnit,
} from "@/utils/bodyMeasurements";

type Step = StepId | "personalize";

export const QUESTIONS_OPTIONAL_LINE = "Questions are always optional. Skip or pause them anytime.";

/** The step a Back press goes to from `step` (welcome stays put). */
function back(step: StepId): StepId {
  return prevStep(step) ?? step;
}
/** The step Continue goes to from `step`. */
function forward(step: StepId): StepId {
  return nextStep(step) ?? step;
}

function motivationForGoal(goal: MainGoal, kcal: number, protein: number): string {
  switch (goal) {
    case "gain":
      return `Around ${kcal.toLocaleString()} kcal with ${protein}g protein to support muscle gain.`;
    case "lose":
      return `Around ${kcal.toLocaleString()} kcal with ${protein}g protein to lose weight steadily.`;
    case "health":
      return `Around ${kcal.toLocaleString()} kcal with ${protein}g protein for steady energy.`;
    default:
      return `Around ${kcal.toLocaleString()} kcal with ${protein}g protein to maintain.`;
  }
}

/**
 * Onboarding. It never saves anything itself: `onFinish` gets the result (the app saves it; the
 * Onboarding lab only shows it). Questions, order and branching come from onboardingConfig.ts.
 */
export function OnboardingFlow({
  onLogin,
  onFinish,
  start,
  onLabSnapshot,
}: {
  onLogin?: () => void;
  onFinish: (result: OnboardingResult) => void;
  /** Onboarding lab: start at a question with earlier answers kept. */
  start?: OnboardingStart;
  /** Onboarding lab: shows "Back to summary", which hands back the answers so far. */
  onLabSnapshot?: (result: OnboardingResult) => void;
}) {
  const a0 = start?.answers ?? defaultOnboardingAnswers();
  const [step, setStep] = useState<Step>(start?.step ?? "welcome");
  const [age, setAge] = useState(a0.age);
  const [sex, setSex] = useState<BiologicalSex>(a0.sex);
  const [heightFeet, setHeightFeet] = useState(a0.heightFeet);
  const [heightInches, setHeightInches] = useState(a0.heightInches);
  const [weightValue, setWeightValue] = useState(a0.weightValue);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(a0.weightUnit);
  const [goal, setGoal] = useState<MainGoal | null>(a0.goal);
  const [activity, setActivity] = useState<ActivityLevel>(a0.activity);
  const [proteinPreference, setProteinPreference] = useState<ProteinPreference>(a0.proteinPreference);
  const [eatenMeals, setEatenMeals] = useState<RecipeMealSlotId[]>(() => [...a0.eatenMeals]);
  const [snacksPerDay, setSnacksPerDay] = useState(a0.snacksPerDay);
  const [householdAdults, setHouseholdAdults] = useState(a0.householdAdults);
  const [householdChildren, setHouseholdChildren] = useState(a0.householdChildren);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>(() => a0.householdMembers);
  const [refine, setRefine] = useState<RefineCardValues>(() => a0.refine);
  const [householdAvoidChips, setHouseholdAvoidChips] = useState<string[]>(a0.householdAvoidChips);
  const [householdAvoidCustom, setHouseholdAvoidCustom] = useState(a0.householdAvoidCustom);
  // Personalized answers ("fit your life" and meal sizes); Basic leaves them unset.
  const [fitAnswers, setFitAnswers] = useState<FitAnswers>(a0.fitAnswers);
  const [mealSizes, setMealSizes] = useState<MealSizes>(a0.mealSizes);
  // "Save your account" on the summary: open Settings once onboarding finishes.
  const [openSettingsAfter, setOpenSettingsAfter] = useState(a0.openSettingsAfter);
  // Basic or Personalized, once chosen; and where the Personalized questions stand.
  const [choice, setChoice] = useState<OnboardingChoice | null>(start?.choice ?? null);
  const progressRef = useRef<PersonalizeProgress>({
    index: start?.topicIndex ?? 0,
    answered: new Set(start?.answered ?? []),
    skipped: new Set(start?.skipped ?? []),
  });
  const onProgress = useCallback((p: PersonalizeProgress) => {
    progressRef.current = p;
  }, []);

  const progressIndex = COUNTED_STEPS.indexOf(step as StepId);
  const progress = progressIndex >= 0 ? (progressIndex + 1) / COUNTED_STEPS.length : 0;

  const resolvedHeightCm = heightCmFromFeetInches(heightFeet, heightInches);
  const resolvedWeightKg = weightKgFromInput(weightValue, weightUnit);

  const parsedAge = (() => {
    const n = Number(age);
    return Number.isFinite(n) && n >= 13 && n <= 120 ? Math.round(n) : null;
  })();

  const canContinueStats =
    parsedAge != null && resolvedHeightCm != null && resolvedWeightKg != null;

  function resolvedBodyStats(): {
    age: number;
    sex: BiologicalSex;
    heightCm: number;
    weightKg: number;
  } | null {
    if (parsedAge == null || resolvedHeightCm == null || resolvedWeightKg == null) return null;
    return {
      age: parsedAge,
      sex,
      heightCm: Math.min(HEIGHT_CM_MAX, Math.max(HEIGHT_CM_MIN, resolvedHeightCm)),
      weightKg: Math.min(WEIGHT_KG_MAX, Math.max(WEIGHT_KG_MIN, resolvedWeightKg)),
    };
  }

  const bodyStats = resolvedBodyStats();
  const derivedProteinGrams = goalLinkedProteinGrams({
    goal,
    preference: proteinPreference,
    weightKg: bodyStats?.weightKg ?? 0,
    heightCm: bodyStats?.heightCm ?? 0,
  });

  function buildProfile(goalId: MainGoal): UserProfile {
    const body = resolvedBodyStats();
    if (!body) {
      throw new Error("Body stats are required before building a plan.");
    }
    const meals = mealsPerDayFromSelections(eatenMeals, snacksPerDay);
    const patch = profilePatchFromRefine(refine, {
      weightKg: body.weightKg,
      heightCm: body.heightCm,
      goal: goalId,
      proteinPreference,
    });
    return {
      age: body.age,
      sex: body.sex,
      heightCm: body.heightCm,
      weightKg: body.weightKg,
      goal: goalId,
      mealTiming: null,
      ...planningDefaultsForNewProfile(),
      ...patch,
      favoriteFoodChips: patch.favoriteFoodChips ?? [],
      dislikedFoodChips: patch.dislikedFoodChips ?? [],
      proteinPreference,
      eatenMeals,
      snacksPerDay,
      mealsPerDay: meals,
      activityLevel: activity,
      householdPreset: householdPresetFromCounts(householdAdults, householdChildren),
      householdCustomCount: null,
      householdAdults: clampAdults(householdAdults),
      householdChildren: clampChildren(householdChildren),
      householdMembers: syncHouseholdMembers(
        householdAdults,
        householdChildren,
        householdMembers,
      ),
      householdFoodAvoidChips: householdAvoidChips,
      householdFoodAvoidCustom: householdAvoidCustom,
    };
  }

  /** The built profile with the "fit your life" answers and meal sizes applied, and the mode chosen. */
  function buildFinalProfile(goalId: MainGoal, basic: boolean): UserProfile {
    const withFit = applyFitAnswers(buildProfile(goalId), fitAnswers);
    return {
      ...withFit,
      basicMode: basic,
      ...(Object.keys(mealSizes).length > 0 ? { mealSizes } : {}),
    };
  }

  const canFinish = Boolean(goal && eatenMeals.length >= 1 && householdAdults >= 1 && canContinueStats);

  const previewTargets =
    canFinish && goal && bodyStats
      ? computeDailyTargets(buildProfile(goal))
      : null;

  const householdPeople = householdAdults + householdChildren;
  const personalizeTopics = topicsFor({ householdPeople });
  const draft: PersonalizeDraft = {
    refine,
    fit: fitAnswers,
    mealSizes,
    household: {
      adults: householdAdults,
      children: householdChildren,
      members: householdMembers,
      avoidChips: householdAvoidChips,
      avoidCustom: householdAvoidCustom,
    },
  };
  function setDraft(next: PersonalizeDraft) {
    setRefine(next.refine);
    setFitAnswers(next.fit);
    setMealSizes(next.mealSizes);
    if (next.household) {
      setHouseholdMembers(next.household.members);
      setHouseholdAvoidChips(next.household.avoidChips);
      setHouseholdAvoidCustom(next.household.avoidCustom);
    }
  }
  const topicCtx: TopicContext = {
    eatenMeals,
    weightKg: bodyStats?.weightKg ?? 0,
    heightCm: bodyStats?.heightCm ?? 0,
    goal,
    preference: proteinPreference,
    derivedProteinGrams,
  };

  function answersNow(): OnboardingAnswers {
    return {
      age,
      sex,
      heightFeet,
      heightInches,
      weightValue,
      weightUnit,
      goal,
      activity,
      proteinPreference,
      eatenMeals,
      snacksPerDay,
      householdAdults,
      householdChildren,
      householdMembers,
      refine,
      householdAvoidChips,
      householdAvoidCustom,
      fitAnswers,
      mealSizes,
      openSettingsAfter,
    };
  }

  function result(
    nextChoice: OnboardingChoice | null,
    answered: Set<PersonalizeTopic>,
    skipped: Set<PersonalizeTopic>,
  ): OnboardingResult {
    const asked = (t: PersonalizeTopic) => personalizeTopics.includes(t);
    return {
      answers: answersNow(),
      profile: canFinish && goal ? buildFinalProfile(goal, nextChoice !== "personalized") : null,
      choice: nextChoice,
      topics: personalizeTopics,
      answered: [...answered].filter(asked),
      skipped: [...skipped].filter(asked),
      openSettingsAfter,
    };
  }

  /**
   * Basic: Basic mode on, done. Personalized: questions answered so far are saved; the ones skipped
   * or not reached go to the question queue for later (the app does the saving, see onFinish).
   */
  function finish(
    basic: boolean,
    answered: Set<PersonalizeTopic> = new Set(),
    skipped: Set<PersonalizeTopic> = new Set(),
  ) {
    if (!canFinish || !goal) return;
    const c: OnboardingChoice = basic ? "basic" : "personalized";
    setChoice(c);
    onFinish(result(c, answered, skipped));
  }

  function labSnapshot() {
    if (!onLabSnapshot) return;
    const p = progressRef.current;
    onLabSnapshot(result(choice, choice === "personalized" ? p.answered : new Set(), choice === "personalized" ? p.skipped : new Set()));
  }

  return (
    <div className="min-h-dvh bg-[#f5f5f4] px-4 pb-10 pt-8">
      <div className="mx-auto max-w-lg">
        {onLabSnapshot && (
          <button
            type="button"
            onClick={labSnapshot}
            className="mb-4 min-h-[40px] w-full rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 text-sm font-semibold text-amber-900"
          >
            Lab: back to summary
          </button>
        )}
        {progressIndex >= 0 && (
          <div className="mb-6">
            <div className="mb-2 flex justify-between text-xs font-medium text-slate-500">
              <span>
                {progressIndex + 1} of {COUNTED_STEPS.length}
              </span>
              <span>{Math.round(progress * 100)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-[#2563EB]" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        )}

        {step === "welcome" && (
          <WelcomeStep onNext={() => setStep(forward("welcome"))} onLogin={onLogin} />
        )}

        {step === "household" && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold text-slate-900">{stepConfig("household").title}</h2>
            <HouseholdPicker
              adults={householdAdults}
              childrenCount={householdChildren}
              onAdultsChange={(n) => {
                setHouseholdAdults(n);
                setHouseholdMembers(syncHouseholdMembers(n, householdChildren, householdMembers));
              }}
              onChildrenChange={(n) => {
                setHouseholdChildren(n);
                setHouseholdMembers(syncHouseholdMembers(householdAdults, n, householdMembers));
              }}
            />
            <StickyNav onBack={() => setStep(back("household"))} onNext={() => setStep(forward("household"))} />
          </div>
        )}

        {step === "stats" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">{stepConfig("stats").title}</h2>
              <p className="mt-2 leading-relaxed text-slate-600">{stepConfig("stats").hint}</p>
            </div>
            <NumberStep
              title={STATS_FIELDS.age.title}
              hint={STATS_FIELDS.age.hint}
              value={age}
              onChange={setAge}
              min={13}
              max={120}
              suffix="years"
              embedded
            />
            <ChoiceStep
              title={STATS_FIELDS.sex.title}
              hint={STATS_FIELDS.sex.hint}
              options={SEX_OPTIONS}
              value={sex}
              onChange={setSex}
              embedded
            />
            <HeightStep
              feet={heightFeet}
              inches={heightInches}
              onFeetChange={setHeightFeet}
              onInchesChange={setHeightInches}
              embedded
            />
            <WeightStep
              value={weightValue}
              unit={weightUnit}
              onValueChange={setWeightValue}
              onUnitChange={setWeightUnit}
              embedded
            />
            <ChoiceStep
              title={STATS_FIELDS.activity.title}
              hint={STATS_FIELDS.activity.hint}
              options={ACTIVITY_OPTIONS}
              value={activity}
              onChange={setActivity}
              embedded
            />
            <StickyNav
              onBack={() => setStep(back("stats"))}
              onNext={() => setStep(forward("stats"))}
              nextDisabled={!canContinueStats}
            />
          </div>
        )}

        {step === "goal" && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold text-slate-900">{stepConfig("goal").title}</h2>
            <p className="text-slate-600">{stepConfig("goal").hint}</p>
            <div className="flex flex-col gap-3">
              {GOAL_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setGoal(o.id);
                    setStep(forward("goal"));
                  }}
                  className={`min-h-[56px] rounded-2xl border-2 px-4 py-3 text-left text-base font-semibold ${
                    goal === o.id
                      ? "border-[#2563EB] bg-blue-50 text-blue-900"
                      : "border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <StickyNav onBack={() => setStep(back("goal"))} />
          </div>
        )}

        {step === "meals" && (
          <div className="space-y-6">
            <MealPatternSection
              eatenMeals={eatenMeals}
              snacksPerDay={snacksPerDay}
              onEatenMealsChange={setEatenMeals}
              onSnacksPerDayChange={setSnacksPerDay}
            />
            <ProteinPreferenceSection
              value={proteinPreference}
              onChange={setProteinPreference}
              goal={goal}
              weightKg={bodyStats?.weightKg ?? 0}
              heightCm={bodyStats?.heightCm ?? 0}
              eatenMeals={eatenMeals}
              snacksPerDay={snacksPerDay}
            />
            <StickyNav
              onBack={() => setStep(back("meals"))}
              onNext={() => setStep(forward("meals"))}
              nextDisabled={eatenMeals.length === 0}
            />
          </div>
        )}

        {step === "avoid" && (
          <div className="space-y-5">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">{stepConfig("avoid").title}</h2>
              <p className="mt-1 text-sm text-slate-500">{stepConfig("avoid").hint}</p>
            </div>
            <TopicBody topic="avoid" draft={draft} onChange={setDraft} ctx={topicCtx} />
            <StickyNav onBack={() => setStep(back("avoid"))} onNext={() => setStep(forward("avoid"))} />
          </div>
        )}

        {step === "summary" && previewTargets && goal && bodyStats && (
          <div className="space-y-5 pb-8">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">{stepConfig("summary").title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                The more you like, dislike, or rate meals, the smarter and more personalized your
                plans become over time.
              </p>
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white px-5 py-5">
              <p className="text-sm font-medium text-slate-500">Daily target</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {previewTargets.calories.toLocaleString()}{" "}
                <span className="text-lg font-semibold text-slate-500">kcal</span>
              </p>
              <p className="mt-2 text-sm font-semibold text-slate-700">
                {previewTargets.protein}g protein · {eatenMeals.length + snacksPerDay} meals/day
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {motivationForGoal(goal, previewTargets.calories, previewTargets.protein)}
              </p>
              <button
                type="button"
                disabled={!canFinish}
                onClick={() => setStep(forward("summary"))}
                className="mt-5 min-h-[56px] w-full rounded-2xl bg-[#2563EB] py-3 text-lg font-semibold text-white disabled:opacity-40"
              >
                Looks good
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenSettingsAfter(true);
                  setStep(forward("summary"));
                }}
                className="mt-3 w-full text-sm font-semibold text-[#2563EB] underline-offset-2 hover:underline"
              >
                Save your account
              </button>
            </section>

            <StickyNav onBack={() => setStep(back("summary"))} />
          </div>
        )}

        {step === "choice" && (
          <ChoiceScreen
            onBasic={() => finish(true)}
            onPersonalized={() => {
              setChoice("personalized");
              setStep("personalize");
            }}
            onBack={() => setStep(back("choice"))}
          />
        )}

        {step === "personalize" && (
          <PersonalizeQuestions
            topics={personalizeTopics}
            draft={draft}
            onChange={setDraft}
            ctx={topicCtx}
            onFinish={(answered, skipped) => finish(false, answered, skipped)}
            onBack={() => setStep("choice")}
            initial={start?.step === "personalize" ? progressRef.current : undefined}
            onProgress={onProgress}
          />
        )}
      </div>
    </div>
  );
}

function WelcomeStep({ onNext, onLogin }: { onNext: () => void; onLogin?: () => void }) {
  // Fits one phone screen (375×667) without scrolling, including the optional-questions line.
  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-slate-200/80 bg-white px-5 py-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{stepConfig("welcome").title}</h1>
        <div className="mt-3 space-y-3 text-[15px] leading-snug text-slate-600">
          <p>
            DailyPlate builds a meal plan around your goals and sizes each meal to fit your targets.
          </p>
          <p>
            It's flexible. Swap any meal you don't want, and the more you rate and use your meals,
            the more personal your plan gets.
          </p>
          <p>
            There's no perfect diet. The best plan is one you can keep doing, so give it a few
            weeks. Consistency is what makes results show.
          </p>
          <p className="text-sm font-medium text-slate-700">{QUESTIONS_OPTIONAL_LINE}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onNext}
        className="min-h-[52px] w-full rounded-2xl bg-[#2563EB] py-3 text-lg font-semibold text-white shadow-md"
      >
        Get started
      </button>
      {onLogin && (
        <button
          type="button"
          onClick={onLogin}
          className="min-h-[44px] w-full rounded-2xl py-2 text-sm font-semibold text-slate-600"
        >
          I already have an account — log in
        </button>
      )}
    </div>
  );
}

const measurementInputClass =
  "min-h-[64px] w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-center text-3xl font-semibold text-slate-900 outline-none focus:border-[#2563EB]";

function HeightStep({
  feet,
  inches,
  onFeetChange,
  onInchesChange,
  embedded = false,
}: {
  feet: string;
  inches: string;
  onFeetChange: (v: string) => void;
  onInchesChange: (v: string) => void;
  embedded?: boolean;
}) {
  return (
    <div className="space-y-3">
      <h2 className={embedded ? "text-base font-semibold text-slate-900" : "text-2xl font-bold text-slate-900"}>
        Height
      </h2>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-2 block text-center text-sm font-semibold text-slate-600">Feet</label>
          <input
            type="number"
            inputMode="numeric"
            min={3}
            max={8}
            value={feet}
            onChange={(e) => onFeetChange(e.target.value)}
            placeholder="5"
            aria-label="Height in feet"
            className={measurementInputClass}
          />
          <p className="mt-2 text-center text-sm font-medium text-slate-500">ft</p>
        </div>
        <div>
          <label className="mb-2 block text-center text-sm font-semibold text-slate-600">Inches</label>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={11}
            value={inches}
            onChange={(e) => onInchesChange(e.target.value)}
            placeholder="10"
            aria-label="Height in inches"
            className={measurementInputClass}
          />
          <p className="mt-2 text-center text-sm font-medium text-slate-500">in</p>
        </div>
      </div>
    </div>
  );
}

function WeightStep({
  value,
  unit,
  onValueChange,
  onUnitChange,
  embedded = false,
}: {
  value: string;
  unit: WeightUnit;
  onValueChange: (v: string) => void;
  onUnitChange: (u: WeightUnit) => void;
  embedded?: boolean;
}) {
  function handleUnitChange(next: WeightUnit) {
    if (next === unit) return;
    const kg = weightKgFromInput(value, unit);
    if (kg !== null) onValueChange(kgToDisplayWeight(kg, next));
    onUnitChange(next);
  }

  return (
    <div className="space-y-3">
      <h2 className={embedded ? "text-base font-semibold text-slate-900" : "text-2xl font-bold text-slate-900"}>
        Weight
      </h2>
      <div
        className="flex rounded-2xl border-2 border-slate-200 bg-slate-100 p-1"
        role="group"
        aria-label="Weight unit"
      >
        {(["lbs", "kg"] as const).map((u) => (
          <button
            key={u}
            type="button"
            onClick={() => handleUnitChange(u)}
            className={`min-h-[44px] flex-1 rounded-xl text-sm font-semibold ${
              unit === u ? "bg-white text-blue-900 shadow-sm" : "text-slate-600"
            }`}
          >
            {u}
          </button>
        ))}
      </div>
      <div className="relative">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          placeholder={unit === "lbs" ? "160" : "72"}
          aria-label={`Weight in ${unit}`}
          className={`${measurementInputClass} pr-16`}
        />
        <span className="pointer-events-none absolute right-5 top-1/2 -translate-y-1/2 text-lg font-semibold text-slate-400">
          {unit}
        </span>
      </div>
    </div>
  );
}

function NumberStep({
  title,
  hint,
  value,
  onChange,
  min,
  max,
  suffix,
  embedded = false,
}: {
  title: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  suffix: string;
  embedded?: boolean;
}) {
  return (
    <div className="space-y-3">
      <h2 className={embedded ? "text-base font-semibold text-slate-900" : "text-2xl font-bold text-slate-900"}>
        {title}
      </h2>
      {!embedded && <p className="text-slate-600">{hint}</p>}
      <div className="relative">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`${min}–${max}`}
          className="min-h-[56px] w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-2xl font-semibold text-slate-900 outline-none focus:border-[#2563EB]"
        />
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400">
          {suffix}
        </span>
      </div>
    </div>
  );
}

function ChoiceStep<T extends string>({
  title,
  hint,
  options,
  value,
  onChange,
  embedded = false,
}: {
  title: string;
  hint: string;
  options: { id: T; label: string; recommended?: boolean }[];
  value: T | null;
  onChange: (v: T) => void;
  embedded?: boolean;
}) {
  return (
    <div className="space-y-3">
      <h2 className={embedded ? "text-base font-semibold text-slate-900" : "text-2xl font-bold text-slate-900"}>
        {title}
      </h2>
      {!embedded && <p className="text-slate-600">{hint}</p>}
      <div className="flex flex-col gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={`min-h-[48px] rounded-2xl border-2 px-4 py-2.5 text-left text-sm font-semibold ${
              value === o.id
                ? "border-[#2563EB] bg-blue-50 text-blue-900"
                : "border-slate-200 bg-white text-slate-800"
            }`}
          >
            {o.label}
            {o.recommended ? " · Recommended" : ""}
          </button>
        ))}
      </div>
    </div>
  );
}

function StickyNav({
  onBack,
  onNext,
  nextDisabled,
}: {
  onBack: () => void;
  onNext?: () => void;
  nextDisabled?: boolean;
}) {
  return (
    <div className="sticky bottom-0 -mx-4 mt-8 border-t border-slate-200 bg-[#f5f5f4] px-4 py-3">
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[52px] flex-1 rounded-2xl border-2 border-slate-200 bg-white py-3 font-semibold text-slate-700"
        >
          Back
        </button>
        {onNext && (
          <button
            type="button"
            disabled={nextDisabled}
            onClick={onNext}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#2563EB] py-3 font-semibold text-white disabled:opacity-40"
          >
            Continue
          </button>
        )}
      </div>
    </div>
  );
}
