/**
 * The ingredient list behind "Log what you ate", "Add meal" and "Create a new recipe" (L9): foods
 * with amounts in natural units ("2 large", "4 oz", "1 tbsp"). Weights and nutrition come from USDA
 * or the label, never from the AI (P1).
 */
import type { AddedLine } from "@/utils/addedMeal";
import { fdcIdOf, partForGrams, scaledFoodMicros } from "@/utils/micros";
import { applyPortion } from "@/utils/foodSearch";
import { shortName } from "@/utils/foodName";
import type { FoodItem, FoodPortion } from "@/utils/foodTypes";
import { foodWords } from "@/utils/foodWords";
import { normalizeUnit } from "@/utils/ingredientNutrition";
import { oilAllowance, oilGrams, type HomeOil } from "@/utils/cookingOil";
import { dishFloor, sizeFactor, type DishSize } from "@/utils/restaurant";
import { meatSizes } from "@/utils/meatSizes";
import { sizeFood } from "@/utils/scan/scanFlow";

/** One choice in a row's unit menu. grams: weight of one, or null for foods without a weight. */
export type UnitOption = { unit: string; grams: number | null };
/**
 * name: the food as described ("sushi roll"), to tell a whole item from its parts. grams: about the same amount by
 * weight, used when the food isn't listed in `unit`. usual: a meat's usual ounces (B1). size, restaurant: "large", and whether to offer sizes (F6).
 */
export type WantedAmount = { amount: number | null; unit: string | null; typical?: boolean; name?: string; grams?: number; size?: "small" | "large"; restaurant?: boolean; offers?: number[]; usual?: number };

export type BuilderLine = {
  key: string;
  /** Per 100 g for generic USDA foods (generic: true), else per label serving. */
  food: FoodItem;
  /** Waiting for USDA portions. */
  loading: boolean;
  units: UnitOption[];
  /** As typed; "" means the user still has to set it. */
  amount: string;
  unit: string;
  /** What to set once the portions arrive (from a description, or the amount used last time). */
  wanted: WantedAmount | null;
  /** The amount came from a description. */
  described: boolean;
  /** A typical amount filled in for a missing or vague one (L10): the row says "typical amount, check it". */
  typical: boolean;
  /** From a scan. */
  scanned?: boolean;
  /** Restaurant food (F6): the size chosen, and the amount that is Regular. */
  sizing?: { size: DishSize; regular: number };
  /** The dish's usual ounces of this meat: the row offers Small, Medium and Large (B1). */
  meat?: number;
  /** The user set the amount. */
  edited?: boolean;
  /** Other amounts to tap: 1 or 2 tbsp of butter on buttered bread (B3). */
  offers?: { amounts: number[]; unit: string };
  /** Why the app added this row: "Restaurants usually cook with more oil…". */
  note?: string;
  /** Waiting for the nutrients of a food saved without them. */
  filling?: boolean;
};

export const OZ_GRAMS = 28.3495;
const SERVING = "serving";
const TSP_PER: Record<string, number> = { tsp: 1, tbsp: 3, cup: 48 };
const round2 = (n: number) => Math.round(n * 100) / 100;
const isWeight = (unit: string) => unit === "g" || unit === "oz";
/** "cup, cooked" → "cup". */
const volumeOf = (unit: string): string | null => {
  const first = normalizeUnit(unit.split(",")[0]!);
  return first in TSP_PER ? first : null;
};
const isCount = (o: UnitOption) =>
  o.grams != null && !isWeight(o.unit) && o.unit !== SERVING && !volumeOf(o.unit) && !/\b(inch|fl oz|ml)\b/i.test(o.unit);

/** "1 cup, cooked" → 1 × "cup, cooked"; "0.5 fillet" → 0.5 × "fillet". */
function parseLabel(label: string): { amount: number; unit: string } | null {
  const m = label.trim().match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
  if (!m || !(Number(m[1]) > 0)) return null;
  return { amount: Number(m[1]), unit: m[2]!.trim() };
}
const withoutWeight = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, "");

