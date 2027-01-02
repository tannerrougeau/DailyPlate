import { useState } from "react";
import { X } from "lucide-react";
import type { GroceryItem, PantryAmount } from "@/types";
import { AmountFields } from "@/components/AmountFields";
import { useOverlayBack } from "@/hooks/useOverlayBack";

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
  const [amount, setAmount] = useState(current);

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
        <AmountFields label="Some" value={current} defaultUnit={item.unit} onChange={setAmount} />
        <p className="text-xs text-slate-500">We subtract it, so the list shows only what you still need to buy.</p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!amount}
            onClick={() => onSave(amount)}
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
