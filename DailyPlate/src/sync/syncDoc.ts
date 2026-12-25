/**
 * The synced document: the store's account data split into small "units", each with its own
 * timestamp, so two devices editing different things never overwrite each other.
 *
 * Unit keys:
 *   s|profile, s|settings, s|taste, s|grocery, s|questions   whole sections
 *   plan|<date>                 that day's planned meals, locks and buy/cook choices
 *   log|<date>|<slot>           one logged meal
 *   snack|<date>|<loggedAt>     one logged snack
 *   recipe|<id>, food|<id>, savedSnack|<id>
 *
 * Anything not listed in SYNCED_FIELDS stays on this device (scan corrections, scan notice,
 * pending barcodes, nav, today's date, usage events, the question queue, dev flags).
 */
import type { AppState } from "@/store/useAppStore";
import type { DayMealTracking, MealSlotId, MealTrackingEntry, PlannedMeal, Recipe } from "@/types";
import type { FoodItem } from "@/utils/foodTypes";
import type { SavedSnack } from "@/utils/snackItems";
import { mealLockKey } from "@/utils/mealLocks";

export const DOC_VERSION = 1;

export type UnitEntry = { at: string; value: unknown } | { at: string; deleted: true };
export type SyncDoc = { v: number; units: Record<string, UnitEntry> };

const SECTIONS = {
  profile: [
    "onboardingComplete",
    "userProfile",
    "targets",
    "profileAnchoredAt",
    "adaptiveTdeeEstimate",
    "tdeeFeedbackHistory",
    "lastFeedbackSubmittedAt",
    "lastFeedbackPromptDismissedAt",
  ],
  settings: [
    "displayPrefs",
    "dismissedUsageNotes",
    "lastBeverageBySlot",
    "checkpoints",
    "todayHouseholdOverride",
    "unassumedMeals",
    "leftoverOfferDeclined",
    "autoPlannedDateKey",
  ],
  taste: ["favoriteIds", "dislikedIds", "swapLog"],
  grocery: ["grocerySelectedDateKeys", "groceryCheckedKeys", "groceryOwnedKeys", "pantryCheckedKeys", "pantryAmounts"],
  questions: ["questionLog", "lastQuestionAskedAt", "questionSkipStreak", "lastNextStepAt"],
} as const satisfies Record<string, readonly (keyof AppState)[]>;

type SectionField = (typeof SECTIONS)[keyof typeof SECTIONS][number];

/** Every store field that is part of the account (and so replaced when the account's data is kept). */
export const SYNCED_FIELDS = [
  ...Object.values(SECTIONS).flat(),
  "dailyPlans",
  "plannedMeals",
  "lockedDays",
  "lockedMeals",
  "slotSourceOverrides",
  "mealTracking",
  "snackLogs",
  "userRecipes",
  "myFoods",
  "savedSnacks",
] as const satisfies readonly (keyof AppState)[];

export type SyncedField = (typeof SYNCED_FIELDS)[number];
export type SyncedState = Pick<AppState, SyncedField | "todayDateKey">;

type PlanUnit = {
  meals: PlannedMeal[];
  dayLocked: boolean;
  lockedSlots: string[];
  sources: Record<string, "buy" | "cook">;
};

const SEP = "|";