/** A saved, already sized USDA food back to its per-100 g values, so any amount can be chosen. */
export function toBase(food: FoodItem): FoodItem {
  const g = food.servingGrams;
  if (food.generic || food.source !== "usda" || food.dataset === "Branded" || food.kcalPer100g == null || !g) return food;
  const up = (v: number | undefined) => (v == null ? undefined : (v * 100) / g);
  const per = food.per100g ?? { protein: up(food.protein)!, carbs: up(food.carbs), fat: up(food.fat), fiber: up(food.fiber) };
  const micros = per.micros ?? scaledFoodMicros(food, 100 / g).micros;
  const { per100g: _per100g, ...rest } = food;
  return {
    ...rest,
    ...per,
    micros,
    id: `usda:${food.sourceId}`,
    generic: true,
    calories: food.kcalPer100g,
    servingLabel: "100 g",
    servingGrams: 100,
  };
}

/** The unit menu: USDA portions (or the label serving), spoons and cups, then g and oz. */
export function unitOptions(food: FoodItem, portions: FoodPortion[]): UnitOption[] {
  const out: UnitOption[] = [];
  const add = (unit: string, grams: number | null) => {
    if (!out.some((o) => o.unit === unit)) out.push({ unit, grams });
  };
  if (food.generic) {
    for (const p of portions) {
      // A slice of cooked bacon: "1 medium slice (yield after cooking)".
      const parsed = parseLabel(p.label.replace(/(?<=\bslice) \(yield after cooking\)$/i, ""));
      // "1 oz yields" is the cooked weight of a raw ounce, and "RACC" is a labeling term.
      if (!parsed || /\b(yields?|RACC|milliliters?)\b/i.test(parsed.unit)) continue;
      if (isWeight(normalizeUnit(parsed.unit.split(",")[0]!))) continue;
      add(normalizeUnit(parsed.unit), p.grams / parsed.amount);
    }
    const spoon = out.find((o) => o.unit === "tbsp" || o.unit === "tsp");
    const volume = spoon ?? (out.some(isCount) ? undefined : out.find((o) => volumeOf(o.unit)));
    if (volume) {
      const perTsp = volume.grams! / TSP_PER[volumeOf(volume.unit)!]!;
      for (const u of ["cup", "tbsp", "tsp"]) {
        if (!out.some((o) => volumeOf(o.unit) === u)) add(u, perTsp * TSP_PER[u]!);
      }
    }
  } else {
    const g = food.servingGrams && food.servingGrams > 0 ? food.servingGrams : null;
    add(SERVING, g);
    if (!g) return out;
    const parsed = parseLabel(withoutWeight(food.servingLabel));
    if (parsed) {
      const unit = normalizeUnit(parsed.unit);
      if (!isWeight(unit) && unit !== "ml" && !/^servings?$/.test(unit)) add(unit, g / parsed.amount);
    }
  }
  add("g", 1);
  add("oz", OZ_GRAMS);
  return out;
}

const pickRegular = (options: UnitOption[]) => options.find((o) => /\b(medium|regular)\b/i.test(o.unit)) ?? options[0];

/** The amount a food starts with: one egg, slice or container; a spoon of oil; a cup; else 100 g. */
export function defaultAmount(food: FoodItem, units: UnitOption[]): { amount: number; unit: string } {
  if (!food.generic) return { amount: 1, unit: SERVING };
  const mostlyFat = food.calories >= 500 && (food.fat ?? 0) * 9 >= food.calories * 0.8;
  if (mostlyFat && units.some((o) => o.unit === "tbsp")) return { amount: 1, unit: "tbsp" };
  const pick = pickRegular(units.filter(isCount)) ?? units.find((o) => volumeOf(o.unit) === "cup");
  return pick ? { amount: 1, unit: pick.unit } : { amount: 100, unit: "g" };
}

/** Foods eaten whole that USDA also lists in minis or parts (L10): "a bagel" is a regular one, not a "Bagel Thin". */
const WHOLE_ITEM = new Set(foodWords("bagel burrito sandwich muffin wrap hoagie burger roll"));
const MINI_OR_PART = /\b(mini\w*|bite|bagel thin|slider|piece|slice|half|package|submarine|toaster)\b/i;
const SIZE = /^(small|medium|large|extra|jumbo|regular|mini|miniature)$/;

