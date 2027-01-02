import { useState } from "react";
import { X } from "lucide-react";
import { choiceChip } from "@/components/choiceChip";
import { FoodSearchPanel } from "@/components/FoodSearchPanel";
import { useAppStore } from "@/store/useAppStore";
import type { FoodItem } from "@/utils/foodTypes";
import { BERRIES, findBerry, saysBerries, withUnit } from "@/utils/snackFoodPick";
import { snackUnitText, type SnackFood } from "@/utils/snackFoods";

const NONE: SnackFood[] = [];
const FAILED = "Couldn't get that food's portions. Check your connection and try again.";

/** Settings → Snacks (F7): any snack, or only the foods the user picks. Applies right away. */
export function SnackSettings() {
  const from = useAppStore((s) => s.userProfile?.snackFrom) ?? "any";
  const foods = useAppStore((s) => s.userProfile?.snackFoods) ?? NONE;
  const setSnackFoods = useAppStore((s) => s.setSnackFoods);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** A new search box after each food added. */
  const [added, setAdded] = useState(0);

  async function add(find: () => Promise<SnackFood | null>) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const food = await find().catch(() => null);
    setBusy(false);
    if (!food) return setMessage(FAILED);
    const now = useAppStore.getState().userProfile?.snackFoods ?? NONE;
    setSnackFoods("picked", [...now.filter((f) => f.id !== food.id), food]);
    setMessage(`${food.name} added.`);
    setAdded((n) => n + 1);
  }

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-lg font-semibold text-slate-900">Snacks</h3>
        <p className="text-sm text-slate-500">Plan snacks from:</p>
      </div>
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
                    onClick={() => {
                      setMessage(null);
                      setSnackFoods("picked", foods.filter((x) => x.id !== f.id));
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FoodSearchPanel
            key={added}
            noLabel
            paged
            secondary
            onPick={(food: FoodItem) => void add(() => withUnit(food))}
            first={(query) => saysBerries(query) && <BerryOffers disabled={busy} onPick={(b) => void add(() => findBerry(b))} />}
          />
          <p role="status" className="text-sm text-slate-600">
            {busy ? "Adding…" : message}
          </p>
        </>
      )}
    </section>
  );
}

/** "berries" can be several foods, so it asks which. */
export function BerryOffers({ disabled, onPick }: { disabled?: boolean; onPick: (berry: (typeof BERRIES)[number]) => void }) {
  return (
    <div className="mt-2" aria-label="Which berries?" role="group">
      <p className="text-xs text-slate-500">Which berries?</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {BERRIES.map((b) => (
          <button key={b.label} type="button" disabled={disabled} className={choiceChip(false)} onClick={() => onPick(b)}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}
