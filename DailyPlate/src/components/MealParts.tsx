import type { LoggedFood } from "@/types";
import { shortName } from "@/utils/foodName";

/** B6: the foods of a logged meal, under its name. Nothing for a single food, which is the name already. */
export function MealParts({ foods }: { foods: LoggedFood[] | undefined }) {
  if (!foods || foods.length < 2) return null;
  return <span className="mt-0.5 block break-words text-xs text-slate-500">{foods.map((f) => shortName(f.name)).join(" · ")}</span>;
}
