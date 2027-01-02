import type { KitchenEquipmentId, MealSlotId } from "@/types";
import type { IngredientVariety, SnackStyle } from "@/types/profile";
import {
  DEFAULT_COOKING_EVENTS,
  DEFAULT_INGREDIENT_VARIETY,
  DEFAULT_KITCHEN_EQUIPMENT,
  DEFAULT_LEFTOVER_STREAK,
  DEFAULT_MAX_PREP_MINUTES,
  DEFAULT_SHOPPING_TRIPS,
  DEFAULT_SNACK_STYLE,
  DEFAULT_WEEKLY_PREP_SLOT,
  PROTEIN_SOURCE_PREF_OPTIONS,
} from "@/utils/planningPrefs";

function toggleId<T extends string>(list: T[], id: T): T[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export type PlanningPrefsValue = {
  shoppingTripsPerWeek: number;
  cookingEventsPerWeek: number;
  maxLeftoverStreakDays: number;
  ingredientVariety: IngredientVariety;
  maxPrepMinutes: number | null;
  weeklyMealPrepSlot: MealSlotId | null;
  snackStyle: SnackStyle;
  preferredProteinSources: string[];
  avoidedProteinSources: string[];
  foodsToAvoid: string;
  kitchenEquipment: KitchenEquipmentId[];
};

export function defaultPlanningPrefsValue(): PlanningPrefsValue {
  return {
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
  };
}

type PrefProps = { value: PlanningPrefsValue; onChange: (next: PlanningPrefsValue) => void };

/** Whole-food or packaged snacks. */
export function SnackStylePref({ value, onChange }: PrefProps) {
  const patch = (partial: Partial<PlanningPrefsValue>) => onChange({ ...value, ...partial });
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Snack style</h3>
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "whole_food" as const, label: "Whole-food" },
            { id: "packaged" as const, label: "Packaged" },
            { id: "both" as const, label: "Both" },
          ] as const
        ).map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => patch({ snackStyle: o.id })}
            className={`min-h-[44px] rounded-full border-2 px-4 text-sm font-semibold ${
              value.snackStyle === o.id
                ? "border-[#2563EB] bg-blue-50 text-blue-900"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Proteins to plan more often. */
export function LikedProteinsPref({ value, onChange }: PrefProps) {
  const patch = (partial: Partial<PlanningPrefsValue>) => onChange({ ...value, ...partial });
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Proteins you like</h3>
      <p className="text-sm text-slate-500">Leave empty for all.</p>
      <div className="flex flex-wrap gap-2">
        {PROTEIN_SOURCE_PREF_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() =>
              patch({ preferredProteinSources: toggleId(value.preferredProteinSources, o.id) })
            }
            className={`min-h-[44px] rounded-full border-2 px-3.5 text-sm font-semibold ${
              value.preferredProteinSources.includes(o.id)
                ? "border-[#2563EB] bg-blue-50 text-blue-900"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Proteins never planned. */
export function SkippedProteinsPref({ value, onChange }: PrefProps) {
  const patch = (partial: Partial<PlanningPrefsValue>) => onChange({ ...value, ...partial });
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Proteins to skip</h3>
      <div className="flex flex-wrap gap-2">
        {PROTEIN_SOURCE_PREF_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() =>
              patch({ avoidedProteinSources: toggleId(value.avoidedProteinSources, o.id) })
            }
            className={`min-h-[44px] rounded-full border-2 px-3.5 text-sm font-semibold ${
              value.avoidedProteinSources.includes(o.id)
                ? "border-rose-400 bg-rose-50 text-rose-900"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}
