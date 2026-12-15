import { useState } from "react";
import { X } from "lucide-react";
import type { GroceryItem, PantryAmount } from "@/types";
import { useOverlayBack } from "@/hooks/useOverlayBack";

const UNITS = ["g", "oz", "lb", "cup", "tbsp", "tsp", "each"];

/**
 * G7: "How much do you have?" for a grocery item. "All of it" keeps the item in the pantry as
 * before; an amount is subtracted so only the shortfall is bought.
 */
export function PantryAmountSheet({
  item,
  current,
  onAllOfIt,
  onSave,
  onClose,
}: {
  item: GroceryItem;
  current: PantryAmount | null;
  onAllOfIt: () => void;
  onSave: (amount: PantryAmount | null) => void;
  onClose: () => void;
}) {
  useOverlayBack(true, onClose);
  const units = UNITS.includes(item.unit.toLowerCase()) ? UNITS : [item.unit, ...UNITS];
  const [qty, setQty] = useState(current ? String(current.quantity) : "");
  const [unit, setUnit] = useState(current?.unit ?? item.unit);
  const n = Number(qty);
  const ok = qty.trim() !== "" && Number.isFinite(n) && n > 0;

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="pantry-amount-title"
        className="relative z-[96] w-full max-w-lg space-y-4 rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="pantry-amount-title" className="text-lg font-bold text-slate-900">
              {item.name}
            </h2>
            <p className="text-sm text-slate-600">How much do you have at home?</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-1 text-slate-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onAllOfIt}
          className="min-h-[48px] w-full rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700"
        >
          Enough for the whole list
        </button>
        <div className="flex items-end gap-2">
          <label className="flex-1 text-sm font-medium text-slate-700">
            Some
            <input
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="e.g. 500"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-base"
            />
          </label>
          <select
            aria-label="Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="rounded-xl border border-slate-200 px-2 py-2.5 text-base"
          >
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-slate-500">We subtract it, so the list shows only what you still need to buy.</p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!ok}
            onClick={() => onSave({ quantity: n, unit })}
            className="min-h-[48px] flex-1 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40"
          >
            Save amount
          </button>
          {current && (
            <button
              type="button"
              onClick={() => onSave(null)}
              className="min-h-[48px] flex-1 rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700"
            >
              Clear
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
