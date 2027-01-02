import type { DailyTargets, MealSlotId } from "@/types";
import type { DayPattern, MealCeilingChoice, MealSize, MealSizes, MealSourceSlot, MealTimingPreference, UserProfile } from "@/types/profile";

/** Default share of the day per slot when every meal is eaten (adds to 1 with one snack). */
const BASE_SHARES: Record<MealSlotId, number> = {
  breakfast: 0.25,
  lunch: 0.325,
  dinner: 0.325,
  snack: 0.1,
  snack_2: 0.1,
  snack_3: 0.1,
};

export const MAIN_MEALS: MealSourceSlot[] = ["breakfast", "lunch", "dinner"];

/** D2: day patterns, as each main meal's start share (snacks keep their base share). */
export const DAY_PATTERNS: { id: DayPattern; label: string; shares: Record<MealSourceSlot, number> }[] = [
  { id: "standard", label: "Standard", shares: { breakfast: 0.25, lunch: 0.325, dinner: 0.325 } },
  { id: "even", label: "Even", shares: { breakfast: 0.3, lunch: 0.3, dinner: 0.3 } },
  { id: "bigger_breakfast", label: "Bigger breakfast", shares: { breakfast: 0.4, lunch: 0.25, dinner: 0.25 } },
  { id: "bigger_lunch", label: "Bigger lunch", shares: { breakfast: 0.25, lunch: 0.4, dinner: 0.25 } },
  { id: "bigger_dinner", label: "Bigger dinner", shares: { breakfast: 0.25, lunch: 0.25, dinner: 0.4 } },
];

/** D2: the pattern in use; anything unknown or missing is Standard. */
export function dayPatternOf(profile: Pick<UserProfile, "dayPattern"> | null | undefined): DayPattern {
  const p = profile?.dayPattern;
  return DAY_PATTERNS.some((d) => d.id === p) ? (p as DayPattern) : "standard";
}

export function dayPatternLabel(pattern: DayPattern): string {
  return DAY_PATTERNS.find((d) => d.id === pattern)?.label ?? "Standard";
}
export const SIZE_MULTIPLIER: Record<MealSize, number> = { light: 0.6, normal: 1, large: 1.4 };
/** When a main meal is skipped, each snack is filled up to this before the main meals get the rest. */
export const SNACK_FILL_KCAL = 400;
/** Light meals take this weight when extra calories are shared out (Normal and Large take 1). */
const LIGHT_EXTRA_WEIGHT = 0.5;
/** Each main meal keeps at least this much protein when the day allows it. */
export const MAIN_MEAL_MIN_PROTEIN = 20;

export type MacroKey = "calories" | "protein" | "carbs" | "fat" | "fiber";
const KEYS: MacroKey[] = ["calories", "protein", "carbs", "fat", "fiber"];

export type MealTargetSlot =
  | { slot: MealSlotId; kind: "cooked"; /** "Size today" (0.5 or 0.75); omitted = normal. */ daySize?: number }
  /** Packaged snack, locked, kept or eaten meal: counted at its own nutrition before splitting. */
  | { slot: MealSlotId; kind: "fixed"; nutrition: DailyTargets };

const isMain = (slot: MealSlotId): slot is MealSourceSlot =>
  slot === "breakfast" || slot === "lunch" || slot === "dinner";
const isSnack = (slot: MealSlotId) => !isMain(slot);

/** Per-meal sizes, reading older saves' meal timing (light breakfast / bigger dinner). */
export function effectiveMealSizes(
  profile: Pick<UserProfile, "mealSizes" | "mealTiming"> | null | undefined,
): MealSizes {
  return { ...sizesFromTiming(profile?.mealTiming), ...(profile?.mealSizes ?? {}) };
}

export function sizesFromTiming(timing: MealTimingPreference | null | undefined): MealSizes {
  if (timing === "light_breakfast") return { breakfast: "light" };
  if (timing === "bigger_dinner") return { dinner: "large" };
  return {};
}