/** USDA's unit for one whole item: the size named, else regular or medium, else the first that isn't a mini or a part. */
function wholeUnit(counts: UnitOption[], sizes: string[]): UnitOption | undefined {
  if (sizes.length > 0) {
    const sized = counts.find((o) => sizes.every((w) => foodWords(o.unit).some((u) => u === w || (w === "mini" && u === "miniature"))));
    if (sized) return sized;
  }
  const whole = counts.filter((o) => !MINI_OR_PART.test(o.unit));
  return whole.find((o) => /\b(medium|regular)\b/i.test(o.unit)) ?? whole.find((o) => !/\b(small|large)\b/i.test(o.unit)) ?? whole[0];
}

/** "2 eggs", "4 oz", "1 tbsp" as a unit this food has, or null when it doesn't fit (then the user sets it). */
export function resolveAmount(
  food: FoodItem,
  units: UnitOption[],
  wanted: WantedAmount,
): { amount: number; unit: string } | null {
  const { amount } = wanted;
  if (amount == null || !(amount > 0)) return null;
  const raw = (wanted.unit ?? "").trim();
  // A described "muffin" isn't USDA's 31 g "1 muffin" when it also lists a medium one: see WHOLE_ITEM below.
  const describedWhole = wanted.name != null && foodWords(raw).some((w) => WHOLE_ITEM.has(w));
  if (!describedWhole && units.some((o) => o.unit === raw)) return { amount, unit: raw };
  const unit = normalizeUnit(raw);
  const has = (u: string) => units.some((o) => o.unit === u);
  if (/^(lbs?|pounds?)$/.test(unit)) return has("oz") ? { amount: amount * 16, unit: "oz" } : null;
  if (/^(kg|kilograms?|kilos?)$/.test(unit)) return has("g") ? { amount: amount * 1000, unit: "g" } : null;
  if (isWeight(unit)) return has(unit) ? { amount, unit } : null;
  if (unit in TSP_PER) {
    const same = units.find((o) => volumeOf(o.unit) === unit);
    if (same) return { amount, unit: same.unit };
    // Spoons of a food USDA lists by the cup (or the other way around).
    const other = units.find((o) => volumeOf(o.unit));
    return other
      ? { amount: round2((amount * TSP_PER[unit]!) / TSP_PER[volumeOf(other.unit)!]!), unit: other.unit }
      : null;
  }
  if (/^servings?$/.test(unit)) return has(SERVING) ? { amount, unit: SERVING } : null;
  // "2 waffles" of a label serving of 2 waffles is one serving, not two.
  const label = !unit && !food.generic ? parseLabel(withoutWeight(food.servingLabel)) : null;
  if (label && label.amount > 1) {
    const each = units.find((o) => isCount(o) && o.unit === normalizeUnit(label.unit));
    if (each) return { amount, unit: each.unit };
    if (!food.servingGrams && has(SERVING) && !/^(g|ml|oz|fl oz|cups?|tbsp|tsp)\b/i.test(label.unit)) return { amount: round2(amount / label.amount), unit: SERVING };
  }
  // "a diet coke": one of what the label describes, not one fluid ounce.
  if (!unit && !food.generic && has(SERVING)) return { amount, unit: SERVING };
  const counts = units.filter(isCount);
  if (/^pieces?$/.test(unit)) {
    const piece = counts.find((o) => foodWords(o.unit).includes("piece"));
    if (piece) return { amount, unit: piece.unit };
  }
  const asked = foodWords(wanted.name ?? food.name);
  if (food.generic && asked.some((w) => WHOLE_ITEM.has(w))) {
    const said = foodWords(unit).filter((w) => !asked.includes(w) && w !== "whole");
    const sizes = [...said, ...(wanted.name ? asked : [])].filter((w) => SIZE.test(w));
    const whole = said.every((w) => SIZE.test(w)) ? wholeUnit(counts, sizes) : undefined;
    if (whole) return { amount, unit: whole.unit };
  }
  const words = foodWords(unit).filter((w) => !["whole", "piece", "each"].includes(w));
  // "slice" of pizza is USDA's "piece".
  const alike = (w: string, unit: string) => foodWords(unit).includes(w) || (w === "slice" && foodWords(unit).includes("piece"));
  const named = words.length > 0 ? counts.filter((o) => words.every((w) => alike(w, o.unit))) : [];
  if (named.length > 0) return { amount, unit: pickRegular(named)!.unit };
  // "2 eggs": no unit, or the unit is the food itself. "2 large" eggs, when USDA lists only "1 egg", is 2 eggs.
  const itself = foodWords(food.name);
  const sizeOnly = words.length > 0 && words.every((w) => /^(small|medium|large|extra|jumbo|regular)$/.test(w));
  if (sizeOnly && counts.length > 0) return { amount, unit: pickRegular(counts)!.unit };
  if (words.every((w) => itself.includes(w))) {
    if (counts.length > 0) return { amount, unit: pickRegular(counts)!.unit };
    if (!food.generic) return { amount, unit: SERVING };
  }
  return null;
}

