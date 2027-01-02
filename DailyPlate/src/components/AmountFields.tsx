import { useState } from "react";
import type { PantryAmount } from "@/types";

const UNITS = ["g", "kg", "oz", "lb", "cup", "tbsp", "tsp", "ml", "each"];

/** G7: an optional amount, as a number and a unit. Empty means no amount. */
export function AmountFields({ label = "Amount (optional)", value, defaultUnit = "g", onChange }: { label?: string; value: PantryAmount | null; defaultUnit?: string; onChange: (amount: PantryAmount | null) => void }) {
  const [text, setText] = useState(value ? String(Math.round(value.quantity * 100) / 100) : "");
  const [unit, setUnit] = useState(value?.unit ?? defaultUnit);
  const [units] = useState(() => [...new Set([value?.unit ?? defaultUnit, defaultUnit, ...UNITS])]);
  function change(nextText: string, nextUnit: string) {
    setText(nextText);
    setUnit(nextUnit);
    const n = Number(nextText.replace(",", "."));
    onChange(nextText.trim() !== "" && Number.isFinite(n) && n > 0 ? { quantity: n, unit: nextUnit } : null);
  }
  return (
    <div className="flex items-end gap-2">
      <label className="min-w-0 flex-1 text-sm font-medium text-slate-700">
        {label}
        <input
          inputMode="decimal"
          value={text}
          onChange={(e) => change(e.target.value, unit)}
          placeholder="e.g. 500"
          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base"
        />
      </label>
      <select aria-label="Unit" value={unit} onChange={(e) => change(text, e.target.value)} className="min-h-[44px] rounded-xl border border-slate-200 px-2 text-base">
        {units.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>
    </div>
  );
}
