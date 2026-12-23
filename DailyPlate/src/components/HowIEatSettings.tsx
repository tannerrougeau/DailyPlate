import type { ReactNode } from "react";
import { choiceChip } from "@/components/choiceChip";
import { useAppStore } from "@/store/useAppStore";
import type { UserProfile } from "@/types/profile";
import { ASSUME_MEALS_LABEL, ASSUMED_SLOTS, DEFAULT_ASSUME_TIMES, assumeOn } from "@/utils/assumedMeals";
import {
  AUTO_SIDES_HINT,
  BUDGET_OPTIONS,
  COOKING_AMOUNT_OPTIONS,
  COOKING_LIMIT_OPTIONS,
  MEAL_SOURCE_OPTIONS,
  MEAL_SOURCE_SLOTS,
  type FitAnswers,
} from "@/utils/fitYourLife";

export { choiceChip };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-slate-800">{label}</p>
      <div className="mt-1.5 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Settings → How I eat: the "fit your life" answers, all optional. Tapping a selected choice
 * clears it (back to the default). Applies right away; `onApplied` lets the sheet sync its form.
 */
export function HowIEatSettings({ onApplied }: { onApplied?: (profile: UserProfile) => void }) {
  const profile = useAppStore((s) => s.userProfile);
  const setFitAnswers = useAppStore((s) => s.setFitAnswers);
  const setPlanSetting = useAppStore((s) => s.setPlanSetting);
  if (!profile) return null;
  const apply = (answers: FitAnswers) => {
    const next = setFitAnswers(answers);
    if (next) onApplied?.(next);
  };
  const sources = profile.mealSources ?? {};
  const limits = profile.cookingLimits ?? [];
  return (
    <section className="space-y-4 border-b border-slate-100 pb-5">
      <div>
        <h3 className="text-base font-semibold text-slate-900">How I eat</h3>
        <p className="text-xs text-slate-500">Optional. Your plan works either way.</p>
      </div>
      <AssumeMealsRow />
      {MEAL_SOURCE_SLOTS.map((slot) => (
        <Row key={slot} label={capitalize(slot)}>
          {MEAL_SOURCE_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={sources[slot] === o.id}
              className={choiceChip(sources[slot] === o.id)}
              onClick={() => apply({ mealSources: { ...sources, [slot]: sources[slot] === o.id ? undefined : o.id } })}
            >
              {o.id === "buy" ? "Buy" : o.label}
            </button>
          ))}
        </Row>
      ))}
      <Row label="How much cooking works for you?">
        {COOKING_AMOUNT_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={profile.cookingAmount === o.id}
            className={choiceChip(profile.cookingAmount === o.id)}
            onClick={() => apply({ cookingAmount: profile.cookingAmount === o.id ? undefined : o.id })}
          >
            {o.label}
          </button>
        ))}
      </Row>
      <Row label="Add sides automatically">
        {([true, false] as const).map((on) => (
          <button
            key={String(on)}
            type="button"
            aria-pressed={(profile.autoAddSides === true) === on}
            className={choiceChip((profile.autoAddSides === true) === on)}
            onClick={() => {
              setPlanSetting("autoAddSides", on, on ? "Sides added automatically" : "Sides suggested, not added");
              const next = useAppStore.getState().userProfile;
              if (next) onApplied?.(next);
            }}
          >
            {on ? "On" : "Off"}
          </button>
        ))}
      </Row>
      <p className="-mt-2 text-xs text-slate-500">{AUTO_SIDES_HINT}</p>
      <Row label="Food budget?">
        {BUDGET_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={profile.budget === o.id}
            className={choiceChip(profile.budget === o.id)}
            onClick={() => apply({ budget: profile.budget === o.id ? undefined : o.id })}
          >
            {o.label}
          </button>
        ))}
      </Row>
      <Row label="Anything that limits cooking?">
        {COOKING_LIMIT_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={limits.includes(o.id)}
            className={choiceChip(limits.includes(o.id))}
            onClick={() =>
              apply({ cookingLimits: limits.includes(o.id) ? limits.filter((l) => l !== o.id) : [...limits, o.id] })
            }
          >
            {o.label}
          </button>
        ))}
      </Row>
    </section>
  );
}

/** D11: one row, "Count meals as eaten after set times", with the breakfast and lunch times under it. */
export function AssumeMealsRow() {
  const profile = useAppStore((s) => s.userProfile);
  const setProfileFields = useAppStore((s) => s.setProfileFields);
  if (!profile) return null;
  return <AssumeMealsRowView profile={profile} setProfileFields={setProfileFields} />;
}

export function AssumeMealsRowView({
  profile,
  setProfileFields,
}: {
  profile: UserProfile;
  setProfileFields: (fields: Partial<UserProfile>, what: string) => unknown;
}) {
  const on = assumeOn(profile);
  return (
    <div className="rounded-2xl border border-slate-200" data-setting="assume-meals">
      <label className="flex min-h-[48px] items-center justify-between gap-3 px-3 text-sm font-medium text-slate-800">
        <span>{ASSUME_MEALS_LABEL}</span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) =>
            setProfileFields(
              { assumeMeals: e.target.checked },
              e.target.checked ? "Meals count as eaten after set times" : "Meals count only when you mark them",
            )
          }
          className="h-5 w-5 shrink-0 accent-[#2563EB]"
        />
      </label>
      {on && (
        <div className="space-y-2 border-t border-slate-100 px-3 py-2.5">
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {ASSUMED_SLOTS.map((slot) => (
              <label key={slot} className="flex items-center gap-2 text-sm text-slate-700">
                {capitalize(slot)} after
                <input
                  type="time"
                  value={profile.assumeTimes?.[slot] ?? DEFAULT_ASSUME_TIMES[slot]}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setProfileFields(
                      { assumeTimes: { ...(profile.assumeTimes ?? {}), [slot]: e.target.value } },
                      `${capitalize(slot)} counts as eaten after ${e.target.value}`,
                    );
                  }}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-sm"
                />
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Breakfast and lunch you haven&apos;t marked by then count as eaten as planned and turn grey. Tap one to
            unmark it. Dinner is never counted this way.
          </p>
        </div>
      )}
    </div>
  );
}
