import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import type { BiologicalSex } from "@/types/profile";
import { mealAmountText, nutrientNumbers, partialText, type MealDetail, type NutrientRow } from "@/utils/dayNutrients";
import { keepInPlace } from "@/utils/scrollAnchor";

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

const MAIN = GROUPS[0]!.ids;
const MORE = GROUPS.slice(1).flatMap((g) => g.ids);

/** One meal: planned and eaten side by side. The bold column is the one that counts in the day's totals. */
export function MealNutrients({ meal, rows, startOpen = false }: { meal: MealDetail; rows: NutrientRow[]; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const counts = { planned: meal.state === "planned", eaten: meal.state === "eaten" };
  const cell = (on: boolean) => `py-1 pl-2 text-right ${on ? "font-semibold text-slate-900" : "text-slate-500"}`;
  return (
    <section aria-label={`${meal.label}: ${meal.name}`} className="rounded-2xl border border-slate-200 p-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{meal.label}</p>
      <h4 className="break-words text-sm font-bold text-slate-900">{meal.name}</h4>
      {meal.insteadOf && <p className="text-xs text-slate-500">Instead of {meal.insteadOf}</p>}
      <table className="mt-1 w-full table-fixed text-xs tabular-nums">
        <thead>
          <tr className="text-slate-500">
            <th scope="col" className="w-2/5 py-1 text-left font-medium">
              <span className="sr-only">Nutrient</span>
            </th>
            <th scope="col" className="py-1 pl-2 text-right font-medium">Planned</th>
            <th scope="col" className="py-1 pl-2 text-right font-medium">{meal.state === "skipped" ? "Skipped" : "Eaten"}</th>
          </tr>
        </thead>
        <tbody>
          {[...MAIN, ...(open ? MORE : [])].map((id) => {
            const row = rows.find((r) => r.id === id)!;
            return (
              <tr key={id} className="border-t border-slate-100">
                <th scope="row" className="py-1 text-left font-medium text-slate-700">{row.label}</th>
                <td className={cell(counts.planned)}>{mealAmountText(id, row.unit, meal.planned?.[id])}</td>
                <td className={cell(counts.eaten)}>{mealAmountText(id, row.unit, meal.eaten?.[id])}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button
        type="button"
        aria-expanded={open}
        onClick={(e) => keepInPlace(e.currentTarget, () => setOpen((v) => !v))}
        className="mt-1 flex min-h-[40px] w-full items-center justify-between text-left text-sm font-semibold text-[#2563EB]"
      >
        {open ? "Hide vitamins, minerals and limits" : "Vitamins, minerals and limits"}
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
    </section>
  );
}

/** N1: each of today's meals, planned and eaten, then how the day compares with personal nutrient targets. */
export function DayDetailsSheet({ meals, rows, sex, onClose }: { meals: MealDetail[]; rows: NutrientRow[]; sex: BiologicalSex; onClose: () => void }) {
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
          {meals.length > 0 && (
            <div className="space-y-2 pt-4">
              <h3 className="text-base font-bold text-slate-900">Meals</h3>
              <p className="text-xs text-slate-500">Bold counts toward the day. – means not reported or nothing to show; + means some of the food doesn&apos;t report it.</p>
              {meals.map((m) => (
                <MealNutrients key={m.key} meal={m} rows={rows} />
              ))}
            </div>
          )}
          <h3 className="pt-6 text-base font-bold text-slate-900">Day's totals</h3>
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
          {GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title} className="pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h4>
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
