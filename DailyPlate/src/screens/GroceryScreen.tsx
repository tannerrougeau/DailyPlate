import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Package,
} from "lucide-react";
import { UsageNote } from "@/components/UsageNote";
import { RollingWeekCalendar } from "@/components/RollingWeekCalendar";
import { ClearDatesButton } from "@/components/ClearDatesButton";
import { cookedMeals } from "@/utils/boughtMeals";
import { batchPrepFor } from "@/utils/batchPrep";
import { useAppStore } from "@/store/useAppStore";
import { applyPantryAmounts, batchAlreadyCooked, buyGrainsDry, groceriesFromMeals, groceryMealsForDay, groceryVolumeLabel, mergeGroceryLists, simplifyGroceryList } from "@/utils/grocery";
import { usePantryRemoval } from "@/components/PantryUndoToast";
import { entriesForRow, ownedFor, pantrySummary } from "@/utils/pantry";
import { PantryAmountSheet } from "@/components/PantryAmountSheet";
import {
  appDay,
  fromDateKey,
  isDateKeyOnOrAfter,
  toDateKey,
  weekDateKeys,
} from "@/utils/date";
import {
  countsFromOverride,
  formatHouseholdCookingLine,
  householdMultiplierFor,
} from "@/utils/household";
import { mealsForDateKey } from "@/utils/mealTracking";
import { PantrySheet } from "@/components/PantrySheet";
import { useIsWide } from "@/hooks/useIsWide";
import type { GroceryItem, IngredientCategory } from "@/types";

const CATEGORY_ORDER: IngredientCategory[] = [
  "Produce",
  "Protein",
  "Dairy",
  "Grains",
  "Pantry",
  "Spices",
];

function weekKeys(week: Date[]): string[] {
  return week.map((d) => toDateKey(d));
}

function formatSelectedDateRange(keys: string[]): string | null {
  if (keys.length === 0) return null;
  const sorted = [...keys].sort();
  const fmt = (key: string) =>
    fromDateKey(key).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (sorted.length === 1) return fmt(sorted[0]!);
  return `${fmt(sorted[0]!)} – ${fmt(sorted[sorted.length - 1]!)}`;
}

function sortByName(rows: GroceryItem[]): GroceryItem[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name));
}

