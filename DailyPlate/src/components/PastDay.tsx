import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { LoggedFoods } from "@/components/LoggedFoods";
import { MealLines } from "@/components/MealLines";
import { MealParts } from "@/components/MealParts";
import { SaveChoices } from "@/components/SaveChoices";
import { SaveMealButton } from "@/components/SaveMealButton";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import type { MealSlotId, MealTrackingEntry, PlannedMeal } from "@/types";
import { isDescribedLog, loggedTitle, reopenMeal } from "@/utils/eatenMeal";
import { shownExtra, shownMeal } from "@/utils/loggedDish";
import { linesOfMeal, logsOutsideMeals } from "@/utils/mealLines";
import { formatServings, hasNoNutrition, loggedNutrition, servingsOf } from "@/utils/mealTracking";
import { SLOT_LABELS } from "@/utils/planningPrefs";
import { mealDisplayName } from "@/utils/recipeDisplay";

type Opened = { entry: MealTrackingEntry; title: string; lines: MealTrackingEntry[]; slot: MealSlotId | undefined };

/** D15: a day that's over, as it was logged. Nothing here changes it (D8); a made meal can still be saved (B6). */
export function PastDay({ meals, tracking, logs }: { meals: PlannedMeal[]; tracking: Partial<Record<MealSlotId, MealTrackingEntry>> | undefined; logs: MealTrackingEntry[] }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const extras = logsOutsideMeals(logs, meals);
  return (
    <>
      {meals.length + extras.length === 0 && (
        <p className="rounded-2xl border border-slate-200/80 bg-white px-4 py-6 text-center text-sm text-slate-500">Nothing was planned or logged this day.</p>
      )}
      <ul className="flex flex-col gap-2.5">
        {meals.map((planned) => {
          const { meal, entry, lines } = shownMeal(planned, tracking?.[planned.slot], linesOfMeal(logs, planned.slot));
          const n = loggedNutrition(meal, entry);
          const made = entry != null && n != null && isDescribedLog(entry, meal);
          const title = entry && made ? loggedTitle(entry, meal) : mealDisplayName(meal);
          const savable = made && !hasNoNutrition(n);
          return (
            <li key={meal.slot}>
              <PastCard
                label={SLOT_LABELS[meal.slot]}
                title={title}
                state={!entry ? "Not logged" : !n ? "Skipped" : made ? "Eaten" : `Eaten, ${formatServings(servingsOf(entry))}`}
                eaten={n != null}
                amounts={n && { calories: n.calories, protein: n.protein }}
                entry={made ? entry : undefined}
                lines={lines}
                slot={meal.slot}
                savable={savable}
                onOpen={entry && made ? () => setOpened({ entry, title, lines, slot: meal.slot }) : undefined}
              />
            </li>
          );
        })}
        {extras.map((log) => {
          const { entry, lines } = shownExtra(log);
          const title = loggedTitle(entry);
          const made = !entry.slot && isDescribedLog(entry);
          return (
            <li key={entry.loggedAt}>
              <PastCard
                label={entry.slot === "snack" ? "Snack" : "Extra meal"}
                title={title}
                state="Eaten"
                eaten
                amounts={{ calories: entry.calories ?? 0, protein: entry.protein ?? 0 }}
                entry={entry}
                lines={lines}
                slot={undefined}
                savable={made && (entry.foods?.length ?? 0) > 1}
                onOpen={made ? () => setOpened({ entry, title, lines, slot: undefined }) : undefined}
              />
            </li>
          );
        })}
      </ul>
      {opened && createPortal(<PastMealSheet {...opened} onClose={() => setOpened(null)} />, document.body)}
    </>
  );
}

function PastCard({
  label,
  title,
  state,
  eaten,
  amounts,
  entry,
  lines,
  slot,
  savable,
  onOpen,
}: {
  label: string;
  title: string;
  state: string;
  eaten: boolean;
  amounts: { calories: number; protein: number } | null;
  /** A made meal or a food: its parts are listed. */
  entry?: MealTrackingEntry;
  lines: MealTrackingEntry[];
  slot: MealSlotId | undefined;
  savable: boolean;
  onOpen?: () => void;
}) {
  const body = (
    <>
      <span className="flex items-center gap-1 text-xs font-semibold text-slate-500">
        {label} · {state}
        {eaten && <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden />}
      </span>
      <span className={`mt-0.5 block break-words text-sm font-bold ${eaten ? "text-slate-900" : "text-slate-500"}`}>{title}</span>
      {entry && <MealParts foods={entry.foods} />}
      {amounts && (
        <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
          {Math.round(amounts.calories)} kcal · {Math.round(amounts.protein)}g protein
        </span>
      )}
    </>
  );
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {onOpen ? (
        <button type="button" onClick={onOpen} className="block w-full px-3 py-2.5 text-left">
          {body}
        </button>
      ) : (
        <div className="px-3 py-2.5">{body}</div>
      )}
      <MealLines entries={lines} />
      {savable && entry && (
        <div className="border-t border-slate-100 px-3 py-1">
          <SaveMealButton entry={entry} title={title} slot={slot} />
        </div>
      )}
    </article>
  );
}

/** A made meal from a past day: its foods to look at, and the two ways to save it. */
export function PastMealSheet({ entry, title, lines, slot, onClose }: Opened & { onClose: () => void }) {
  useOverlayBack(true, onClose);
  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="past-meal-title"
        className="relative z-[93] max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <h2 id="past-meal-title" className="break-words text-lg font-bold text-slate-900">
              {title}
            </h2>
            <p className="text-xs text-slate-500">
              {entry.calories ?? 0} kcal · {entry.protein ?? 0}g protein. This day is over, so its log doesn't change.
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-4 pb-3">
          <SaveChoices log={entry} name={title} slot={slot} lines={() => reopenMeal(entry, title).foods.map((f) => f.line)} />
        </div>
        <LoggedFoods foods={entry.foods} />
        <MealLines entries={lines} />
      </section>
    </div>
  );
}