/** D9: a single meal above this share of the day gets a notice (Keep or Spread out). */
export const MEAL_CEILING_SHARE = 0.6;
/** D9: a remembered answer is asked again when the meal rises more than this above the kept share. */
export const CEILING_RECHECK_POINTS = 0.1;
/** D3: a Large meal's extra may take other main meals down to this fraction of their share. */
const DONOR_MIN_FRACTION = 0.5;

export type ShareOptions = {
  sizes?: MealSizes;
  dailyKcal?: number;
  /** D4 declined: freed share (skipped or Light meals) isn't moved; the day ends lower. */
  declineFreed?: boolean;
  /** D9 Spread out: this main meal is held to 60% and the excess goes into snacks (up to 400 kcal each). */
  spread?: MealSourceSlot | null;
  /** D2: the user's own shares (whole percents, adding to 100), used instead of base × Light/Large. */
  custom?: CustomShares | null;
  /** D2: day pattern for the main meals' start shares. Missing = standard. */
  pattern?: DayPattern | null;
};

export type CustomShares = Partial<Record<MealSlotId, number>>;

/** D2: the share a slot starts from: the user's own, the day pattern's, or the base share. */
function startShare(
  slot: MealSlotId,
  custom: CustomShares | null | undefined,
  pattern?: DayPattern | null,
): number {
  const c = custom?.[slot];
  if (c != null && c > 0) return c / 100;
  if (pattern && pattern !== "standard" && isMain(slot)) {
    const p = DAY_PATTERNS.find((d) => d.id === pattern);
    if (p) return p.shares[slot];
  }
  return BASE_SHARES[slot] ?? 0.1;
}

/**
 * D2: the user's shares, if they still match this meal setup (the same meals and snacks, adding to
 * 100%). After the setup changes they no longer apply and the default split is used.
 */
export function customSharesFor(
  profile: Pick<UserProfile, "customShares"> | null | undefined,
  slots: MealSlotId[],
): CustomShares | null {
  const c = profile?.customShares;
  if (!c) return null;
  const keys = Object.keys(c).filter((k) => (c[k as MealSlotId] ?? 0) > 0);
  if (keys.length !== slots.length || !slots.every((s) => (c[s] ?? 0) > 0)) return null;
  const total = slots.reduce((a, s) => a + (c[s] ?? 0), 0);
  return Math.abs(total - 100) < 0.5 ? c : null;
}

/** D2: the split in use now (the user's own, or the default with Light/Large), as whole percents adding to 100. */
export function currentSplit(
  profile: Pick<UserProfile, "customShares" | "mealSizes" | "mealTiming" | "dayPattern"> | null | undefined,
  slots: MealSlotId[],
): CustomShares {
  const custom = customSharesFor(profile, slots);
  if (custom) return { ...custom };
  const shares = slotShares(slots, { sizes: effectiveMealSizes(profile), pattern: dayPatternOf(profile) });
  const pct: CustomShares = {};
  for (const s of slots) pct[s] = (shares[s] ?? 0) * 100;
  return balanceShares(pct, slots);
}

/** D2: shares adjusted so they add to exactly 100 (whole percents, the largest meal takes the rounding). */
export function balanceShares(shares: CustomShares, slots: MealSlotId[]): CustomShares {
  const out: CustomShares = {};
  for (const s of slots) out[s] = Math.max(5, Math.round(shares[s] ?? 0));
  let total = slots.reduce((a, s) => a + out[s]!, 0);
  const order = [...slots].sort((a, b) => out[b]! - out[a]!);
  for (let i = 0; total !== 100 && i < 1000; i++) {
    const s = order[i % order.length]!;
    const step = total > 100 ? -1 : 1;
    if (step < 0 && out[s]! <= 5) continue;
    out[s] = out[s]! + step;
    total += step;
  }
  return out;
}

/**
 * Share of the day for each slot present (adds to 1 unless freed share was declined).
 * 1. Base shares, with Light (0.6x) and Large (1.4x) on main meals.
 * 2. More than the whole day: a Large meal's extra comes from the other main meals first (D3),
 *    then anything still over (e.g. extra snacks) scales everything down evenly.
 * 3. What's left over (skipped meals, Light meals) goes first to snacks when a main meal is skipped,
 *    filling each snack up to 400 kcal, then to the main meals eaten, weighted toward meals not
 *    marked Light (D4). Declined: nothing moves.
 * 4. Spread out (D9): the chosen meal is held to 60%, the excess fills snacks up to 400 kcal each.
 */
