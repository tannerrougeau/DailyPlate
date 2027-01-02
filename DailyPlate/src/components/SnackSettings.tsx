import { X } from "lucide-react";
import { choiceChip } from "@/components/choiceChip";
import { FoodListBox } from "@/components/FoodListBox";
import { useAppStore } from "@/store/useAppStore";
import type { FoodMatch } from "@/utils/foodList";
import { withUnit } from "@/utils/snackFoodPick";
import { snackUnitText, type SnackFood } from "@/utils/snackFoods";

const NONE: SnackFood[] = [];

/** Settings → Snacks (F7): any snack, or only the foods the user picks. Applies right away. */
export function SnackSettings() {
  const from = useAppStore((s) => s.userProfile?.snackFrom) ?? "any";
  const foods = useAppStore((s) => s.userProfile?.snackFoods) ?? NONE;
  const setSnackFoods = useAppStore((s) => s.setSnackFoods);

  /** Each with its usual unit from USDA; the ones without one stay to change. */
  async function add(matches: FoodMatch[]): Promise<FoodMatch[]> {
    const found = await Promise.all(matches.map((m) => withUnit(m.food!, m.name).catch(() => null)));
    const added = found.filter((f) => f != null);
    const now = useAppStore.getState().userProfile?.snackFoods ?? NONE;
    if (added.length > 0) setSnackFoods("picked", [...now.filter((f) => !added.some((a) => a.id === f.id)), ...added]);
    return matches.filter((_, i) => found[i] == null);
  }

  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-500">Plan snacks from:</p>
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "any", label: "Any snack" },
            { id: "picked", label: "Only foods I pick" },
          ] as const
        ).map((o) => (
          <button key={o.id} type="button" aria-pressed={from === o.id} className={choiceChip(from === o.id)} onClick={() => setSnackFoods(o.id, foods)}>
            {o.label}
          </button>
        ))}
      </div>
      {from === "picked" && (
        <>
          {foods.length === 0 ? (
            <p className="text-sm text-slate-600">Add a food to start. Until then, any snack is planned.</p>
          ) : (
            <ul className="space-y-2" aria-label="Foods for snacks">
              {foods.map((f) => (
                <li key={f.id} className="flex items-center gap-2 rounded-xl border border-slate-200 pl-3">
                  <span className="min-w-0 flex-1 py-2 text-sm font-semibold text-slate-800">
                    {f.name}
                    <span className="block text-xs font-normal text-slate-500">
                      {snackUnitText(f)} · {Math.round(f.food.calories)} kcal
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-400"
                    onClick={() => setSnackFoods("picked", foods.filter((x) => x.id !== f.id))}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FoodListBox kind="snack" placeholder="kiwi, apples and berries" onAdd={add} />
        </>
      )}
    </section>
  );
}
