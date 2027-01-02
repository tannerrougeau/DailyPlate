import { useMemo, useState } from "react";
import { Package, Plus, X } from "lucide-react";
import { AmountFields } from "@/components/AmountFields";
import { FoodListBox } from "@/components/FoodListBox";
import { usePantryRemoval } from "@/components/PantryUndoToast";
import { useOverlayBack } from "@/hooks/useOverlayBack";
import { useAppStore } from "@/store/useAppStore";
import { pantryWord } from "@/utils/foodList";
import { pantryAmountLabel } from "@/utils/grocery";
import { pantryItems, type PantryItem } from "@/utils/pantry";

/** G8: the foods on hand, from the Grocery screen or Settings. Changes save at once and the grocery list follows. */
export function PantrySheet({
  onClose,
  inline = false,
}: {
  onClose: () => void;
  /** Wide screens: render beside the grocery list instead of as an overlay. */
  inline?: boolean;
}) {
  useOverlayBack(!inline, onClose);
  const groceryOwnedKeys = useAppStore((s) => s.groceryOwnedKeys);
  const pantryAmounts = useAppStore((s) => s.pantryAmounts);
  const setPantryItem = useAppStore((s) => s.setPantryItem);
  const items = useMemo(() => pantryItems({ groceryOwnedKeys, pantryAmounts }), [groceryOwnedKeys, pantryAmounts]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const { remove, toast } = usePantryRemoval();

  return (
    <div
      className={inline ? "" : "fixed inset-0 z-[86] flex items-end justify-center sm:items-center"}
      role={inline ? undefined : "dialog"}
      aria-modal={inline ? undefined : true}
      aria-labelledby={inline ? undefined : "pantry-title"}
    >
      {!inline && <button type="button" aria-label="Close pantry" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />}
      <section
        aria-labelledby="pantry-title"
        className={
          inline
            ? "flex flex-col rounded-3xl border border-slate-200 bg-white p-5"
            : "relative z-[87] flex max-h-[88dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
        }
      >
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50">
              <Package className="h-4 w-4 text-amber-700" aria-hidden />
            </span>
            <h2 id="pantry-title" className="text-lg font-bold text-slate-900">
              Pantry
            </h2>
          </div>
          {!inline && (
            <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <p className="mb-4 text-sm text-slate-500">
          Foods you have at home. Your grocery list subtracts the amounts. Without an amount, it counts as enough. Rice, pasta and other grains are dry unless you say cooked.
        </p>

        {adding ? (
          <div className="mb-4 space-y-1">
            <FoodListBox
              kind="pantry"
              placeholder="rice, about 500 g; a dozen eggs"
              onAdd={async (foods) => {
                for (const f of foods) setPantryItem(pantryWord(f), f.amount ?? null);
                return [];
              }}
            />
            <button type="button" onClick={() => setAdding(false)} className="min-h-[44px] px-1 text-sm font-semibold text-slate-600">
              Close
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="mb-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white">
            <Plus className="h-4 w-4" aria-hidden /> Add foods
          </button>
        )}

        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
            Nothing here yet. Add foods, or tap Pantry on a grocery item.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100" aria-label="Foods on hand">
            {items.map((item) => (
              <li key={item.name} className="py-1">
                <div className="flex min-h-[48px] items-center gap-1">
                  <button
                    type="button"
                    aria-expanded={editing === item.name}
                    onClick={() => setEditing(editing === item.name ? null : item.name)}
                    className="min-h-[44px] min-w-0 flex-1 text-left text-sm font-medium text-slate-900"
                  >
                    {item.label}
                    {item.amount && <span className="font-normal tabular-nums text-slate-600"> · {pantryAmountLabel(item.amount)}</span>}
                    <span className="ml-2 text-xs font-semibold text-[#2563EB]">Change</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.label}`}
                    onClick={() => {
                      setEditing(null);
                      remove(item.label, item);
                    }}
                    className="flex h-11 w-11 items-center justify-center text-slate-500"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                {editing === item.name && (
                  <PantryItemForm
                    item={item}
                    onSave={(name, amount) => {
                      setPantryItem(name, amount, item);
                      setEditing(null);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {toast}
    </div>
  );
}

function PantryItemForm({ item, onSave }: { item: PantryItem; onSave: (name: string, amount: PantryItem["amount"]) => void }) {
  const [name, setName] = useState(item.label);
  const [amount, setAmount] = useState(item.amount);
  return (
    <form
      className="mb-2 space-y-3 rounded-2xl border border-slate-200 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name.trim(), amount);
      }}
    >
      <label className="block text-sm font-medium text-slate-700">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base" />
      </label>
      <AmountFields value={item.amount} onChange={setAmount} />
      <button type="submit" disabled={!name.trim()} className="min-h-[44px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40">
        Save
      </button>
    </form>
  );
}
