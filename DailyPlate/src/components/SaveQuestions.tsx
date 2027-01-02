import { useAppStore } from "@/store/useAppStore";
import { recentPlaces } from "@/utils/mealPlace";

const choice = (on: boolean) =>
  `min-h-[40px] rounded-xl border px-3 text-sm font-semibold ${on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"}`;

/** B6: where a restaurant item is from, optional. The ones used before are a tap away, the last one first. */
export function PlaceField({ value, onChange }: { value: string; onChange: (place: string) => void }) {
  const saved = useAppStore((s) => s.savedSnacks);
  const places = recentPlaces(saved);
  return (
    <div className="mt-2">
      <p className="mb-1 text-sm text-slate-700">Restaurant name (optional)</p>
      {places.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label="Places you've saved">
          {places.map((p) => (
            <button key={p} type="button" aria-pressed={p === value} onClick={() => onChange(p === value ? "" : p)} className={choice(p === value)}>
              {p}
            </button>
          ))}
        </div>
      )}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={40}
        placeholder="e.g. The Worx"
        aria-label="Restaurant name"
        className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-base"
      />
    </div>
  );
}

/** B6: the saved copy changes only with Update. */
export function UpdateQuestion({ update, onChoose }: { update: boolean | null; onChoose: (update: boolean) => void }) {
  return (
    <div className="mt-2">
      <p className="mb-1 text-sm text-slate-700">Update the saved meal to these amounts?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={update ?? undefined} onClick={() => onChoose(true)} className={choice(update === true)}>
          Update
        </button>
        <button type="button" aria-pressed={update == null ? undefined : !update} onClick={() => onChoose(false)} className={choice(update === false)}>
          Keep old
        </button>
      </div>
    </div>
  );
}
