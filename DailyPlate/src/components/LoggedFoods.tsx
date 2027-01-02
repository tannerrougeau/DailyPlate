import type { LoggedFood } from "@/types";

/** What was eaten, on a day that no longer changes (D8). */
export function LoggedFoods({ foods }: { foods: LoggedFood[] | undefined }) {
  if (!foods?.length) return <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">Its foods weren&apos;t saved with this log.</p>;
  return (
    <ul aria-label="What you ate" className="border-t border-slate-100 px-4 py-3 text-sm text-slate-700">
      {foods.map((f, i) => (
        <li key={i} className="py-0.5">
          {f.name}
          <span className="text-xs tabular-nums text-slate-500">
            {" "}
            · {Math.round(f.amount * 100) / 100} {f.unit}
            {f.calories != null && ` · ${Math.round(f.calories)} kcal`}
          </span>
        </li>
      ))}
    </ul>
  );
}