/**
 * The amount a line starts with. A described amount that is missing, vague or doesn't fit becomes USDA's
 * usual portion (1 cup rice, 1 egg), marked typical so the user checks it (L10).
 */
function settle(line: BuilderLine): BuilderLine {
  const settled = withMeatSize(withSize(settleAmount(line), line.wanted), line.wanted);
  return line.wanted?.offers && settled.unit !== "g" ? { ...settled, offers: { amounts: line.wanted.offers, unit: settled.unit } } : settled;
}

/** B1: meat starts on Medium (or the size said) unless its amount was given. Its sizes take the place of F6's. */
function withMeatSize(line: BuilderLine, wanted: WantedAmount | null): BuilderLine {
  const sizes = wanted?.usual ? meatSizes(wanted.usual) : [];
  if (!wanted || sizes.length === 0 || !line.units.some((o) => o.unit === "oz" && o.grams)) return line;
  const { sizing: _f6, ...row } = line;
  const unit = (wanted.unit ?? "").trim();
  const given = wanted.amount != null && !(wanted.typical && (!unit || unit === "oz")) && !(wanted.restaurant && wanted.amount === 1 && !unit);
  if (given) return { ...row, meat: wanted.usual };
  return { ...row, meat: wanted.usual, amount: String(sizes.find((s) => s.id === (wanted.size ?? "medium"))!.oz), unit: "oz", typical: true };
}

/** An amount by weight or volume was measured, so a size doesn't change it. */
const MEASURED = /^(g|oz|lbs?|pounds?|kg|ml|fl oz|cups?|tbsp|tsp)$/;

/** "Large" is 1.4 of the usual portion, "small" 0.6 (F6), unless the amount was measured or USDA's unit has the size. */
function withSize(line: BuilderLine, wanted: WantedAmount | null): BuilderLine {
  if (!wanted || (!wanted.size && !wanted.restaurant)) return line;
  const regular = Number(line.amount);
  if (!wanted.typical && wanted.amount != null && MEASURED.test(normalizeUnit((wanted.unit ?? "").trim()))) return line;
  // A shared dish is counted in slices (L6): a large pizza isn't more of them.
  const listed = !wanted.restaurant && /\b(small|large)\b/i.test(line.unit);
  const size = wanted.size && !listed && !/^(piece|slice)/.test(line.unit) ? wanted.size : "regular";
  const amount = String(round2(regular * sizeFactor(size)));
  return { ...line, amount, typical: line.typical || size !== "regular", ...(wanted.restaurant ? { sizing: { size, regular } } : {}) };
}

/** Small, Regular or Large on a restaurant food's row (F6). */
export function chooseSize(line: BuilderLine, size: DishSize): BuilderLine {
  if (!line.sizing) return line;
  return { ...line, amount: String(round2(line.sizing.regular * sizeFactor(size))), sizing: { ...line.sizing, size } };
}

/** An amount or unit the user set is the regular one from then on. */
export function editedLine(line: BuilderLine): BuilderLine {
  return { ...line, typical: false, edited: true, ...(line.sizing ? { sizing: { size: "regular", regular: Number(line.amount) } } : {}) };
}

