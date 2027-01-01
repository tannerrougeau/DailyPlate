/** One serving of a recipe, on its page in Recipes. */
export function NutritionDetails({ calories, protein, carbs, fat, fiber }: { calories: number; protein: number; carbs: number; fat: number; fiber: number }) {
  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <h3 className="text-sm font-semibold text-slate-800">Macronutrients</h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-slate-600">
        <MacroStat label="Protein" value={protein} />
        <MacroStat label="Carbs" value={carbs} />
        <MacroStat label="Fat" value={fat} />
        <MacroStat label="Fiber" value={fiber} />
      </dl>
      <p className="mt-2 text-sm font-semibold tabular-nums text-slate-900">{calories} kcal</p>
    </div>
  );
}

function MacroStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      {label} <span className="font-semibold tabular-nums text-slate-800">{value}g</span>
    </div>
  );
}