/** The account data as a flat map of unit key → value. */
export function toUnits(s: SyncedState): Record<string, unknown> {
  const units: Record<string, unknown> = {};
  for (const [name, fields] of Object.entries(SECTIONS)) {
    const value: Record<string, unknown> = {};
    for (const f of fields) value[f] = s[f as SectionField] ?? null;
    units[`s${SEP}${name}`] = value;
  }

  const dailyPlans = { ...s.dailyPlans };
  // plannedMeals mirrors today's plan; older saves may only have it there.
  if (s.plannedMeals.length > 0 && !(dailyPlans[s.todayDateKey]?.length)) {
    dailyPlans[s.todayDateKey] = s.plannedMeals;
  }
  const lockedSlotsByDate = new Map<string, string[]>();
  for (const key of s.lockedMeals) {
    const i = key.lastIndexOf(":");
    if (i <= 0) continue;
    const date = key.slice(0, i);
    lockedSlotsByDate.set(date, [...(lockedSlotsByDate.get(date) ?? []), key.slice(i + 1)]);
  }
  const dates = new Set([
    ...Object.keys(dailyPlans),
    ...s.lockedDays,
    ...lockedSlotsByDate.keys(),
    ...Object.keys(s.slotSourceOverrides ?? {}),
  ]);
  for (const date of dates) {
    const plan: PlanUnit = {
      meals: dailyPlans[date] ?? [],
      dayLocked: s.lockedDays.includes(date),
      lockedSlots: [...(lockedSlotsByDate.get(date) ?? [])].sort(),
      sources: { ...(s.slotSourceOverrides?.[date] ?? {}) } as Record<string, "buy" | "cook">,
    };
    if (plan.meals.length === 0 && !plan.dayLocked && plan.lockedSlots.length === 0 && Object.keys(plan.sources).length === 0) {
      continue;
    }
    units[`plan${SEP}${date}`] = plan;
  }

  for (const [date, day] of Object.entries(s.mealTracking ?? {})) {
    for (const [slot, entry] of Object.entries(day ?? {})) {
      if (entry) units[`log${SEP}${date}${SEP}${slot}`] = entry;
    }
  }
  for (const [date, entries] of Object.entries(s.snackLogs ?? {})) {
    for (const entry of entries ?? []) units[`snack${SEP}${date}${SEP}${entry.loggedAt}`] = entry;
  }
  for (const r of s.userRecipes ?? []) units[`recipe${SEP}${r.id}`] = r;
  for (const f of s.myFoods ?? []) units[`food${SEP}${f.id}`] = f;
  for (const sn of s.savedSnacks ?? []) units[`savedSnack${SEP}${sn.id}`] = sn;
  return units;
}

/**
 * Rebuild the synced store fields from units. Fields with no unit get the store's defaults, so
 * this replaces the account part of the store completely. `orderHint` keeps this device's list
 * order for recipes, foods and snacks; new ones go at the end.
 */
export function fromUnits(
  units: Record<string, unknown>,
  defaults: SyncedState,
  todayDateKey: string,
  orderHint?: Pick<SyncedState, "userRecipes" | "myFoods" | "savedSnacks">,
): Pick<AppState, SyncedField> {
  const out = {} as Record<SyncedField, unknown>;
  for (const [name, fields] of Object.entries(SECTIONS)) {
    const value = (units[`s${SEP}${name}`] ?? {}) as Record<string, unknown>;
    for (const f of fields) {
      out[f as SectionField] = f in value && value[f] != null ? value[f] : defaults[f as SectionField];
    }
  }

  const dailyPlans: Record<string, PlannedMeal[]> = {};
  const lockedDays: string[] = [];
  const lockedMeals: string[] = [];
  const slotSourceOverrides: Record<string, Record<string, "buy" | "cook">> = {};
  const mealTracking: Record<string, DayMealTracking> = {};
  const snackLogs: Record<string, MealTrackingEntry[]> = {};
  const recipes = new Map<string, Recipe>();
  const foods = new Map<string, FoodItem>();
  const snacks = new Map<string, SavedSnack>();

  for (const key of Object.keys(units).sort()) {
    const value = units[key];
    const [kind, a, ...rest] = key.split(SEP);
    const b = rest.join(SEP);
    if (kind === "plan") {
      const p = value as PlanUnit;
      if (p.meals.length > 0) dailyPlans[a] = p.meals;
      if (p.dayLocked) lockedDays.push(a);
      for (const slot of p.lockedSlots) lockedMeals.push(mealLockKey(a, slot as MealSlotId));
      if (Object.keys(p.sources).length > 0) slotSourceOverrides[a] = p.sources;
    } else if (kind === "log") {
      (mealTracking[a] ??= {})[b as MealSlotId] = value as MealTrackingEntry;
    } else if (kind === "snack") {
      (snackLogs[a] ??= []).push(value as MealTrackingEntry);
    } else if (kind === "recipe") {
      recipes.set(rest.length ? `${a}${SEP}${b}` : a, value as Recipe);
    } else if (kind === "food") {
      foods.set(rest.length ? `${a}${SEP}${b}` : a, value as FoodItem);
    } else if (kind === "savedSnack") {
      snacks.set(rest.length ? `${a}${SEP}${b}` : a, value as SavedSnack);
    }
  }

  Object.assign(out, {
    dailyPlans,
    plannedMeals: dailyPlans[todayDateKey] ?? [],
    lockedDays,
    lockedMeals,
    slotSourceOverrides,
    mealTracking,
    snackLogs,
    userRecipes: ordered(recipes, orderHint?.userRecipes),
    myFoods: ordered(foods, orderHint?.myFoods),
    savedSnacks: ordered(snacks, orderHint?.savedSnacks),
  });
  return out as Pick<AppState, SyncedField>;
}