export function slotShares(
  slots: MealSlotId[],
  opts: ShareOptions = {},
): Partial<Record<MealSlotId, number>> {
  const custom = opts.custom && slots.every((s) => (opts.custom![s] ?? 0) > 0) ? opts.custom : null;
  // D2: the user's own split replaces Light/Large.
  const sizes = custom ? {} : (opts.sizes ?? {});
  const pattern = custom ? null : (opts.pattern ?? null);
  const share: Partial<Record<MealSlotId, number>> = {};
  for (const slot of slots) {
    const mult = isMain(slot) ? SIZE_MULTIPLIER[sizes[slot] ?? "normal"] : 1;
    share[slot] = startShare(slot, custom, pattern) * mult;
  }
  let sum = slots.reduce((a, s) => a + share[s]!, 0);
  if (!(sum > 0)) return share;
  const mains = slots.filter(isMain);
  const snacks = slots.filter(isSnack);
  const kcal = opts.dailyKcal && opts.dailyKcal > 0 ? opts.dailyKcal : null;

  if (sum > 1 + 1e-9) {
    // D3: the Large extra comes out of the other main meals first.
    const largeExtra = mains
      .filter((m) => sizes[m] === "large")
      .reduce((a, m) => a + startShare(m, null, pattern) * (SIZE_MULTIPLIER.large - 1), 0);
    const donors = mains.filter((m) => sizes[m] !== "large");
    const donorRoom = donors.reduce((a, m) => a + share[m]! * (1 - DONOR_MIN_FRACTION), 0);
    const take = Math.min(sum - 1, largeExtra, donorRoom);
    if (take > 0 && donorRoom > 0) {
      for (const m of donors) share[m] = share[m]! - (take * share[m]! * (1 - DONOR_MIN_FRACTION)) / donorRoom;
      sum -= take;
    }
    if (sum > 1 + 1e-9) for (const s of slots) share[s] = share[s]! / sum;
  } else if (!opts.declineFreed) {
    let pool = 1 - sum;
    const mainSkipped = MAIN_MEALS.some((m) => !slots.includes(m));
    if (mainSkipped && kcal && mains.length > 0) {
      const fill = SNACK_FILL_KCAL / kcal;
      for (const s of snacks) {
        const add = Math.min(pool, Math.max(0, fill - share[s]!));
        share[s] = share[s]! + add;
        pool -= add;
      }
    }
    const receivers = mains.length > 0 ? mains : snacks;
    const weights = receivers.map(
      (s) => share[s]! * (isMain(s) && sizes[s] === "light" ? LIGHT_EXTRA_WEIGHT : 1),
    );
    const wsum = weights.reduce((a, b) => a + b, 0);
    receivers.forEach((s, i) => {
      share[s] = share[s]! + (wsum > 0 ? (pool * weights[i]!) / wsum : pool / receivers.length);
    });
  }

  const spread = opts.spread;
  if (spread && slots.includes(spread) && share[spread]! > MEAL_CEILING_SHARE && kcal) {
    let excess = share[spread]! - MEAL_CEILING_SHARE;
    const cap = SNACK_FILL_KCAL / kcal;
    for (const s of snacks) {
      const add = Math.min(excess, Math.max(0, cap - share[s]!));
      share[s] = share[s]! + add;
      share[spread] = share[spread]! - add;
      excess -= add;
    }
  }
  return share;
}

/** Per-meal preferences that change the split, read from the profile. */
export type SplitPrefs = {
  sizes: MealSizes;
  declineFreed: boolean;
  spread: MealSourceSlot | null;
  /** D2: the user's own split for this setup, if any. */
  custom?: CustomShares | null;
  /** D2: day pattern (standard when missing). */
  pattern?: DayPattern;
};

