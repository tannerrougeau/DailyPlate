import { useEffect, useState } from "react";
import { AdjustServingsSheet } from "@/components/AdjustServingsSheet";
import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { applyPortion, fetchDetails } from "@/utils/foodSearch";
import { fillFacts, type NutrientFacts } from "@/utils/nutrientFacts";

const GRAMS = "grams";

/**
 * After a scan finds or the user picks one food: choose a household portion for generic USDA foods (grams
 * stay an option), then add 1 serving to the list or adjust.
 */
export function FoodPickConfirm({
  food,
  onAdd,
  onBack,
}: {
  food: FoodItem;
  /** Called with the servings and the food as sized (portion or grams applied). */
  onAdd: (servings: number, sized: FoodItem) => void;
  onBack: () => void;
}) {
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [portions, setPortions] = useState<FoodPortion[] | null>(food.generic ? null : []);
  const [facts, setFacts] = useState<NutrientFacts | undefined>();
  const [choice, setChoice] = useState<string>("0");
  const [grams, setGrams] = useState("100");

  useEffect(() => {
    if (!food.generic) return;
    let live = true;
    void fetchDetails(food).then(({ portions: list, nutrients }) => {
      if (!live) return;
      setFacts(nutrients);
      setPortions(list);
      setChoice(list.length > 0 ? "0" : GRAMS);
    });
    return () => {
      live = false;
    };
  }, [food]);

  const sized: FoodItem = (() => {
    if (!food.generic) return food;
    const filled = fillFacts(food, facts);
    if (choice === GRAMS) {
      const g = Number(grams);
      return g > 0 ? applyPortion(filled, { label: `${Math.round(g)} g`, grams: g }) : food;
    }
    const p = portions?.[Number(choice)];
    return p ? applyPortion(filled, p) : food;
  })();

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <p className="text-sm font-semibold text-slate-900">
        {food.name}
        {food.brand ? <span className="font-normal text-slate-500"> · {food.brand}</span> : null}
      </p>

      {food.generic ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          {portions === null ? (
            <span className="text-xs text-slate-500">Loading portions…</span>
          ) : (
            <>
              <label className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Portion</span>
                <select
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-2 text-sm"
                >
                  {portions.map((p, i) => (
                    <option key={p.label} value={String(i)}>
                      {p.label} ({Math.round(p.grams)} g)
                    </option>
                  ))}
                  <option value={GRAMS}>Grams…</option>
                </select>
              </label>
              {choice === GRAMS && (
                <label className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={grams}
                    onChange={(e) => setGrams(e.target.value)}
                    className="min-h-[40px] w-20 rounded-lg border border-slate-200 px-2 text-sm"
                    aria-label="Grams"
                  />
                  <span className="text-xs text-slate-500">g</span>
                </label>
              )}
            </>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500">{food.servingLabel}</p>
      )}

      <p className="mt-2 text-sm tabular-nums text-slate-700">
        {Math.round(sized.calories)} kcal · {Math.round(sized.protein)} g protein
      </p>
      {food.sourceName && food.sourceName !== food.name && (
        <p className="mt-1 text-[11px] text-slate-400">
          {food.source === "usda" ? "USDA" : "Listed as"}: {food.sourceName}
        </p>
      )}
      {food.credit && <p className="mt-1 text-[11px] text-slate-400">Data: {food.credit}</p>}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onAdd(1, sized)}
          disabled={food.generic && portions === null}
          className="min-h-[44px] flex-1 rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
        >
          Add 1 serving to the list
        </button>
        <button
          type="button"
          onClick={() => setAdjustOpen(true)}
          className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
        >
          Adjust
        </button>
        <button type="button" onClick={onBack} className="min-h-[44px] px-2 text-sm font-semibold text-slate-500">
          Back
        </button>
      </div>
      {adjustOpen && (
        <AdjustServingsSheet
          title={food.name}
          servingGrams={sized.servingGrams ?? null}
          onChoose={(servings) => onAdd(servings, sized)}
          onClose={() => setAdjustOpen(false)}
        />
      )}
    </div>
  );
}