export function GroceryScreen() {
  const dailyPlans = useAppStore((s) => s.dailyPlans);
  const plannedMeals = useAppStore((s) => s.plannedMeals);
  const todayDateKey = useAppStore((s) => s.todayDateKey);
  const mealTracking = useAppStore((s) => s.mealTracking);
  const userProfile = useAppStore((s) => s.userProfile);
  const slotSourceOverrides = useAppStore((s) => s.slotSourceOverrides);
  const purchasedKeys = useAppStore((s) => s.groceryCheckedKeys);
  const savedOwnedKeys = useAppStore((s) => s.groceryOwnedKeys);
  const pantryAmounts = useAppStore((s) => s.pantryAmounts);
  const setPantryItem = useAppStore((s) => s.setPantryItem);
  const pantry = usePantryRemoval();
  const [amountFor, setAmountFor] = useState<GroceryItem | null>(null);
  const todayHouseholdOverride = useAppStore((s) => s.todayHouseholdOverride);
  const groceryNoteDismissed = useAppStore((s) => s.dismissedUsageNotes.grocery);
  const dismissUsageNote = useAppStore((s) => s.dismissUsageNote);
  const selectedDateKeys = useAppStore((s) => s.grocerySelectedDateKeys);
  const toggleGroceryDateSelected = useAppStore((s) => s.toggleGroceryDateSelected);
  const setGrocerySelectedDateKeys = useAppStore((s) => s.setGrocerySelectedDateKeys);
  const togglePurchased = useAppStore((s) => s.toggleGroceryItemChecked);
  const [pantrySheetOpen, setPantrySheetOpen] = useState(false);
  const isWide = useIsWide();
  const [extraFutureWeeks, setExtraFutureWeeks] = useState(0);
  const initialWeekDefaultApplied = useRef(false);

  useEffect(() => {
    const pruned = selectedDateKeys.filter((key) => isDateKeyOnOrAfter(key, todayDateKey));
    if (pruned.length !== selectedDateKeys.length) {
      setGrocerySelectedDateKeys(pruned);
    }
  }, [todayDateKey, selectedDateKeys, setGrocerySelectedDateKeys]);

  useEffect(() => {
    if (initialWeekDefaultApplied.current) return;
    if (selectedDateKeys.length > 0) {
      initialWeekDefaultApplied.current = true;
      return;
    }
    setGrocerySelectedDateKeys(
      weekDateKeys(appDay()).filter((key) => isDateKeyOnOrAfter(key, todayDateKey)),
    );
    initialWeekDefaultApplied.current = true;
  }, [selectedDateKeys.length, setGrocerySelectedDateKeys, todayDateKey]);

  const selectedDateSet = useMemo(() => new Set(selectedDateKeys), [selectedDateKeys]);

  const todayCountsOverride = countsFromOverride(todayHouseholdOverride, todayDateKey);
  const profileMult = useMemo(
    () => householdMultiplierFor(userProfile),
    [userProfile],
  );
  const todayMult = useMemo(
    () => householdMultiplierFor(userProfile, todayCountsOverride),
    [userProfile, todayCountsOverride],
  );

  const groceryDateKeys = useMemo(
    () => selectedDateKeys.filter((key) => isDateKeyOnOrAfter(key, todayDateKey)),
    [selectedDateKeys, todayDateKey],
  );

  const items = useMemo(() => {
    const countedBatches = new Set<string>();
    const lists = groceryDateKeys.map((key) => {
      // Bought meals (usual setting, or an older one-day mark) add nothing to the list.
      // No past days; today only counts meals not yet marked eaten.
      const dayMeals = mealsForDateKey(key, dailyPlans, plannedMeals, todayDateKey);
      const dayTracking = mealTracking[key];
      const meals = cookedMeals(
        groceryMealsForDay(key, todayDateKey, dayMeals, dayTracking),
        userProfile,
        slotSourceOverrides,
        key,
      );
      const mult = key === todayDateKey ? todayMult : profileMult;
      // Same whole-batch amounts as the prep section (each person's portions, every batch day).
      return groceriesFromMeals(
        meals,
        mult,
        (meal) => {
          const prep = batchPrepFor({
            meal,
            dateKey: key,
            todayKey: todayDateKey,
            dailyPlans,
            profile: userProfile,
            todayOverride: todayHouseholdOverride,
          });
          if (!prep) return null;
          // A batch cooked on a past day, or today and already logged, needs nothing more
          // (a skipped cook day doesn't count as cooked).
          const cook = prep.days[0]!;
          if (meal.mealPrep && batchAlreadyCooked({ dateKey: cook.dateKey, slot: cook.meal.slot }, todayDateKey, mealTracking[cook.dateKey])) {
            return [];
          }
          return prep.lines;
        },
        countedBatches,
      );
    });
    // G7: subtract what's at home; only the shortfall is bought.
    return applyPantryAmounts(buyGrainsDry(simplifyGroceryList(mergeGroceryLists(lists))), pantryAmounts);
  }, [
    pantryAmounts,
    todayHouseholdOverride,
    slotSourceOverrides,
    userProfile,
    dailyPlans,
    plannedMeals,
    todayDateKey,
    groceryDateKeys,
    mealTracking,
    profileMult,
    todayMult,
    userProfile?.prioritizeMinProtein,
  ]);

  // G7: a dry grain row is also checked when the cooked rows it stands for were, in a save from before.
  const purchasedSet = useMemo(
    () => new Set([...purchasedKeys, ...items.filter((i) => i.from?.every((key) => purchasedKeys.includes(key))).map((i) => i.key)]),
    [purchasedKeys, items],
  );
  // G7: a row fully covered by a pantry amount counts as in the pantry (shown pre-checked, G6).
  const coveredKeys = useMemo(
    () => items.filter((i) => i.have != null && i.quantity <= 0).map((i) => i.key),
    [items],
  );
  const ownedSet = useMemo(
    () => new Set([...coveredKeys, ...items.filter((i) => ownedFor(i, savedOwnedKeys).length > 0).map((i) => i.key)]),
    [items, savedOwnedKeys, coveredKeys],
  );
  const removeFromPantry = (item: GroceryItem) => pantry.remove(item.name, entriesForRow(item, { groceryOwnedKeys: savedOwnedKeys, pantryAmounts }));

  const groupedItems = useMemo(() => {
    const grouped = items.reduce<Record<string, GroceryItem[]>>((acc, item) => {
      if (!acc[item.category]) acc[item.category] = [];
      acc[item.category]!.push(item);
      return acc;
    }, {});
    for (const category of Object.keys(grouped)) {
      grouped[category] = sortByName(grouped[category]!);
    }
    return grouped;
  }, [items]);

  const sortedCategories = useMemo(() => {
    const present = Object.keys(groupedItems);
    return [
      ...CATEGORY_ORDER.filter((c) => present.includes(c)),
      ...present.filter((c) => !CATEGORY_ORDER.includes(c as IngredientCategory)).sort(),
    ];
  }, [groupedItems]);

  const shoppingTotal = items.length;
  const checkedCount = items.filter(
    (item) => purchasedSet.has(item.key) || ownedSet.has(item.key),
  ).length;
  const progressPct = shoppingTotal > 0 ? (checkedCount / shoppingTotal) * 100 : 0;

  function toggleWeek(week: Date[]) {
    const keys = weekKeys(week).filter((key) => isDateKeyOnOrAfter(key, todayDateKey));
    if (keys.length === 0) return;
    const allSelected = keys.every((k) => selectedDateSet.has(k));
    if (allSelected) {
      setGrocerySelectedDateKeys(selectedDateKeys.filter((k) => !keys.includes(k)));
    } else {
      const next = new Set(selectedDateKeys);
      keys.forEach((k) => next.add(k));
      setGrocerySelectedDateKeys([...next]);
    }
  }

  function selectThisWeek() {
    setGrocerySelectedDateKeys(
      weekDateKeys(appDay()).filter((key) => isDateKeyOnOrAfter(key, todayDateKey)),
    );
  }

  const selectedRangeLabel = formatSelectedDateRange(selectedDateKeys);

  return (
    <div className="mx-auto max-w-lg px-4 pb-32 pt-4 lg:max-w-6xl lg:pb-12">
      <h1 className="mb-2 text-2xl font-bold tracking-tight text-slate-900">Grocery List</h1>
      {!groceryNoteDismissed && (
        <UsageNote
          text="Check items as you shop — they stay on the list. Pantry is always one tap away."
          onDismiss={() => dismissUsageNote("grocery")}
        />
      )}
      <p className="mb-4 text-sm text-slate-500">
        Built from your meal plan. Quantities update as plans change.
      </p>
      {userProfile && (
        <p className="mb-4 card-surface px-4 py-2.5 text-center text-sm font-medium text-slate-700">
          {formatHouseholdCookingLine(userProfile, todayCountsOverride)}
        </p>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
      <div className="min-w-0">
      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={selectThisWeek}
          className="min-h-[44px] rounded-full border-2 border-primary bg-primary/5 px-4 text-sm font-semibold text-primary shadow-sm"
        >
          Select this week
        </button>
        <button
          type="button"
          onClick={() => setPantrySheetOpen(true)}
          className="min-h-[44px] rounded-full border-2 border-amber-200 bg-amber-50 px-4 text-sm font-semibold text-amber-900 lg:hidden"
        >
          Pantry · {pantrySummary({ groceryOwnedKeys: savedOwnedKeys, pantryAmounts })}
        </button>
      </div>
      <p className="mb-4 text-xs leading-relaxed text-slate-500">
        What’s in your pantry is subtracted or checked off.
      </p>

      {selectedRangeLabel && (
        <div className="mb-2 flex items-center justify-center gap-2">
          <p className="text-xs font-medium text-slate-600">{selectedRangeLabel}</p>
          <ClearDatesButton onClear={() => setGrocerySelectedDateKeys([])} />
        </div>
      )}
      <RollingWeekCalendar
        todayDateKey={todayDateKey}
        selectedDateKeys={selectedDateSet}
        selectMode
        onDayClick={(key) => toggleGroceryDateSelected(key)}
        onSelectWeek={toggleWeek}
        extraFutureWeeks={extraFutureWeeks}
        onLoadMoreDates={() => setExtraFutureWeeks((n) => n + 4)}
        dayHasMeals={(key) =>
          mealsForDateKey(key, dailyPlans, plannedMeals, todayDateKey).length > 0
        }
      />

      {items.length === 0 ? (
        <div className="card-surface p-6 text-sm text-slate-500">
          No grocery items for the selected days. Choose more days or generate plans for those
          dates.
        </div>
      ) : (
        <div className="space-y-4">
          {shoppingTotal > 0 && (
            <div className="card-surface px-4 py-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">Shopping progress</p>
                <p className="text-sm tabular-nums text-slate-500">
                  {checkedCount} / {shoppingTotal} checked
                </p>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-success transition-all duration-500 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {checkedCount === shoppingTotal && shoppingTotal > 0 && (
            <div className="card-surface px-4 py-5 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50">
                <Check className="h-5 w-5 text-emerald-600" aria-hidden />
              </div>
              <p className="text-sm font-semibold text-slate-800">All items checked</p>
              <p className="mt-1 text-xs text-slate-500">
                Checked items stay on the list until you generate a new plan.
              </p>
            </div>
          )}

          {sortedCategories.map((category) => {
            const rows = groupedItems[category] ?? [];
            if (rows.length === 0) return null;
            return (
              <section key={category} className="card-surface p-4">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">{category}</h2>
                  <span className="text-xs tabular-nums text-slate-400">{rows.length}</span>
                </div>
                <ul className="space-y-2">
                  {rows.map((item) => (
                    <li key={item.key}>
                      <GroceryItemRow
                        item={item}
                        checked={purchasedSet.has(item.key) || ownedSet.has(item.key)}
                        inPantry={ownedSet.has(item.key)}
                        onToggleChecked={() => {
                          const owned = ownedSet.has(item.key);
                          const purchased = purchasedSet.has(item.key);
                          if (purchased || owned) {
                            if (purchased) for (const key of [item.key, ...(item.from ?? [])]) if (purchasedKeys.includes(key)) togglePurchased(key);
                            if (owned) removeFromPantry(item);
                          } else {
                            togglePurchased(item.key);
                          }
                        }}
                        onMoveToPantry={() => (ownedSet.has(item.key) ? removeFromPantry(item) : setAmountFor(item))}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      </div>
      {isWide && (
        <aside className="lg:sticky lg:top-4">
          <PantrySheet
            inline
            onClose={() => undefined}
          />
        </aside>
      )}
      </div>

      {amountFor && (
        <PantryAmountSheet
          item={amountFor}
          current={pantryAmounts[entriesForRow(amountFor, { groceryOwnedKeys: [], pantryAmounts }).amountKeys[0] ?? ""] ?? null}
          onAllOfIt={() => {
            setPantryItem(amountFor.name, null);
            setAmountFor(null);
          }}
          onSave={(amount) => {
            if (amount) setPantryItem(amountFor.name, amount);
            else removeFromPantry(amountFor);
            setAmountFor(null);
          }}
          onClose={() => setAmountFor(null)}
        />
      )}
      {pantry.toast}
      {pantrySheetOpen && !isWide && (
        <PantrySheet
          onClose={() => setPantrySheetOpen(false)}
        />
      )}
    </div>
  );
}

function GroceryCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-200 active:scale-90 ${
        checked
          ? "border-emerald-500 bg-emerald-500 shadow-sm shadow-emerald-200"
          : "border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50/50"
      }`}
    >
      <Check
        className={`h-4 w-4 text-white transition-all duration-200 ${
          checked ? "scale-100 opacity-100" : "scale-50 opacity-0"
        }`}
        strokeWidth={3}
        aria-hidden
      />
    </button>
  );
}

function GroceryItemRow({
  item,
  checked,
  inPantry,
  onToggleChecked,
  onMoveToPantry,
}: {
  item: GroceryItem;
  checked: boolean;
  inPantry: boolean;
  onToggleChecked: () => void;
  onMoveToPantry: () => void;
}) {
  return (
    <div
      className={`group flex items-center gap-2 rounded-xl border transition-all duration-300 ease-out ${
        inPantry
          ? "border-amber-100 bg-amber-50/40"
          : checked
            ? "border-emerald-100/80 bg-emerald-50/50"
            : "border-slate-100 bg-white hover:border-slate-200 hover:shadow-sm"
      }`}
    >
      <div
        className={`flex min-h-[48px] min-w-0 flex-1 items-center gap-3 px-3 py-2 ${
          checked ? "opacity-75" : ""
        }`}
      >
        <GroceryCheckbox
          checked={checked}
          onChange={onToggleChecked}
          label={checked ? `Mark ${item.name} as not purchased` : `Mark ${item.name} as purchased`}
        />
        <button
          type="button"
          onClick={onToggleChecked}
          className={`min-w-0 flex-1 text-left text-sm leading-snug transition-all duration-300 ${
            checked
              ? "text-slate-400 line-through decoration-slate-300"
              : "text-slate-800"
          }`}
        >
          <span className={checked ? "text-slate-400" : "font-medium text-slate-900"}>
            {item.name}
          </span>
          <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
            {groceryVolumeLabel(item)}
          </span>
        </button>
      </div>
      <button
        type="button"
        onClick={onMoveToPantry}
        title="Move to pantry"
        aria-label={`Move ${item.name} to pantry`}
        className="mr-2 flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-400 opacity-80 transition-all hover:bg-amber-50 hover:text-amber-800 group-hover:opacity-100"
      >
        <Package className="h-3.5 w-3.5" aria-hidden />
        {inPantry ? "In pantry" : "Pantry"}
      </button>
    </div>
  );
}
