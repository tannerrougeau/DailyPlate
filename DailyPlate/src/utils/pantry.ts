/**
 * G8: the foods on hand. They're kept as before: an amount in `pantryAmounts` (by name), or, without one, a key in
 * `groceryOwnedKeys` ("Category::name::unit"). A key marked on the grocery list has that row's unit and covers that row;
 * one added by name has no unit and covers every row of that food.
 */
import type { GroceryItem, PantryAmount } from "@/types";
import { grainCovers, grainGrams, grainOf, isDriedBeans, pantryLabel, pantryName } from "@/utils/grains";
import { grainYield } from "@/utils/grainYield";
import { foodWords } from "@/utils/foodWords";
import { firstIngredientOption, gramsPerUnit, normalizeUnit } from "@/utils/ingredientNutrition";

type PantryState = { groceryOwnedKeys: string[]; pantryAmounts: Record<string, PantryAmount> };
/** The saved entries behind one pantry item. */
export type PantryEntries = { ownedKeys: string[]; amountKeys: string[] };
export type PantryItem = PantryEntries & { name: string; label: string; amount: PantryAmount | null };

/** The key a pantry amount is stored under (same as the grocery name match). */
export function pantryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Which grocery rows a food covers ─────────────────────────────────────────

/** How a food is cut, sold or cooked; the food is the same without it. */
const FORM = new Set(
  foodWords(
    "cooked raw dry fresh frozen canned drained shredded sliced slices diced chopped cubed crumbled chunks chunked steamed toasted boneless skinless florets kernels stalks coins pearls fillet pitted halved large small medium mini lean light plain unsweetened sharp extra virgin liquid deli baby rolled microwave smooth creamy crunchy natural organic whey center cut of the for in optional nonfat",
  ),
);
/** Kinds: "onions" covers a red onion, but a yellow onion isn't a red one. */
const KIND = new Set(["white", "red", "yellow", "greek", "cherry", "dark", "kalamata"]);
const NAMED_CHEESE = new Set(["cheddar", "mozzarella", "feta", "parmesan", "swiss", "gruyere", "jack"]);

function foodIdentity(name: string): { core: string; kinds: string[] } {
  const option = firstIngredientOption(name);
  const plain = (/^(beef|chicken|turkey|pork)$/i.test(option) ? name : option)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(low|reduced|fat|sugar)[- ](fat|sodium|sugar|free)\b/gi, " ")
    .replace(/\bin water\b/i, " ");
  const words = foodWords(plain);
  const eggWhite = words.includes("egg") && words.includes("white");
  let core = words.filter((w) => !FORM.has(w) && (eggWhite || !KIND.has(w)));
  const kinds = core.length > 0 && !eggWhite ? words.filter((w) => KIND.has(w)) : [];
  if (core.length === 0) core = words;
  if (core.some((w) => NAMED_CHEESE.has(w))) core = core.filter((w) => w !== "cheese");
  // Canned and fresh tomatoes aren't bought for each other.
  if (core.includes("tomato") && /\bcanned\b/i.test(name)) core = [...core, "canned"];
  // Dried beans aren't canned ones (G7).
  if (isDriedBeans(name)) core = [...core.filter((w) => w !== "dried"), "dried"];
  return { core: [...new Set(core)].sort().join(" "), kinds: kinds.sort() };
}

/** "rice" covers cooked white rice, not rice vinegar; "eggs" doesn't cover egg whites. */
export function pantryCovers(onHand: string, groceryName: string): boolean {
  if (pantryKey(onHand) === pantryKey(groceryName)) return true;
  const have = grainOf(onHand);
  const need = grainOf(groceryName);
  if (have && need) return grainCovers(have, need);
  const a = foodIdentity(onHand);
  const b = foodIdentity(groceryName);
  return a.core !== "" && a.core === b.core && (a.kinds.length === 0 || b.kinds.length === 0 || a.kinds.join() === b.kinds.join());
}

/** The same pantry item under another wording ("egg", "large eggs"): adding it again replaces it. */
function sameItem(a: string, b: string): boolean {
  const [ga, gb] = [grainOf(a), grainOf(b)];
  // Leftover rice and a bag of rice are two items.
  if (ga && gb) return ga.cooked === gb.cooked && ga.pouch === gb.pouch && ga.id === gb.id && (ga.kind === gb.kind || (ga.plain && gb.plain));
  return pantryCovers(a, b) && foodIdentity(a).kinds.join() === foodIdentity(b).kinds.join();
}

// ── Amounts ──────────────────────────────────────────────────────────────────

export const MASS: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
export const VOLUME: Record<string, number> = { ml: 1, l: 1000, tsp: 4.929, tbsp: 14.787, "fl oz": 29.574, cup: 236.588, pint: 473.176, quart: 946.353, gallon: 3785.41 };
/** One of something, whatever its size. */
const COUNT = new Set(["", "each", "whole", "small", "medium", "large", "pcs", "piece"]);