function ordered<T extends { id: string }>(byId: Map<string, T>, hint: T[] | undefined): T[] {
  const result: T[] = [];
  for (const item of hint ?? []) {
    const next = byId.get(item.id);
    if (next) {
      result.push(next);
      byId.delete(item.id);
    }
  }
  return [...result, ...byId.values()];
}

/** Values of the units that are not deleted. */
export function liveValues(doc: SyncDoc): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, e] of Object.entries(doc.units)) if (!("deleted" in e)) out[k] = e.value;
  return out;
}

/** True when the units hold anything worth keeping (a finished profile, a plan, a log, a recipe or a food). */
export function hasAccountData(values: Record<string, unknown>): boolean {
  const profile = values[`s${SEP}profile`] as { onboardingComplete?: boolean; userProfile?: unknown } | undefined;
  if (profile?.onboardingComplete || profile?.userProfile) return true;
  return Object.keys(values).some((k) => /^(plan|log|snack|recipe|food|savedSnack)\|/.test(k));
}

export type DataSummary = {
  goal: string | null;
  calories: number | null;
  daysPlanned: number;
  daysLogged: number;
  customRecipes: number;
  savedFoods: number;
  lastChanged: string | null;
};

/** What the "Which data do you want to keep?" cards show. */
export function summarize(values: Record<string, unknown>, lastChanged: string | null): DataSummary {
  const profile = values[`s${SEP}profile`] as
    | { userProfile?: { goal?: string } | null; targets?: { calories?: number } | null }
    | undefined;
  const logged = new Set<string>();
  let daysPlanned = 0;
  let customRecipes = 0;
  let savedFoods = 0;
  for (const [key, value] of Object.entries(values)) {
    const [kind, a] = key.split(SEP);
    if (kind === "plan" && (value as PlanUnit).meals.length > 0) daysPlanned++;
    else if (kind === "log" || kind === "snack") logged.add(a);
    else if (kind === "recipe") customRecipes++;
    else if (kind === "food") savedFoods++;
  }
  return {
    goal: profile?.userProfile?.goal ?? null,
    calories: profile?.userProfile ? (profile.targets?.calories ?? null) : null,
    daysPlanned,
    daysLogged: logged.size,
    customRecipes,
    savedFoods,
    lastChanged,
  };
}

/** Latest timestamp in a doc. */
export function lastChangedAt(doc: SyncDoc): string | null {
  let latest: string | null = null;
  for (const e of Object.values(doc.units)) if (!latest || e.at > latest) latest = e.at;
  return latest;
}

/** Which fingerprint the saved sync notes use. 2 = key order ignored (item 73). */
export const FINGERPRINT_VERSION = 2;

/**
 * Object keys in the order Postgres jsonb returns them (length, then bytes). The account's column is
 * jsonb, so the same data comes back with its keys in another order than it was saved in.
 */
export function jsonbOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonbOrder);
  if (value == null || typeof value !== "object") return value;
  const keys = Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(keys.map((k) => [k, jsonbOrder((value as Record<string, unknown>)[k])]));
}

/** Small, stable fingerprint of a value, whatever order its keys are in; used to spot changed units. */
export function fingerprint(value: unknown): string {
  return orderedFingerprint(jsonbOrder(value));
}

/** FNV-1a over the JSON as is. Before item 73 this was the fingerprint, so key order counted as a change. */
export function orderedFingerprint(value: unknown): string {
  const text = JSON.stringify(value) ?? "";
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}.${text.length.toString(36)}`;
}