/** L10: with USDA's portions in, one of these is far below the dish's usual size, so it can't be what was meant. */
export function isFarTooSmall(wanted: WantedAmount, line: BuilderLine): boolean {
  const floor = dishFloor(wanted.name ?? "");
  const sized = sizedLine(line);
  // Without a portion of its own ("100 g") there's no telling.
  if (!floor || !sized || isWeight(line.unit)) return false;
  const one = wanted.typical || (wanted.amount != null && !MEASURED.test(normalizeUnit((wanted.unit ?? "").trim())));
  const count = Math.max(1, wanted.amount ?? 1) * (wanted.size ? sizeFactor(wanted.size) : 1);
  return one && (sized.food.calories * sized.servings) / count < floor;
}

function settleAmount(line: BuilderLine): BuilderLine {
  const guess = line.wanted && line.described ? wholeOrSlices(line, line.wanted) : null;
  if (guess) return { ...line, loading: false, wanted: null, ...guess, typical: true };
  const wanted = line.wanted ? withSpoons(line, line.wanted) : line;
  const byWeight = line.wanted?.grams && line.units.some((o) => o.unit === "g") ? { amount: line.wanted.grams, unit: "g" } : null;
  const resolved = line.wanted ? resolveAmount(wanted.food, wanted.units, line.wanted) : null;
  // USDA's only "slice" of French bread is 139 g: a typical amount that weighs far more than it should goes by weight.
  const each = resolved && line.wanted?.typical ? wanted.units.find((o) => o.unit === resolved.unit) : undefined;
  const tooBig = byWeight && each?.grams != null && isCount(each) && each.grams * resolved!.amount > byWeight.amount * 2.5;
  const fit = tooBig ? byWeight : (resolved ?? byWeight);
  const chosen = fit ?? (line.described ? typicalAmount(line.food, line.units) : defaultAmount(line.food, line.units));
  const typical = line.described && (!fit || Boolean(line.wanted?.typical));
  const units = fit ? wanted.units : line.units;
  return { ...line, loading: false, wanted: null, units, amount: String(round2(chosen.amount)), unit: chosen.unit, typical };
}

const ROLL_PIECES = 8;
const SUSHI_ROLL = /\b(sushi|maki|california)\b.*\brolls?\b|\brolls?\b.*\bsushi\b/i;
/** Shared dishes (L6), but not "rice cake" or "personal pizza". */
const SHARED_DISH = /(?<!\b(?:rice|crab|fish|personal|mini|cup|pan)[\s-]?)\b(pizzas?|cakes?)$/i;
const SLICES = 2;

/**
 * Whole items USDA lists only by the piece (L10): "2 sushi rolls" is 2 rolls of 8 pieces, not 2 pieces. A shared
 * dish is asked in slices, starting at 2 (L6), so "a pizza" isn't logged whole. Null when the amount is clear.
 */
function wholeOrSlices(line: BuilderLine, wanted: WantedAmount): Pick<BuilderLine, "amount" | "unit" | "units"> | null {
  const { amount } = wanted;
  const unit = (wanted.unit ?? "").trim().toLowerCase();
  if (amount == null || !(amount > 0)) return null;
  const counts = line.units.filter(isCount);
  const piece = counts.find((o) => /^(pieces?|slices?)(\/slice)?(,|$)/i.test(o.unit));
  if (!piece) return null;
  const asked = wanted.name ?? line.food.name;
  if (SHARED_DISH.test(asked.trim()) && /^(|whole|pizzas?|cakes?)$/.test(unit)) {
    return { amount: String(SLICES), unit: piece.unit, units: line.units };
  }
  const roll = /^(whole |sushi )*rolls?$/.test(unit) || (/^(|whole)$/.test(unit) && /\brolls?$/i.test(asked.trim()));
  if (!roll || !SUSHI_ROLL.test(`${line.food.name} ${asked}`) || counts.some((o) => /\brolls?\b/i.test(o.unit))) return null;
  const whole = { unit: `roll, ${ROLL_PIECES} pieces`, grams: piece.grams! * ROLL_PIECES };
  return { amount: String(round2(amount)), unit: whole.unit, units: [whole, ...line.units] };
}