/**
 * "breakfast,dinner,snack|breakfast:light,dinner:normal": the meal setup a D9 answer belongs to.
 * A day pattern other than Standard is appended, so keys saved before patterns existed still match.
 */
export function mealSetupKey(slots: MealSlotId[], sizes: MealSizes, pattern?: DayPattern | null): string {
  const mains = MAIN_MEALS.filter((m) => slots.includes(m)).map((m) => `${m}:${sizes[m] ?? "normal"}`);
  const base = `${slots.join(",")}|${mains.join(",")}`;
  return pattern && pattern !== "standard" ? `${base}|${pattern}` : base;
}

export function splitPrefs(
  profile:
    | Pick<UserProfile, "mealSizes" | "mealTiming" | "declineFreedShare" | "mealCeiling" | "customShares" | "dayPattern">
    | null
    | undefined,
  /** The profile's meal slots (slotsForMealsPerDay). */
  slots: MealSlotId[],
): SplitPrefs {
  const sizes = effectiveMealSizes(profile);
  const custom = customSharesFor(profile, slots);
  const pattern = dayPatternOf(profile);
  const c = profile?.mealCeiling;
  // A split the user set counts as kept for the ceiling (D2/D9), so Spread out doesn't apply to it.
  const spread =
    !custom && c && c.choice === "spread" && c.setup === mealSetupKey(slots, sizes, pattern) ? c.slot : null;
  return { sizes, declineFreed: profile?.declineFreedShare === true, spread, custom, pattern };
}

/** D9: the main meal above 60% of the day for this setup (before Spread out), if any. */
export function mealAboveCeiling(
  slots: MealSlotId[],
  prefs: Pick<SplitPrefs, "sizes" | "declineFreed" | "custom" | "pattern">,
  dailyKcal: number,
): { slot: MealSourceSlot; share: number } | null {
  // D2/D9: a share the user set counts as kept, so the ceiling note doesn't fire for it.
  if (prefs.custom) return null;
  const shares = slotShares(slots, {
    sizes: prefs.sizes,
    dailyKcal,
    declineFreed: prefs.declineFreed,
    pattern: prefs.pattern,
  });
  let top: { slot: MealSourceSlot; share: number } | null = null;
  for (const m of MAIN_MEALS) {
    const s = shares[m];
    if (s != null && s > MEAL_CEILING_SHARE && (!top || s > top.share)) top = { slot: m, share: s };
  }
  return top;
}

/**
 * D9: whether to show the Keep / Spread out notice. Not when the remembered answer is for this same
 * setup and the meal hasn't risen more than 10 percentage points above the share it was given for.
 */
export function shouldAskMealCeiling(
  over: { slot: MealSourceSlot; share: number } | null,
  remembered: MealCeilingChoice | null | undefined,
  setup: string,
): boolean {
  if (!over) return false;
  if (!remembered || remembered.setup !== setup || remembered.slot !== over.slot) return true;
  return over.share > remembered.share + CEILING_RECHECK_POINTS + 1e-9;
}

/**
 * D4: where freed calories went: what each meal gets over the same day with every main meal at its normal
 * size. A Light meal keeps part of its own freed share, but still ends lower, so it isn't a move to it.
 * `total` is how much lower the day ends when declined. Empty when nothing was freed.
 */
export function freedShareMoves(
  slots: MealSlotId[],
  sizes: MealSizes,
  dailyKcal: number,
  pattern?: DayPattern | null,
): { moves: { slot: MealSlotId; kcal: number }[]; total: number } {
  const moved = slotShares(slots, { sizes, dailyKcal, pattern });
  const kept = slotShares(slots, { sizes, dailyKcal, declineFreed: true, pattern });
  const keptSum = slots.reduce((a, s) => a + kept[s]!, 0);
  if (keptSum >= 1 - 1e-9) return { moves: [], total: 0 };
  const normalSlots = [...slots, ...MAIN_MEALS.filter((m) => !slots.includes(m))];
  const normalSizes = Object.fromEntries(Object.entries(sizes).filter(([, size]) => size !== "light")) as MealSizes;
  const normal = slotShares(normalSlots, { sizes: normalSizes, dailyKcal, pattern });
  const moves = slots
    .map((slot) => ({ slot, kcal: Math.round((moved[slot]! - normal[slot]!) * dailyKcal) }))
    .filter((m) => m.kcal > 0);
  return { moves, total: Math.round((1 - keptSum) * dailyKcal) };
}

