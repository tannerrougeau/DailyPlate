import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { AmountFields } from "@/components/AmountFields";
import { choiceChip } from "@/components/choiceChip";
import { MicButton, MicHint, useDictation } from "@/components/Dictation";
import { FoodResults } from "@/components/FoodSearchPanel";
import { useAppStore } from "@/store/useAppStore";
import { avoidWord, matchFoodList, matchFoods, pantryWord, type FoodMatch } from "@/utils/foodList";
import { OFFLINE_MESSAGE, SEARCH_FAILED_MESSAGE, searchFoods } from "@/utils/foodSearch";
import { pantryLabel } from "@/utils/grains";
import { pantryAmountLabel } from "@/utils/grocery";
import { splitPantryList } from "@/utils/pantryList";
import { BERRIES, berryFood, snackFoodName } from "@/utils/snackFoodPick";

const MAX_CHARS = 300;

/** Snack foods and foods to avoid (Q8), or foods at home (G8). */
type ListKind = "snack" | "avoid" | "pantry";

/** What a chip says: the snack food's short name, or the word kept in a list of foods to avoid or at home. */
export function matchLabel(m: FoodMatch, kind: ListKind): string {
  if (kind === "pantry") return pantryLabel(pantryWord(m));
  if (kind === "avoid") {
    const word = avoidWord(m);
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return m.name ?? (m.food ? snackFoodName(m.food) : m.said);
}

/** Ready to add: a snack needs a food with its numbers; a food to avoid or at home only needs its word. */
const ready = (m: FoodMatch, kind: ListKind) => !m.askBerries && (kind !== "snack" || m.food != null);

/**
 * Q8: Describe it for a list of foods in Settings. A plain list, typed or spoken, is split and matched with the food
 * search; nothing is added before the user confirms. No AI.
 */
export function FoodListBox({
  kind,
  placeholder,
  onAdd,
}: {
  kind: ListKind;
  placeholder: string;
  /** Adds the confirmed foods; returns the ones it couldn't add. */
  onAdd: (foods: FoodMatch[]) => Promise<FoodMatch[]>;
}) {
  const myFoods = useAppStore((s) => s.myFoods);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [matches, setMatches] = useState<FoodMatch[]>([]);
  const boxRef = useRef<HTMLInputElement>(null);
  const boxId = useId();
  const mic = useDictation({ text, setText, max: MAX_CHARS, busy, onMessage: setMessage });

  async function find() {
    if (busy || text.trim().length < 2) return;
    mic.cancel();
    setBusy(true);
    setMessage(null);
    const search = (q: string) => searchFoods(q, { myFoods });
    const found = kind === "pantry" ? await matchFoods(splitPantryList(text), search) : await matchFoodList(text, search, { askBerries: kind === "snack" });
    setBusy(false);
    setText("");
    boxRef.current?.blur();
    setMatches((m) => [...m, ...found.filter((f) => !m.some((x) => x.said.toLowerCase() === f.said.toLowerCase()))]);
    if (found.some((f) => f.outcome.offline)) setMessage(OFFLINE_MESSAGE);
    else if (found.some((f) => f.outcome.failed)) setMessage(SEARCH_FAILED_MESSAGE);
  }

  const change = (m: FoodMatch, to: Partial<FoodMatch>) => setMatches((all) => all.map((x) => (x === m ? { ...m, ...to } : x)));

  async function pickBerry(m: FoodMatch, berry: (typeof BERRIES)[number]) {
    setBusy(true);
    setMessage(null);
    const food = await berryFood(berry);
    setBusy(false);
    if (food) change(m, { food, name: berry.label, askBerries: false });
    else setMessage(SEARCH_FAILED_MESSAGE);
  }

  async function add() {
    const adding = matches.filter((m) => ready(m, kind));
    setBusy(true);
    setMessage(null);
    const failed = await onAdd(adding);
    setBusy(false);
    setMatches((all) => all.filter((m) => !adding.includes(m) || failed.includes(m)));
    setMessage(failed.length > 0 ? `Couldn't add ${failed.map((m) => matchLabel(m, kind)).join(", ")}. Try again, or pick another match.` : null);
  }

  return (
    <div className="rounded-2xl border border-slate-200 p-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <label htmlFor={boxId} className="block text-sm font-semibold text-slate-900">
          Describe it
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id={boxId}
            ref={boxRef}
            value={text}
            onChange={(e) => {
              mic.cancel();
              setText(e.target.value);
            }}
            maxLength={MAX_CHARS}
            placeholder={mic.listening ? "Listening…" : placeholder}
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-[#2563EB]"
          />
          <MicButton mic={mic} box={boxRef} />
          <button
            type="submit"
            disabled={busy || text.trim().length < 2}
            className="min-h-[44px] shrink-0 rounded-xl border border-[#2563EB] px-4 text-sm font-semibold text-[#2563EB] disabled:opacity-40"
          >
            Find
          </button>
        </div>
        <MicHint mic={mic} />
      </form>
      {matches.length > 0 && (
        <FoodMatches
          kind={kind}
          matches={matches}
          busy={busy}
          onRemove={(m) => setMatches((all) => all.filter((x) => x !== m))}
          onChange={change}
          onBerry={(m, b) => void pickBerry(m, b)}
          onAdd={() => void add()}
        />
      )}
      <p role="status" className="mt-1 text-xs text-slate-600">
        {busy ? "Finding…" : message}
      </p>
    </div>
  );
}

/** The matches as chips: tap one to change it, ✕ to leave it out. */
export function FoodMatches({
  kind,
  matches,
  busy,
  onRemove,
  onChange,
  onBerry,
  onAdd,
}: {
  kind: ListKind;
  matches: FoodMatch[];
  busy?: boolean;
  onRemove: (m: FoodMatch) => void;
  onChange: (m: FoodMatch, to: Partial<FoodMatch>) => void;
  onBerry: (m: FoodMatch, berry: (typeof BERRIES)[number]) => void;
  onAdd: () => void;
}) {
  // G8: one food is a food search, so its results are shown right away.
  const [open, setOpen] = useState<string | null>(kind === "pantry" && matches.length === 1 ? matches[0]!.said : null);
  if (matches.length === 0) return null;
  const count = matches.filter((m) => ready(m, kind)).length;
  const changing = matches.find((m) => m.said === open);
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-slate-500">Is this right? Tap a food to change it{kind === "pantry" ? " or its amount" : ""}.</p>
      <ul className="flex flex-wrap gap-2" aria-label="Foods to check">
        {matches.map((m) => (
          <li key={m.said} className={`flex items-center rounded-xl border ${ready(m, kind) ? "border-[#2563EB] bg-blue-50" : "border-dashed border-amber-500"}`}>
            <button type="button" aria-expanded={open === m.said} onClick={() => setOpen(open === m.said ? null : m.said)} className="min-h-[44px] pl-3 text-left text-sm font-semibold text-slate-900">
              {matchLabel(m, kind)}
              {m.amount && <span className="font-normal text-slate-600"> · {pantryAmountLabel(m.amount)}</span>}
              {m.askBerries ? <span className="font-normal text-slate-600"> · pick one</span> : !m.food && <span className="font-normal text-slate-600"> · no match</span>}
            </button>
            <button type="button" aria-label={`Leave out ${matchLabel(m, kind)}`} onClick={() => onRemove(m)} className="flex h-11 w-10 items-center justify-center text-slate-500">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {matches.filter((m) => m.askBerries).map((m) => (
        <BerryOffers key={m.said} disabled={busy} onPick={(b) => onBerry(m, b)} />
      ))}
      {changing && kind === "pantry" && <AmountFields key={`amount ${changing.said}`} value={changing.amount ?? null} onChange={(amount) => onChange(changing, { amount })} />}
      {changing && !changing.askBerries && (
        <FoodResults
          key={changing.said}
          query={changing.said}
          outcome={changing.outcome}
          paged
          onPick={(food) => {
            onChange(changing, { food, changed: true, name: undefined });
            setOpen(null);
          }}
        />
      )}
      {count > 0 && (
        <button type="button" disabled={busy} onClick={onAdd} className="min-h-[44px] w-full rounded-xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-40">
          Add {count} {count === 1 ? "food" : "foods"}
        </button>
      )}
    </div>
  );
}

/** "berries" can be several foods, so it asks which. */
export function BerryOffers({ disabled, onPick }: { disabled?: boolean; onPick: (berry: (typeof BERRIES)[number]) => void }) {
  return (
    <div aria-label="Which berries?" role="group">
      <p className="text-xs text-slate-500">Which berries?</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {BERRIES.map((b) => (
          <button key={b.label} type="button" disabled={disabled} className={choiceChip(false)} onClick={() => onPick(b)}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A list of foods to avoid: what's in it, each with ✕, and Describe it to add more. */
export function AvoidList({ items, onRemove, onAdd }: { items: { key: string; label: string }[]; onRemove: (key: string) => void; onAdd: (words: string[]) => void }) {
  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Avoided foods">
          {items.map((i) => (
            <li key={i.key} className="flex items-center rounded-xl border border-rose-300 bg-rose-50 pl-3 text-sm font-semibold text-rose-900">
              {i.label}
              <button type="button" aria-label={`Remove ${i.label}`} onClick={() => onRemove(i.key)} className="flex h-11 w-10 items-center justify-center">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <FoodListBox
        kind="avoid"
        placeholder="mushrooms, olives and pork"
        onAdd={async (foods) => {
          onAdd(foods.map(avoidWord));
          return [];
        }}
      />
    </div>
  );
}