const MEAT_OR_FISH =
  /\b(chicken|beef|steak|pork|turkey|lamb|veal|bison|ham|duck|fish|salmon|cod|tilapia|tuna|halibut|trout|haddock|catfish|shrimp|crustaceans|scallops?)\b/i;
const COOKED_ENTRY = /\b(cooked|roasted|grilled|broiled|baked|braised|dry heat|pan-broiled|steamed|poached)\b/i;

/** Cooked meat or fish as a USDA entry names it: "Chicken, …, breast, meat only, cooked, roasted". Not raw, not a dish. */
export function isCookedMeatOrFish(food: Pick<FoodItem, "name">): boolean {
  const first = food.name.split(",")[0]!;
  return MEAT_OR_FISH.test(first) && COOKED_ENTRY.test(food.name) && !/\braw\b/i.test(food.name);
}

/** A described food without a usable amount (L10): cooked meat and fish 4 oz cooked weight, other foods USDA's usual portion. */
export function typicalAmount(food: FoodItem, units: UnitOption[]): { amount: number; unit: string } {
  if (isCookedMeatOrFish(food) && units.some((o) => o.unit === "oz")) return { amount: 4, unit: "oz" };
  return defaultAmount(food, units);
}

/** "2 tbsp" of milk, which USDA lists by the cup: add the spoon to the menu rather than show 0.13 cup. */
function withSpoons(line: BuilderLine, wanted: WantedAmount): BuilderLine {
  const unit = normalizeUnit((wanted.unit ?? "").trim());
  const tsps = unit === "fl oz" ? 6 : TSP_PER[unit];
  if (!tsps || line.units.some((o) => o.unit === unit || volumeOf(o.unit) === unit)) return line;
  const ref = line.units.find((o) => volumeOf(o.unit) && o.grams != null);
  // USDA lists some drinks only by the fluid ounce.
  const flOz = line.units.find((o) => /^fl oz( \((nfs|no ice)\))?$/i.test(o.unit) && o.grams != null);
  // A drink's label serving in ml ("1 bottle (414 ml)") has cups too: 1 cup = 8 fl oz = 240 ml.
  const inMl = !line.food.generic && /\bml\)?$/i.test(line.food.servingLabel) && Boolean(line.food.servingGrams);
  if (!ref && !flOz && !inMl) return line;
  const byOunce = flOz && (!ref || unit === "fl oz");
  const perTsp = byOunce ? flOz.grams! / 6 : ref ? ref.grams! / TSP_PER[volumeOf(ref.unit)!]! : 240 / TSP_PER.cup!;
  const grams = perTsp * tsps;
  const at = line.units.findIndex((o) => o.unit === "g");
  const units = [...line.units];
  units.splice(at < 0 ? units.length : at, 0, { unit, grams });
  return { ...line, units };
}

/**
 * A new row. Generic USDA foods wait for their portions (`withPortions`); others are ready at once.
 * described: the amount from "Describe it"; without it, the amount used last time, else a default.
 */
export function newLine(key: string, picked: FoodItem, described: WantedAmount | null = null): BuilderLine {
  const food = toBase(picked);
  // A saved food keeps the portion it was logged with, so it works even without USDA details.
  const saved = food !== picked ? parseLabel(withoutWeight(picked.servingLabel)) : null;
  const line: BuilderLine = {
    key,
    food,
    loading: Boolean(food.generic),
    units: unitOptions(food, saved ? [{ label: `${saved.amount} ${saved.unit}`, grams: picked.servingGrams! }] : []),
    amount: "",
    unit: "",
    wanted: described ?? picked.last ?? saved,
    described: described != null,
    typical: false,
  };
  return line.loading ? line : settle(line);
}

/** The row once USDA portions arrived ([] when there are none or the request failed). */
export function withPortions(line: BuilderLine, portions: FoodPortion[]): BuilderLine {
  const fromUsda = unitOptions(line.food, portions);
  const extra = line.units.filter((o) => !fromUsda.some((u) => u.unit === o.unit));
  return settle({ ...line, units: [...extra, ...fromUsda] });
}