/** @deprecated Kept for callers that only know the timing preset. */
export function slotShare(slot: MealSlotId, timing: MealTimingPreference | null | undefined): number {
  const mult = isMain(slot) ? SIZE_MULTIPLIER[sizesFromTiming(timing)[slot] ?? "normal"] : 1;
  return (BASE_SHARES[slot] ?? 0.1) * mult;
}

function whole(t: Partial<DailyTargets> | null | undefined, key: MacroKey): number {
  const v = t?.[key];
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
}

/** Split an integer total by weights so the parts are integers that add up exactly (largest remainder). */
export function splitInteger(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (!(sum > 0)) return weights.map((_, i) => (i === 0 ? total : 0));
  const exact = weights.map((w) => (total * w) / sum);
  const floors = exact.map(Math.floor);
  let left = total - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  return floors;
}

/**
 * Per-slot targets for cooked meals. Drinks and fixed slots (packaged snacks, locked, kept or eaten
 * meals) come off the day first; the rest is split by each slot's share (see slotShares).
 *
 * "Size today": a meal with daySize gets that fraction of its target; the removed amount moves to
 * the day's other cooked meals that aren't sized, or is dropped (the day ends lower) when none are.
 *
 * Snacks filled for a skipped main meal (or by Spread out) keep their amount when drinks or logged
 * meals count first; the main meals absorb the difference (D4). Declined freed share: each meal
 * keeps its own size and the day ends lower. Meals in `movedSlots` (skipped today with a Yes, D10)
 * take no share; their calories go to the open meals.
 *
 * Without daySize or a decline, cooked targets + fixed + drinks add up to the daily target exactly
 * (whole kcal and grams) unless fixed items already exceed it.
 */