function gramsPer(name: string, unit: string): number | null {
  if (MASS[unit]) return MASS[unit]!;
  const known = gramsPerUnit(name, unit);
  if (known != null) return known;
  const cup = VOLUME[unit] ? gramsPerUnit(name, "cup") : null;
  return cup != null ? (cup * VOLUME[unit]!) / VOLUME.cup! : null;
}

/** An amount at home in a grocery row's unit; null when it can't be compared (never guessed). */
export function amountInUnit(onHand: string, amount: PantryAmount, row: Pick<GroceryItem, "name" | "unit">): number | null {
  const haveGrain = grainOf(onHand);
  const needGrain = grainOf(row.name);
  if (haveGrain && needGrain) {
    // G7: a dry amount and a cooked one are compared through USDA's yield.
    const haveGrams = grainGrams(haveGrain, amount.quantity, amount.unit, MASS, VOLUME);
    const perGrams = grainGrams(needGrain, 1, row.unit, MASS, VOLUME);
    if (haveGrams != null && perGrams != null) {
      const times = haveGrain.cooked === needGrain.cooked ? 1 : needGrain.cooked ? grainYield(needGrain.id) : 1 / grainYield(needGrain.id);
      return (haveGrams * times) / perGrams;
    }
    return haveGrain.cooked === needGrain.cooked && normalizeUnit(amount.unit) === normalizeUnit(row.unit) ? amount.quantity : null;
  }
  const from = normalizeUnit(amount.unit);
  const to = normalizeUnit(row.unit);
  if (from === to) return amount.quantity;
  const have = gramsPer(onHand, from) ?? gramsPer(row.name, from);
  const per = gramsPer(row.name, to);
  if (have != null && per != null) return (amount.quantity * have) / per;
  if (VOLUME[from] && VOLUME[to]) return (amount.quantity * VOLUME[from]!) / VOLUME[to]!;
  return COUNT.has(from) && COUNT.has(to) ? amount.quantity : null;
}

// ── What's saved ─────────────────────────────────────────────────────────────

const ownedParts = (key: string) => {
  const [, name = key, unit = ""] = key.split("::");
  return { name, unit };
};

/** Everything on hand, by name. */
export function pantryItems({ groceryOwnedKeys, pantryAmounts }: PantryState): PantryItem[] {
  const byName = new Map<string, PantryItem>();
  const at = (name: string) => {
    const key = pantryKey(name);
    if (!byName.has(key)) byName.set(key, { name: key, label: pantryLabel(key), amount: null, ownedKeys: [], amountKeys: [] });
    return byName.get(key)!;
  };
  for (const key of groceryOwnedKeys) at(ownedParts(key).name).ownedKeys.push(key);
  for (const [name, amount] of Object.entries(pantryAmounts)) {
    if (!(amount.quantity > 0)) continue;
    const item = at(name);
    item.amount = amount;
    item.amountKeys.push(name);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A row that's at home without an amount: marked on the list, or added by name. */
export function ownedFor(row: Pick<GroceryItem, "key" | "name" | "from">, ownedKeys: string[]): string[] {
  return ownedKeys.filter((key) => {
    if (key === row.key || row.from?.includes(key)) return true;
    const { name, unit } = ownedParts(key);
    return unit === "" && pantryCovers(name, row.name);
  });
}

/** The saved entries that cover a grocery row. */
export function entriesForRow(row: Pick<GroceryItem, "key" | "name" | "from">, state: PantryState): PantryEntries {
  return {
    ownedKeys: ownedFor(row, state.groceryOwnedKeys),
    amountKeys: Object.keys(state.pantryAmounts).filter((name) => pantryCovers(name, row.name)).sort((a, b) => Number(sameItem(b, row.name)) - Number(sameItem(a, row.name))),
  };
}

export function withoutEntries(state: PantryState, gone: PantryEntries): PantryState {
  return {
    groceryOwnedKeys: state.groceryOwnedKeys.filter((k) => !gone.ownedKeys.includes(k)),
    pantryAmounts: Object.fromEntries(Object.entries(state.pantryAmounts).filter(([k]) => !gone.amountKeys.includes(k))),
  };
}

/** Add or change one food. `replaces` is the item being edited. */
export function withPantryItem(state: PantryState, name: string, amount: PantryAmount | null, replaces?: PantryItem): PantryState {
  const key = pantryKey(pantryName(name.replace(/::/g, " ")));
  if (!key) return state;
  const old = pantryItems(state).filter((i) => i.name === replaces?.name || sameItem(i.name, key));
  const rest = old.reduce<PantryState>(withoutEntries, state);
  return amount && amount.quantity > 0
    ? { ...rest, pantryAmounts: { ...rest.pantryAmounts, [key]: amount } }
    : { ...rest, groceryOwnedKeys: [...rest.groceryOwnedKeys, `Pantry::${key}::`] };
}

export const pantrySummary = (state: PantryState) => {
  const n = pantryItems(state).length;
  return n === 0 ? "nothing yet" : `${n} ${n === 1 ? "item" : "items"}`;
};