/**
 * A scanned food as a row with exactly the amount confirmed in the scan ("2 slices" of 80 g stays 160 g), never
 * the amount used last time. It's ready at once; `addPortions` fills in the unit menu later.
 */
export function scannedLine(key: string, { food: sized, servings }: AddedLine): BuilderLine {
  const { last: _last, ...scanned } = sized;
  const food = toBase(scanned);
  const grams = sized.servingGrams && sized.servingGrams > 0 ? sized.servingGrams : null;
  const parsed = parseLabel(withoutWeight(sized.servingLabel));
  const units = unitOptions(food, parsed && grams ? [{ label: `${parsed.amount} ${parsed.unit}`, grams }] : []);
  const named = parsed && units.find((o) => o.unit === normalizeUnit(parsed.unit));
  // Only a unit that weighs what the scan said; otherwise the weight itself, or label servings.
  const same = named && grams && named.grams && Math.abs(named.grams * parsed.amount - grams) <= grams * 0.01;
  const chosen = same
    ? { amount: parsed.amount * servings, unit: named.unit }
    : food.generic && grams
      ? { amount: grams * servings, unit: "g" }
      : { amount: servings, unit: SERVING };
  return {
    key,
    food,
    loading: false,
    units,
    amount: String(round2(chosen.amount)),
    unit: chosen.unit,
    wanted: null,
    described: false,
    typical: false,
    scanned: true,
  };
}

/** USDA's portions added to a scanned row's unit menu. The scan's own unit keeps its weight. */
export function addPortions(line: BuilderLine, portions: FoodPortion[]): BuilderLine {
  const own = line.units.filter((o) => !isWeight(o.unit));
  return { ...line, units: [...own, ...unitOptions(line.food, portions).filter((u) => !own.some((o) => o.unit === u.unit))] };
}

/** Changing between weight and a portion keeps about the same amount of food; other changes keep the number. */
export function changeUnit(line: BuilderLine, unit: string): BuilderLine {
  const from = line.units.find((o) => o.unit === line.unit)?.grams;
  const to = line.units.find((o) => o.unit === unit)?.grams;
  const n = Number(line.amount);
  if (!from || !to || !(n > 0) || (!isWeight(line.unit) && !isWeight(unit))) return { ...line, unit };
  const v = (n * from) / to;
  const amount =
    unit === "g" ? Math.max(1, Math.round(v)) : unit === "oz" ? Math.max(0.1, Math.round(v * 10) / 10) : Math.max(0.5, Math.round(v * 2) / 2);
  return { ...line, unit, amount: String(amount) };
}

/** USDA's small, medium and large slices of a bread, smallest first. */
export function sliceSizes(units: UnitOption[]): { label: string; unit: string }[] {
  return units
    .flatMap((o) => {
      const size = /^(small|medium|large)\b.*\bslice$/i.exec(o.unit)?.[1];
      return size && o.grams ? [{ label: `${size.charAt(0).toUpperCase()}${size.slice(1).toLowerCase()} slices`, unit: o.unit, grams: o.grams }] : [];
    })
    .sort((a, b) => a.grams - b.grams)
    .map(({ label, unit }) => ({ label, unit }));
}

/** The row as eaten, or null while it's loading or has no amount. */
export function sizedLine(line: BuilderLine): AddedLine | null {
  const n = Number(line.amount);
  const option = line.units.find((o) => o.unit === line.unit);
  if (line.loading || !option || line.amount.trim() === "" || !(n > 0) || !Number.isFinite(n)) return null;
  if (option.unit === SERVING) return { food: line.food, servings: n };
  const food = sizeFood(line.food, n * option.grams!, `${n} ${option.unit}`);
  return food ? { food, servings: 1, amount: n, unit: option.unit } : null;
}

/** Cooked in a way that can take oil or butter: the entry itself has none (L10). */
const COOKED_WITH_FAT =
  /\b(scrambled|fried|omelet|baked|broiled|grilled|roasted|dry heat|saut[eé]ed|pan|cooked|no added fat|fat not added)\b/i;