export function splitMealTargets(input: {
  daily: DailyTargets;
  slots: MealTargetSlot[];
  drinks?: Partial<DailyTargets> | null;
  /** Older saves; use `sizes` instead. */
  timing?: MealTimingPreference | null;
  sizes?: MealSizes;
  /** D4: freed share was declined. */
  declineFreed?: boolean;
  /** D9: Spread out for this main meal. */
  spread?: MealSourceSlot | null;
  /** D10: meals skipped today whose calories the user chose to move to the open meals. */
  movedSlots?: MealSlotId[];
  /** D2: the user's own split. */
  custom?: CustomShares | null;
  /** D2: day pattern. */
  pattern?: DayPattern | null;
  /** F7: what picked snacks couldn't reach (below 0: went over), for the open main meals by their shares. */
  passOn?: DailyTargets | null;
}): Partial<Record<MealSlotId, DailyTargets>> {
  const cooked = input.slots.filter((s) => s.kind === "cooked");
  const out: Partial<Record<MealSlotId, DailyTargets>> = {};
  if (cooked.length === 0) return out;
  const sizes = { ...sizesFromTiming(input.timing), ...(input.sizes ?? {}) };
  const present = input.slots.map((s) => s.slot);
  const moved = (input.movedSlots ?? []).filter((m) => !present.includes(m));
  const decline = input.declineFreed === true;
  const shares = slotShares([...present, ...moved], {
    sizes,
    dailyKcal: whole(input.daily, "calories"),
    declineFreed: decline,
    spread: input.spread,
    custom: input.custom,
    pattern: input.pattern,
  });
  const weights = cooked.map((s) => shares[s.slot] ?? 0);
  const hasCookedMain = cooked.some((c) => isMain(c.slot));
  const pinned = cooked.map(
    (c) =>
      decline ||
      (hasCookedMain && isSnack(c.slot) && (shares[c.slot] ?? 0) > startShare(c.slot, input.custom, input.pattern) + 1e-9),
  );
  // Declined: the share of a meal skipped today with a Yes still goes to the open meals (mains first).
  const pinnedShare = [...weights];
  const movedShare = moved.reduce((a, m) => a + (shares[m] ?? 0), 0);
  if (decline && movedShare > 0) {
    const mainIdx = cooked.map((_, i) => i).filter((i) => isMain(cooked[i]!.slot));
    const recv = mainIdx.length > 0 ? mainIdx : cooked.map((_, i) => i);
    const w = recv.reduce((a, i) => a + weights[i]!, 0);
    for (const i of recv) pinnedShare[i] = pinnedShare[i]! + (w > 0 ? (movedShare * weights[i]!) / w : movedShare / recv.length);
  }
  const pinnedIdx = cooked.map((_, i) => i).filter((i) => pinned[i]);
  const absorbIdx = cooked.map((_, i) => i).filter((i) => !pinned[i]);

  const parts: Record<MacroKey, number[]> = {} as Record<MacroKey, number[]>;
  for (const key of KEYS) {
    const fixed = input.slots.reduce(
      (sum, s) => sum + (s.kind === "fixed" ? whole(s.nutrition, key) : 0),
      0,
    );
    const remaining = Math.max(0, whole(input.daily, key) - fixed - whole(input.drinks, key));
    if (pinnedIdx.length === 0) {
      parts[key] = splitInteger(remaining, weights);
      continue;
    }
    const want = pinnedIdx.map((i) => pinnedShare[i]! * whole(input.daily, key));
    let pinnedTotal = Math.min(remaining, Math.round(want.reduce((a, b) => a + b, 0)));
    // Nothing else open to absorb the rest: the pinned meals share it (unless declined).
    if (absorbIdx.length === 0 && !decline) pinnedTotal = remaining;
    const pinnedParts = splitInteger(pinnedTotal, want);
    const absorbParts = splitInteger(remaining - pinnedTotal, absorbIdx.map((i) => weights[i]!));
    const arr = new Array<number>(cooked.length).fill(0);
    pinnedIdx.forEach((i, j) => (arr[i] = pinnedParts[j]!));
    absorbIdx.forEach((i, j) => (arr[i] = absorbParts[j]!));
    parts[key] = arr;
  }

  // "Size today": move the removed part to open (unsized) cooked meals, or drop it.
  const sizeOf = (i: number) => {
    const d = (cooked[i] as { daySize?: number }).daySize;
    return typeof d === "number" && d > 0 && d < 1 ? d : 1;
  };
  const open = cooked.map((_, i) => i).filter((i) => sizeOf(i) === 1);
  if (input.passOn) {
    const mains = cooked.map((_, i) => i).filter((i) => isMain(cooked[i]!.slot));
    const to = mains.some((i) => sizeOf(i) === 1) ? mains.filter((i) => sizeOf(i) === 1) : mains;
    for (const key of KEYS) {
      const amount = whole(input.passOn, key);
      const add = splitInteger(Math.abs(amount), to.map((i) => weights[i]!));
      to.forEach((i, j) => (parts[key][i] = Math.max(0, parts[key][i]! + Math.sign(amount) * add[j]!)));
    }
  }
  for (const key of KEYS) {
    const arr = parts[key];
    let removed = 0;
    cooked.forEach((_, i) => {
      const f = sizeOf(i);
      if (f === 1) return;
      const keep = Math.round(arr[i]! * f);
      removed += arr[i]! - keep;
      arr[i] = keep;
    });
    if (removed > 0 && open.length > 0) {
      const add = splitInteger(removed, open.map((i) => weights[i]!));
      open.forEach((i, j) => (arr[i] = arr[i]! + add[j]!));
    }
  }

  // Protein floor: each main meal keeps ~20 g when another cooked meal can spare it.
  const prot = parts.protein;
  cooked.forEach((s, i) => {
    if (!isMain(s.slot) || prot[i]! >= MAIN_MEAL_MIN_PROTEIN) return;
    let need = MAIN_MEAL_MIN_PROTEIN - prot[i]!;
    const donors = cooked
      .map((_, j) => j)
      .filter((j) => j !== i && isMain(cooked[j]!.slot))
      .sort((a, b) => prot[b]! - prot[a]!);
    for (const j of donors) {
      const spare = Math.max(0, prot[j]! - MAIN_MEAL_MIN_PROTEIN);
      const take = Math.min(spare, need);
      prot[j] = prot[j]! - take;
      prot[i] = prot[i]! + take;
      need -= take;
      if (need <= 0) break;
    }
  });

  cooked.forEach((s, i) => {
    out[s.slot] = {
      calories: parts.calories[i]!,
      protein: parts.protein[i]!,
      carbs: parts.carbs[i]!,
      fat: parts.fat[i]!,
      fiber: parts.fiber[i]!,
    };
  });
  return out;
}

