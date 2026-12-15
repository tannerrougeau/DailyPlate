import { useMemo, useState } from "react";
import {
  AMOUNTS,
  estimate,
  HOME_OIL_CHOICES,
  HOME_PLACE,
  mainsFor,
  OIL_NOTE,
  PLACES,
  portionLabel,
  RESTAURANT_ENTRY_NOTE,
  SAUCES,
  SIDES,
  SIZES,
  type Estimate,
  type EstimatePick,
  type EstimatePlace,
  type EstimateSize,
  type HomeOil,
} from "@/utils/quickEstimate";

const chip = (on: boolean) =>
  `min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
  }`;

const amountText = (n: number) => (n === 0.5 ? "½" : n === 1.5 ? "1½" : String(n));

/**
 * F6 / L9 quick estimate: place → main item (amount and size) → sides → sauces → result.
 * `home` fixes the place to home-cooked (L9).
 */
export function QuickEstimatePanel({ home, onLog }: { home?: boolean; onLog: (e: Estimate) => void }) {
  const [place, setPlace] = useState<EstimatePlace | null>(home ? HOME_PLACE.id : null);
  const [mainId, setMainId] = useState<string | null>(null);
  const [times, setTimes] = useState(1);
  const [size, setSize] = useState<EstimateSize>("regular");
  const [sides, setSides] = useState<EstimatePick[]>([]);
  const [sauces, setSauces] = useState<EstimatePick[]>([]);
  // L9: home-cooked asks; nothing is assumed.
  const [homeOil, setHomeOil] = useState<HomeOil | null>(null);
  const mains = useMemo(() => (place ? mainsFor(place) : []), [place]);
  const main = mains.find((m) => m.id === mainId) ?? null;
  const result = place
    ? estimate({ place, main: mainId ? { id: mainId, times } : null, size, sides, sauces, homeOil: homeOil ?? "none" })
    : null;

  const toggle = (list: EstimatePick[], set: (l: EstimatePick[]) => void, id: string) =>
    set(list.some((p) => p.id === id) ? list.filter((p) => p.id !== id) : [...list, { id, times: 1 }]);

  if (!place) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Where's it from?</p>
        <div className="flex flex-wrap gap-2">
          {PLACES.map((p) => (
            <button key={p.id} type="button" className={chip(false)} onClick={() => setPlace(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!home && (
        <button type="button" onClick={() => { setPlace(null); setMainId(null); }} className="text-sm font-semibold text-[#2563EB]">
          ← {PLACES.find((p) => p.id === place)?.label}
        </button>
      )}
      <section className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Main item</p>
        <div className="flex flex-wrap gap-2">
          {mains.map((m) => (
            <button key={m.id} type="button" className={chip(m.id === mainId)} onClick={() => setMainId(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </section>
      {main && (
        <>
          <section className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">How much? <span className="font-normal text-slate-500">({portionLabel(main)} each)</span></p>
            <div className="flex flex-wrap gap-2">
              {AMOUNTS.map((n) => (
                <button key={n} type="button" className={chip(times === n)} onClick={() => setTimes(n)}>
                  {amountText(n)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((s) => (
                <button key={s.id} type="button" className={chip(size === s.id)} onClick={() => setSize(s.id)}>
                  {s.label}
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">Sides</p>
            <div className="flex flex-wrap gap-2">
              {SIDES().map((s) => (
                <button key={s.id} type="button" className={chip(sides.some((p) => p.id === s.id))} onClick={() => toggle(sides, setSides, s.id)}>
                  {s.label}
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-2">
            <p className="text-sm font-semibold text-slate-800">Sauces and extras</p>
            <div className="flex flex-wrap gap-2">
              {SAUCES().map((s) => (
                <button key={s.id} type="button" className={chip(sauces.some((p) => p.id === s.id))} onClick={() => toggle(sauces, setSauces, s.id)}>
                  {s.label} <span className="font-normal text-slate-500">({portionLabel(s)})</span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
      {result && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-base font-bold text-slate-900">
            About {Math.round(result.calories / 10) * 10} kcal · {Math.round(result.protein)} g protein
          </p>
          <p className="text-xs text-slate-600">
            {Math.round(result.carbs)} g carbs · {Math.round(result.fat)} g fat · from USDA entries
          </p>
          {!home && result.oil > 0 && <p className="text-xs text-slate-600">{OIL_NOTE}</p>}
          {!home && result.fatIncluded && <p className="text-xs text-slate-600">{RESTAURANT_ENTRY_NOTE}</p>}
          {home && (
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-800">Cooked with oil or butter?</p>
              <div className="flex flex-wrap gap-2">
                {HOME_OIL_CHOICES.map((c) => (
                  <button key={c.id} type="button" className={chip(homeOil === c.id)} onClick={() => setHomeOil(c.id)}>
                    {c.label}
                  </button>
                ))}
              </div>
              {result.oil > 0 && <p className="text-xs text-slate-600">Includes about {Math.round(result.oil / 5) * 5} kcal of oil or butter.</p>}
            </div>
          )}
          <button
            type="button"
            disabled={home && homeOil == null}
            onClick={() => onLog(result)}
            className="min-h-[48px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-50"
          >
            Log this estimate
          </button>
        </section>
      )}
    </div>
  );
}
