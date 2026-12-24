import { X } from "lucide-react";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import type { BiologicalSex } from "@/types/profile";
import { nutrientNumbers, partialText, type NutrientRow } from "@/utils/dayNutrients";

const GROUPS: { title: string; ids: NutrientRow["id"][] }[] = [
  { title: "Calories and macros", ids: ["calories", "protein", "carbs", "fat", "fiber"] },
  { title: "Minerals", ids: ["calcium", "iron", "potassium", "magnesium", "zinc"] },
  { title: "Vitamins", ids: ["vitaminA", "vitaminC", "vitaminD", "vitaminE", "vitaminK", "vitaminB12", "folate"] },
  { title: "Limits", ids: ["sodium", "saturatedFat", "addedSugar"] },
];

/** The bar runs to 1½ times the target, so going past it still shows. */
const BAR_SPAN = 1.5;

function NutrientBar({ row }: { row: NutrientRow }) {
  const pct = (n: number) => (row.target > 0 ? Math.min(100, (n / (row.target * BAR_SPAN)) * 100) : 0);
  const logged = pct(row.logged);
  const planned = pct(row.logged + row.planned) - logged;
  return (
    <div className="relative mt-1.5 h-2" aria-hidden>
      <div className="flex h-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {logged > 0 && <div className="h-full shrink-0 rounded-r-sm bg-[#2563EB]" style={{ width: `${logged}%` }} />}
        {planned > 0 && <div className="h-full min-w-0 rounded-r-sm bg-blue-300" style={{ width: `${planned}%` }} />}
      </div>
      <div className="absolute -inset-y-0.5 w-0.5 bg-slate-700" style={{ left: `${100 / BAR_SPAN}%` }} />
    </div>
  );
}

function NutrientItem({ row }: { row: NutrientRow }) {
  const partial = partialText(row);
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-slate-900">{row.label}</span>
        {row.status && <span className="shrink-0 text-xs font-medium text-slate-600">{row.status}</span>}
      </div>
      <NutrientBar row={row} />
      <p className="mt-1.5 text-xs tabular-nums text-slate-600">{nutrientNumbers(row)}</p>
      {partial && <p className="text-xs text-slate-500">{partial}</p>}
    </li>
  );
}

/** N1: how today's food compares with personal nutrient targets. */
export function DayDetailsSheet({ rows, sex, onClose }: { rows: NutrientRow[]; sex: BiologicalSex; onClose: () => void }) {
  useOverlayBack(true, onClose);
  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-details-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 id="day-details-title" className="text-lg font-bold text-slate-900">Day details</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-4 rounded-sm bg-[#2563EB]" aria-hidden /> So far
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-4 rounded-sm bg-blue-300" aria-hidden /> Still planned
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-0.5 bg-slate-700" aria-hidden /> Target or limit
              </span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close day details"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title} className="pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
              <ul className="divide-y divide-slate-100">
                {g.ids.map((id) => {
                  const row = rows.find((r) => r.id === id);
                  return row ? <NutrientItem key={id} row={row} /> : null;
                })}
              </ul>
            </section>
          ))}
          <div className="mt-4 space-y-1 text-xs leading-relaxed text-slate-500">
            <p>Targets are for your age and sex. Pregnancy and breastfeeding aren't included.</p>
            {sex === "unspecified" && <p>Your sex isn't set, so the higher target is used.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