/** USDA's plain entries don't say how they were cooked: "Fish", "Turkey". */
const COOKED_PLAIN = /^(chicken|turkey|beef|steak|pork|lamb|fish|salmon|cod|tilapia|tuna steak|shrimp|eggs?|potato(es)?|vegetables?)(, NFS)?$/i;
const COOKED_IN_WATER = /\bcooked with water\b/i;
const COOKING_FAT = /\b(oil|butter|ghee|margarine|lard|shortening|cooking spray)\b/i;

/**
 * L9, L10: show "Cooked with" when the list has a cooked food and
 * no oil or butter of its own. Breaded, restaurant and packaged ("soft-baked bar") entries already carry
 * their fat and don't show it.
 */
export function asksCookingFat(foods: (Pick<FoodItem, "name"> & Partial<Pick<FoodItem, "dataset" | "source">>)[]): boolean {
  if (foods.some((f) => COOKING_FAT.test(f.name))) return false;
  const packaged = (f: (typeof foods)[number]) => f.dataset === "Branded" || f.source === "off";
  return foods.some((f) => !packaged(f) && (COOKED_WITH_FAT.test(f.name) || COOKED_PLAIN.test(f.name)) && !COOKED_IN_WATER.test(f.name) && !/\b(fat added|breaded|coated|fast foods?|restaurant)\b/i.test(f.name));
}

/** The answer as a line of the meal: 1 tsp or 1 tbsp of oil. */
export function cookingFatLine(choice: HomeOil): AddedLine | null {
  if (choice === "none") return null;
  const n = oilAllowance(choice);
  const food: FoodItem = {
    id: `manual:cooking-fat-${choice}`,
    name: "Oil or butter",
    servingLabel: `1 ${choice}`,
    servingGrams: null,
    calories: Math.round(n.calories),
    protein: n.protein,
    carbs: n.carbs,
    fat: n.fat,
    fiber: n.fiber,
    micros: partForGrams("Olive oil", oilGrams(choice))?.micros,
    source: "manual",
    sourceId: `cooking-fat-${choice}`,
    foods: [
      {
        name: "Oil or butter",
        amount: 1,
        unit: choice,
        grams: oilGrams(choice),
        source: "usda",
        sourceId: String(fdcIdOf("Olive oil")),
        ...n,
        micros: partForGrams("Olive oil", oilGrams(choice))?.micros,
      },
    ],
  };
  return { food, servings: 1 };
}

/** Fat added to a described food (F6) as its own row, so it can be changed or removed. */
export function addedFatLine(key: string, tbsp: number, note: string): BuilderLine {
  const { food } = cookingFatLine("tbsp")!;
  return { ...newLine(key, food), amount: String(tbsp), note };
}
export const isAddedFat = (food: Pick<FoodItem, "id">) => food.id.startsWith("manual:cooking-fat-");

/** What My foods keeps: one portion ("1 large (61 g)"), and the amount used, for the one-tap chips. */
export function savedFood(line: BuilderLine): FoodItem | null {
  const sized = sizedLine(line);
  if (!sized) return null;
  const last = { amount: Number(line.amount), unit: line.unit };
  if (!line.food.generic) return { ...line.food, last };
  if (isWeight(line.unit)) return { ...sized.food, last };
  const grams = line.units.find((o) => o.unit === line.unit)!.grams!;
  return { ...applyPortion(line.food, { label: `1 ${line.unit}`, grams }), last };
}

/** The last different foods logged, newest first; the same food in two portions counts once. */
export function recentFoods(myFoods: FoodItem[], limit = 8): FoodItem[] {
  const seen = new Set<string>();
  const out: FoodItem[] = [];
  for (const f of myFoods) {
    const id = `${f.source}:${f.sourceId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(f);
    if (out.length === limit) break;
  }
  return out;
}

/** The log's name when none is typed: "Egg, scrambled + Salmon + Olive oil". */
export function mealName(typed: string, lines: AddedLine[]): string {
  return typed.trim() || lines.map((l) => shortName(l.food.name)).join(" + ");
}