const SLOT_WORD: Record<MealSourceSlot, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };

/** "lunch, dinner and snack". */
export function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * One line for Today when meal sizes or skipped meals change how the day is split, e.g.
 * "Light breakfast and no lunch, so your snack and dinner get more." Meals already
 * `logged` today aren't named: nothing goes to them anymore. Null otherwise.
 */
export function mealShareNote(slots: MealSlotId[], sizes: MealSizes, logged: MealSlotId[] = []): string | null {
  const causes: string[] = [];
  const skipped = MAIN_MEALS.filter((m) => !slots.includes(m));
  const presentMains = MAIN_MEALS.filter((m) => slots.includes(m));
  for (const m of presentMains) {
    if (sizes[m] === "light") causes.push(`light ${SLOT_WORD[m]}`);
    if (sizes[m] === "large") causes.push(`large ${SLOT_WORD[m]}`);
  }
  for (const m of skipped) causes.push(`no ${SLOT_WORD[m]}`);
  if (causes.length === 0 || presentMains.length === 0) return null;
  const open = presentMains.filter((m) => !logged.includes(m));
  const cause = `${joinWords(causes).charAt(0).toUpperCase()}${joinWords(causes).slice(1)}`;
  // Only Large meals (nothing light or skipped): the other main meals give up a bit (D3).
  if (causes.every((c) => c.startsWith("large"))) {
    const large = open.some((m) => sizes[m] === "large");
    const others = open.filter((m) => sizes[m] !== "large");
    if (!large || others.length === 0) return null;
    return `${cause}, so ${joinWords(others)} ${others.length > 1 ? "get" : "gets"} a bit less.`;
  }
  const gainers: MealSlotId[] = [
    ...(skipped.length > 0 ? slots.filter((s) => isSnack(s) && !logged.includes(s)) : []),
    ...open.filter((m) => sizes[m] !== "light"),
  ];
  return gainers.length > 0 ? `${cause}, so ${getMore(gainers, false)}.` : null;
}

/** "lunch and dinner get a bit more", "snacks and dinner get more". */
function getMore(slots: MealSlotId[], aBit: boolean): string {
  const snacks = slots.filter(isSnack).length;
  const words = [
    ...(snacks > 0 ? [snacks > 1 ? "snacks" : "your snack"] : []),
    ...slots.filter((s) => !isSnack(s)),
  ];
  const plural = words.length > 1 || snacks > 1;
  return `${joinWords(words)} ${plural ? "get" : "gets"} ${aBit ? "a bit more" : "more"}`;
}

const SLOT_NAME: Record<MealSlotId, string> = {
  breakfast: "breakfast",
  lunch: "lunch",
  dinner: "dinner",
  snack: "snack",
  snack_2: "second snack",
  snack_3: "third snack",
};

/** "breakfast", "second snack"… for notes. */
export function slotName(slot: MealSlotId): string {
  return SLOT_NAME[slot] ?? slot;
}

/** Up to this much extra for each meal reads as "a bit more". */
const A_BIT_KCAL = 150;

/**
 * D4: the Today note for freed calories, naming where they went (or, when declined, that the day
 * ends lower). Only meals still to come are named, never one already `logged` (S-019). "A bit more" is
 * up to A_BIT_KCAL a meal. Null when nothing was freed (e.g. only a Large meal; mealShareNote
 * covers that) or no meal is left to get it.
 */
