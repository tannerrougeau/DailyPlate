import { useState } from "react";
import { MICROS, type MicroId } from "@/utils/nutrientTargets";

/** On every Nutrition Facts label. The first three always show; the rest open with a tap, or when they were read. */
const ALWAYS: MicroId[] = ["sodium", "saturatedFat", "addedSugar"];
const ON_LABELS: MicroId[] = ["vitaminD", "calcium", "iron", "potassium"];

/** A label's other nutrients (N1). A field left empty is not reported, never 0. */
export function LabelMicroFields({
  values,
  onChange,
  optional,
  className,
}: {
  values: Partial<Record<MicroId, string>>;
  onChange: (id: MicroId, value: string) => void;
  /** Say "optional" in the names. */
  optional?: boolean;
  className: string;
}) {
  const [open, setOpen] = useState(() => Object.entries(values).some(([id, v]) => v !== "" && !ALWAYS.includes(id as MicroId)));
  const shown = MICROS.filter(({ id }) => ALWAYS.includes(id) || (open && (ON_LABELS.includes(id) || values[id] != null)));
  const order = [...ALWAYS, ...ON_LABELS];
  const rank = (id: MicroId) => (order.includes(id) ? order.indexOf(id) : order.length);
  shown.sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <>
      {shown.map(({ id, label, unit }) => (
        <label key={id} className="block">
          <span className="text-[11px] font-medium text-slate-500">
            {label} ({unit}
            {optional ? ", optional" : ""})
          </span>
          <input type="number" min={0} step="any" inputMode="decimal" value={values[id] ?? ""} onChange={(e) => onChange(id, e.target.value)} className={className} />
        </label>
      ))}
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="col-span-full min-h-[40px] text-left text-xs font-semibold text-[#2563EB]">
          More from the label
        </button>
      )}
    </>
  );
}
