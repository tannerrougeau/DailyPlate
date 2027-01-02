import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { AdjustServingsSheet } from "@/components/AdjustServingsSheet";
import { MealBuilder, type FoodListHandle } from "@/components/MealBuilder";
import { ScanButton } from "@/components/ScanButton";
import { ScanPanel } from "@/components/ScanPanel";
import type { FoodItem } from "@/utils/foodTypes";
import { isSavedMeal, sameName, savedMealItem, savedMeals } from "@/utils/savedMeals";
import { keepInPlace } from "@/utils/scrollAnchor";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { allRecipes } from "@/recipes/recipePool";
import { useAppStore } from "@/store/useAppStore";
import type { LogMeal, MealTrackingEntry } from "@/types";
import { isBeverageRecipe } from "@/utils/beverages";
import {
  commonSnackItems,
  recentSnacks,
  snackItemFood,
  snackItemFromRecipe,
  snackItemFromSaved,
  snackLogEntry,
  type SnackItem,
} from "@/utils/snackItems";

/**
 * L2: log a snack as it's eaten. Describe it and Scan come first, as in the meal sheets; recent, saved and
 * common items, snack recipes and a custom entry open with a tap, and search is last. An item logs right away,
 * or joins the list once there are foods in it.
 */
export function AddSnackSheet({
  dateKey,
  remaining,
  onClose,
  onLogged,
}: {
  dateKey: string;
  /** Calories and protein left today, for the fit line after picking a found food. */
  remaining?: { calories: number; protein: number };
  onClose: () => void;
  onLogged: LogMeal;
}) {
  useOverlayBack(true, onClose);
  const snackLogs = useAppStore((s) => s.snackLogs);
  const savedSnacks = useAppStore((s) => s.savedSnacks);
  const userRecipes = useAppStore((s) => s.userRecipes);
  const saveSnack = useAppStore((s) => s.saveSnack);
  const [open, setOpen] = useState<string | null>(null);
  const [scanFile, setScanFile] = useState<File | null>(null);
  /** A scan adds its foods to the list. */
  const list = useRef<FoodListHandle>(null);
  const [adjusting, setAdjusting] = useState<SnackItem | null>(null);
  const [name, setName] = useState("");
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [saveForReuse, setSaveForReuse] = useState(true);

  // L9: tracking-only meals come first.
  const recent = useMemo(() => {
    const meals = savedMeals(savedSnacks).map(savedMealItem);
    return [...meals, ...recentSnacks(snackLogs).filter((r) => !meals.some((m) => sameName(m.name, r.name)))];
  }, [snackLogs, savedSnacks]);
  const saved = useMemo(() => savedSnacks.map((s) => (isSavedMeal(s) ? savedMealItem(s) : snackItemFromSaved(s))), [savedSnacks]);
  const common = useMemo(() => commonSnackItems(), []);
  const recipes = useMemo(
    () =>
      allRecipes(userRecipes)
        .filter((r) => r.mealSlots.includes("snack") && !isBeverageRecipe(r))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
        .map(snackItemFromRecipe),
    [userRecipes],
  );

  function finish(entry: MealTrackingEntry, also?: MealTrackingEntry[]) {
    onLogged(entry, also);
    onClose();
  }
  const log = (item: SnackItem, servings = 1) => finish(snackLogEntry(dateKey, item, servings));

  const customOk = name.trim() !== "" && Number(kcal) > 0 && Number(protein) >= 0 && protein.trim() !== "";

  function saveCustom(addFood: ((food: FoodItem) => void) | null) {
    if (!customOk) return;
    const snack = {
      name: name.trim(),
      calories: Math.round(Number(kcal)),
      protein: Math.round(Number(protein)),
      carbs: carbs.trim() ? Math.round(Number(carbs)) : undefined,
      fat: fat.trim() ? Math.round(Number(fat)) : undefined,
    };
    const item = saveForReuse ? snackItemFromSaved(saveSnack(snack)) : snackItemFromSaved({ ...snack, id: "custom" });
    if (!addFood) return log(item, 1);
    addFood(snackItemFood({ ...item, key: item.key === "saved:custom" ? `custom:${snack.name}` : item.key }));
    for (const clear of [setName, setKcal, setProtein, setCarbs, setFat]) clear("");
    setOpen(null);
  }

  const lists: [string, SnackItem[]][] = [
    ["Recent", recent],
    ["Saved", saved],
    ["Common items", common],
  ];

  /** The options below Describe it and Scan. list.hasFoods: a tap adds to the list instead of logging. */
  function options(list: { hasFoods: boolean; addFood: (food: FoodItem) => void }) {
    const toggle = (id: string) => (e: React.MouseEvent<HTMLElement>) =>
      keepInPlace(e.currentTarget, () => setOpen((o) => (o === id ? null : id)));
    const items = (title: string, all: SnackItem[]) => (
      <div>
        <p className="px-1 text-xs text-slate-500">{list.hasFoods ? "Tap to add 1 serving to the list." : "Tap to log 1 serving."}</p>
        <ul className="mt-1 divide-y divide-slate-100" aria-label={title}>
          {all.map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!list.hasFoods) return log(item);
                  list.addFood(snackItemFood(item));
                  setOpen(null);
                }}
                className="flex min-h-[52px] min-w-0 flex-1 flex-col justify-center px-1 py-1.5 text-left hover:bg-slate-50"
              >
                <span className="break-words text-sm font-semibold text-slate-900">{item.name}</span>
                <span className="text-xs tabular-nums text-slate-500">
                  {item.servingLabel} · {Math.round(item.nutrition.calories)} kcal · {Math.round(item.nutrition.protein)}g protein
                </span>
              </button>
              {!list.hasFoods && (
                <button type="button" onClick={() => setAdjusting(item)} className="shrink-0 px-2 text-xs font-semibold text-[#2563EB]">
                  Adjust
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
    const shown = lists.filter(([, all]) => all.length > 0);
    const small = "block min-h-[40px] text-sm font-semibold text-[#2563EB]";
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {shown.map(([title]) => (
            <button
              key={title}
              type="button"
              aria-expanded={open === title}
              onClick={toggle(title)}
              className={`min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${
                open === title ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
              }`}
            >
              {title}
            </button>
          ))}
        </div>
        {shown.map(([title, all]) => open === title && <div key={title}>{items(title, all)}</div>)}
        {recipes.length > 0 && (
          <button type="button" aria-expanded={open === "recipes"} onClick={toggle("recipes")} className={small}>
            {open === "recipes" ? "Hide snack recipes" : "Snack recipes"}
          </button>
        )}
        {open === "recipes" && items("Snack recipes", recipes)}
        <button type="button" aria-expanded={open === "custom"} onClick={toggle("custom")} className={small}>
          {open === "custom" ? "Hide custom entry" : "Custom entry"}
        </button>
        {open === "custom" && customForm(list.hasFoods ? list.addFood : null)}
      </div>
    );
  }

  const customForm = (addFood: ((food: FoodItem) => void) | null) => (
    <div className="rounded-2xl border border-slate-200 p-3">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name"
        className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-[#2563EB]"
      />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <NumberField label="Calories" value={kcal} onChange={setKcal} />
        <NumberField label="Protein (g)" value={protein} onChange={setProtein} />
        <NumberField label="Carbs (g, optional)" value={carbs} onChange={setCarbs} />
        <NumberField label="Fat (g, optional)" value={fat} onChange={setFat} />
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={saveForReuse} onChange={(e) => setSaveForReuse(e.target.checked)} />
        Save for reuse
      </label>
      <button
        type="button"
        disabled={!customOk}
        onClick={() => saveCustom(addFood)}
        className="mt-2 min-h-[44px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
      >
        {addFood ? "Add to the list" : "Log snack"}
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[92] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-labelledby="add-snack-title"
        className="relative z-[93] flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Today</p>
            <h2 id="add-snack-title" className="mt-0.5 text-lg font-bold text-slate-900">
              Add snack
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
          {scanFile && (
            <div className="pb-4">
              <ScanPanel
                file={scanFile}
                dateKey={dateKey}
                slot="snack"
                onAdd={(foods) => {
                  list.current?.addScanned(foods);
                  setScanFile(null);
                }}
                onDone={() => setScanFile(null)}
              />
            </div>
          )}
          {/* Hidden, not removed, during a scan: the foods already added stay in the list. */}
          <div className={scanFile ? "hidden" : "pb-4"}>
            <MealBuilder
              ref={list}
              dateKey={dateKey}
              slot="snack"
              snack
              target={remaining ?? null}
              forLabel="for what's left today"
              onLog={finish}
              readyToType
              scan={<ScanButton onPhoto={setScanFile} />}
              otherWays={options}
            />
          </div>
        </div>
      </section>

      {adjusting && (
        <AdjustServingsSheet
          title={adjusting.name}
          servingGrams={adjusting.servingGrams}
          onChoose={(servings) => log(adjusting, servings)}
          onClose={() => setAdjusting(null)}
        />
      )}
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <input
        type="number"
        min={0}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-[#2563EB]"
      />
    </label>
  );
}