export function freedShareNote(
  slots: MealSlotId[],
  sizes: MealSizes,
  dailyKcal: number,
  declined: boolean,
  pattern?: DayPattern | null,
  logged: MealSlotId[] = [],
): string | null {
  const { moves: all, total } = freedShareMoves(slots, sizes, dailyKcal, pattern);
  const kcal = (n: number) => Math.round(n / 10) * 10;
  const moves = all.filter((m) => !logged.includes(m.slot) && kcal(m.kcal) > 0);
  if (total <= 0 || moves.length === 0) return null;
  const causes: string[] = [];
  for (const m of MAIN_MEALS) {
    if (!slots.includes(m)) causes.push(`no ${m}`);
    else if (sizes[m] === "light") causes.push(`light ${m}`);
  }
  if (causes.length === 0) return null;
  const cause = joinWords(causes);
  const lead = `${cause.charAt(0).toUpperCase()}${cause.slice(1)}`;
  if (declined) {
    return `${lead}, so today is about ${kcal(total).toLocaleString()} kcal lower.`;
  }
  return `${lead}, so ${getMore(moves.map((m) => m.slot), moves.every((m) => m.kcal <= A_BIT_KCAL))}.`;
}

/** D2: about how many kcal each meal gets with this split (rounded to 10), and a meal above 60%. */
export function splitPreview(
  profile:
    | Pick<UserProfile, "mealSizes" | "mealTiming" | "declineFreedShare" | "mealCeiling" | "customShares" | "dayPattern">
    | null
    | undefined,
  slots: MealSlotId[],
  dailyKcal: number,
): { kcal: Partial<Record<MealSlotId, number>>; over: { slot: MealSourceSlot; share: number; kcal: number } | null } {
  const prefs = splitPrefs(profile, slots);
  const shares = slotShares(slots, {
    sizes: prefs.sizes,
    dailyKcal,
    declineFreed: prefs.declineFreed,
    custom: prefs.custom,
    pattern: prefs.pattern,
  });
  const kcal: Partial<Record<MealSlotId, number>> = {};
  for (const s of slots) kcal[s] = Math.round(((shares[s] ?? 0) * dailyKcal) / 10) * 10;
  let over: { slot: MealSourceSlot; share: number; kcal: number } | null = null;
  for (const m of MAIN_MEALS) {
    const sh = shares[m];
    if (sh != null && sh > MEAL_CEILING_SHARE && (!over || sh > over.share)) over = { slot: m, share: sh, kcal: kcal[m]! };
  }
  return { kcal, over };
}

/**
 * D2: the profile fields Settings → Meal split saves for a day pattern and meal sizes. A pattern
 * replaces fine-tuned shares. A split the user picks counts as kept for the meal ceiling (D9): with
 * a meal above 60% it is saved as Keep for this setup, so the note returns only if the setup changes
 * or the meal rises more than 10 points.
 */
export function splitSaveFields(
  profile: Pick<UserProfile, "declineFreedShare" | "mealCeiling"> | null | undefined,
  slots: MealSlotId[],
  dailyKcal: number,
  choice: { pattern: DayPattern; sizes: MealSizes },
): Pick<UserProfile, "dayPattern" | "mealSizes" | "mealTiming" | "customShares"> & {
  mealCeiling?: MealCeilingChoice | null;
} {
  const fields = {
    dayPattern: choice.pattern === "standard" ? null : choice.pattern,
    mealSizes: choice.sizes,
    mealTiming: null,
    customShares: null,
  };
  const { over } = splitPreview({ ...profile, ...fields, mealCeiling: null }, slots, dailyKcal);
  if (!over) return fields;
  return {
    ...fields,
    mealCeiling: { setup: mealSetupKey(slots, choice.sizes, choice.pattern), slot: over.slot, share: over.share, choice: "keep" },
  };
}

/** D2: "Bigger dinner, light breakfast" — the split in words, for history and undo. */
export function splitInWords(pattern: DayPattern, sizes: MealSizes): string {
  const parts = [dayPatternLabel(pattern)];
  for (const m of MAIN_MEALS) {
    const size = sizes[m];
    if (size === "light" || size === "large") parts.push(`${size} ${m}`);
  }
  return parts.join(", ");
}
