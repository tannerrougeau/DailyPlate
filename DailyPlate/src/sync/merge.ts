/**
 * Merge rules (pure), rule A1.
 *
 * With a base (the copy this device and the account last agreed on), a merge decides by what
 * changed since then, not by device clocks: a unit changed on one side only takes that side.
 * When both sides changed a section or a plan day, they are merged field by field (a plan day:
 * meal by meal, lock by lock), and only a field or meal changed on both sides falls back to the
 * later edit. Without a base (first merge after an update), the later edit wins per unit.
 * On an exact tie the account's copy wins so every device lands on the same result.
 * Two rules keep a day right on every device: a re-size the app made never beats a meal the user
 * chose, and a day the app planned by itself never beats a day the user touched. A meal logged on
 * one device keeps the food it was logged with.
 * A deletion is kept as a tombstone, so a device that still has the item doesn't bring it back
 * (unless it changed the item after the deletion).
 */
import {
  DOC_VERSION,
  FINGERPRINT_VERSION,
  fingerprint,
  jsonbOrder,
  orderedFingerprint,
  type SyncDoc,
  type UnitEntry,
} from "./syncDoc";

/** This device's record of when each unit last changed. h = fingerprint, or "deleted". */
export type UnitMeta = { at: string; h: string };
export type SyncMeta = {
  /** The account this device's data is linked to; null until the first sign-in is settled. */
  linkedUserId: string | null;
  /** The account row's revision this device last saw. */
  revision: number | null;
  lastSyncedAt: string | null;
  units: Record<string, UnitMeta>;
  /** The kind of fingerprint in `units` (FINGERPRINT_VERSION); 1 = saved before item 73. */
  fp: number;
};

export const DELETED = "deleted";
const TOMBSTONE_DAYS = 180;

export function emptyMeta(): SyncMeta {
  return { linkedUserId: null, revision: null, lastSyncedAt: null, units: {}, fp: FINGERPRINT_VERSION };
}

/**
 * Notes saved before item 73, moved to the new fingerprint. A unit that still matches its old
 * fingerprint keeps its time, so updating the app never makes an old copy look freshly edited.
 */
export function upgradeFingerprints(
  values: Record<string, unknown>,
  meta: SyncMeta,
  base: BaseDoc | null,
): { meta: SyncMeta; base: BaseDoc | null } {
  const same = (key: string, h: string) =>
    key in values && (orderedFingerprint(values[key]) === h || orderedFingerprint(jsonbOrder(values[key])) === h);
  const units: SyncMeta["units"] = {};
  for (const [key, m] of Object.entries(meta.units)) {
    units[key] = m.h !== DELETED && same(key, m.h) ? { at: m.at, h: fingerprint(values[key]) } : m;
  }
  if (!base) return { meta: { ...meta, units, fp: FINGERPRINT_VERSION }, base };
  const baseUnits: BaseDoc["units"] = {};
  for (const [key, b] of Object.entries(base.units)) {
    if (b.h === DELETED) baseUnits[key] = b;
    else if (b.value !== undefined) baseUnits[key] = { h: fingerprint(b.value), value: b.value };
    else if (same(key, b.h)) baseUnits[key] = { h: fingerprint(values[key]) };
    // Otherwise it changed here since: without a base entry the later edit wins.
  }
  return { meta: { ...meta, units, fp: FINGERPRINT_VERSION }, base: { units: baseUnits } };
}

/** Stamp units whose value changed (or disappeared) since the last look. */
export function stampChanges(
  values: Record<string, unknown>,
  meta: SyncMeta,
  now: string,
): { meta: SyncMeta; changed: boolean } {
  const units: Record<string, UnitMeta> = { ...meta.units };
  let changed = false;
  // A new change is always later than the unit's last one (same millisecond, or a clock set back).
  const after = (prev: UnitMeta | undefined) =>
    prev && prev.at >= now ? new Date(new Date(prev.at).getTime() + 1).toISOString() : now;
  for (const [key, value] of Object.entries(values)) {
    const h = fingerprint(value);
    if (units[key]?.h !== h) {
      units[key] = { at: after(units[key]), h };
      changed = true;
    }
  }
  for (const [key, m] of Object.entries(units)) {
    if (!(key in values) && m.h !== DELETED) {
      units[key] = { at: after(m), h: DELETED };
      changed = true;
    }
  }
  return { meta: { ...meta, units }, changed };
}

/** Set every unit's time to `now` (used when this device's copy replaces the account's). */
export function stampAll(values: Record<string, unknown>, now: string, alsoDelete: string[] = []): Record<string, UnitMeta> {
  const units: Record<string, UnitMeta> = {};
  for (const [key, value] of Object.entries(values)) units[key] = { at: now, h: fingerprint(value) };
  for (const key of alsoDelete) if (!(key in values)) units[key] = { at: now, h: DELETED };
  return units;
}

/** Meta that matches a doc exactly (after applying it to the store). */
export function metaFromDoc(doc: SyncDoc): Record<string, UnitMeta> {
  const units: Record<string, UnitMeta> = {};
  for (const [key, e] of Object.entries(doc.units)) {
    units[key] = { at: e.at, h: "deleted" in e ? DELETED : fingerprint(e.value) };
  }
  return units;
}

export function localDoc(values: Record<string, unknown>, units: Record<string, UnitMeta>): SyncDoc {
  const out: Record<string, UnitEntry> = {};
  for (const [key, m] of Object.entries(units)) {
    if (m.h === DELETED) out[key] = { at: m.at, deleted: true };
    else if (key in values) out[key] = { at: m.at, value: values[key] };
  }
  return { v: DOC_VERSION, units: out };
}

function sameEntry(a: UnitEntry | undefined, b: UnitEntry | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.at !== b.at) return false;
  const aDel = "deleted" in a;
  const bDel = "deleted" in b;
  if (aDel || bDel) return aDel === bDel;
  return fingerprint(a.value) === fingerprint(b.value);
}

export type MergeResult = {
  doc: SyncDoc;
  /** This device has to take on changes from the account. */
  localChanged: boolean;
  /** The account has to be updated with this device's changes. */
  remoteChanged: boolean;
};

/**
 * The copy this device and the account last agreed on. Every unit keeps its fingerprint; sections
 * and plan days also keep their value, so both-sides changes can be merged field by field.
 */
export type BaseDoc = { units: Record<string, { h: string; value?: unknown }> };

/** Plan days older than this keep only a fingerprint in the base (to keep storage small). */
export const BASE_PLAN_DAYS_BACK = 14;

/** The first plan day whose value the base keeps: `BASE_PLAN_DAYS_BACK` days before today. */
export function basePlanCutoff(todayDateKey: string): string {
  const d = new Date(`${todayDateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - BASE_PLAN_DAYS_BACK);
  return d.toISOString().slice(0, 10);
}

/** Sections and plan days from `planCutoff` on keep their value; everything else only a fingerprint. */
function keepsValue(key: string, planCutoff: string): boolean {
  if (key.startsWith("s|")) return true;
  return key.startsWith("plan|") && key.slice(5) >= planCutoff;
}

/**
 * The base to store after a sync. Units without a value (older plan days, logs, recipes) still
 * tell which side changed them; if both did, the later edit wins (the rule without a base).
 */
export function baseFromDoc(doc: SyncDoc, todayDateKey: string): BaseDoc {
  const planCutoff = basePlanCutoff(todayDateKey);
  const units: BaseDoc["units"] = {};
  for (const [key, e] of Object.entries(doc.units)) {
    if ("deleted" in e) units[key] = { h: DELETED };
    else units[key] = keepsValue(key, planCutoff) ? { h: fingerprint(e.value), value: e.value } : { h: fingerprint(e.value) };
  }
  return { units };
}

const hashOf = (e: UnitEntry | undefined) => (!e || "deleted" in e ? DELETED : fingerprint(e.value));

/** Later edit wins; an exact tie goes to the account's copy. */
const later = (l: UnitEntry, r: UnitEntry) => (r.at >= l.at ? r : l);

type Fields = Record<string, unknown>;

/** Three-way merge of two maps against their base. Both-sides changes go to `localWins`'s side. */
function merge3(base: Fields, local: Fields, remote: Fields, localWins: boolean): Fields {
  const out: Fields = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const b = fingerprint(base[k]);
    const l = fingerprint(local[k]);
    const r = fingerprint(remote[k]);
    const value = l === b ? remote[k] : r === b ? local[k] : localWins ? local[k] : remote[k];
    if (value !== undefined) out[k] = value;
  }
  return out;
}

type Meal = { slot: string; selfPlanned?: true; recipe?: { id?: string } };
type PlanValue = { meals: Meal[]; dayLocked: boolean; lockedSlots: string[]; sources: Record<string, unknown> };

const bySlot = (meals: Meal[]): Record<string, Meal> => Object.fromEntries(meals.map((m) => [m.slot, m]));

/** Compared in turn: the food chosen, then its sides, then everything (portions the app re-sized). */
const MEAL_LEVELS: ((m: Meal) => unknown)[] = [
  (m) => ({ ...m, recipe: m.recipe?.id, sides: 0, portion: 0, scale: 0, generated: 0, selfPlanned: 0 }),
  (m) => ({ ...m, recipe: m.recipe?.id, portion: 0, scale: 0, generated: 0, selfPlanned: 0 }),
  (m) => m,
];

/** One meal changed on both sides: a food chosen on one side beats a re-size on the other. */
function mergeMeal(b: Meal | undefined, l: Meal | undefined, r: Meal | undefined, localWins: boolean): Meal | undefined {
  for (const level of MEAL_LEVELS) {
    const [bh, lh, rh] = [b, l, r].map((m) => (m ? fingerprint(level(m)) : DELETED));
    if (lh === rh) continue;
    if (lh === bh) return r;
    if (rh === bh) return l;
    return localWins ? l : r;
  }
  return r;
}
const asSet = (slots: string[]) => Object.fromEntries(slots.map((s) => [s, true]));

function mergePlan(base: PlanValue, local: PlanValue, remote: PlanValue, localWins: boolean): PlanValue {
  const [b, l, r] = [bySlot(base.meals), bySlot(local.meals), bySlot(remote.meals)];
  const meals: Record<string, Meal> = {};
  for (const slot of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const meal = mergeMeal(b[slot], l[slot], r[slot], localWins);
    if (meal) meals[slot] = meal;
  }
  // Keep the meals in the order the days already had them.
  const order = [...local.meals, ...remote.meals].map((m) => m.slot);
  const slots = [...new Set(order)].filter((s) => s in meals);
  return {
    meals: slots.map((s) => meals[s]),
    dayLocked: merge3({ v: base.dayLocked }, { v: local.dayLocked }, { v: remote.dayLocked }, localWins).v === true,
    lockedSlots: Object.keys(merge3(asSet(base.lockedSlots), asSet(local.lockedSlots), asSet(remote.lockedSlots), localWins)).sort(),
    sources: merge3(base.sources, local.sources, remote.sources, localWins),
  };
}

/** Both sides changed a unit since the base: merge it field by field where we can. */
function mergeBothChanged(key: string, b: { value?: unknown } | undefined, l: UnitEntry, r: UnitEntry): UnitEntry {
  if ("deleted" in l || "deleted" in r || b?.value == null) return later(l, r);
  const localWins = l.at > r.at;
  const at = localWins ? l.at : r.at;
  if (key.startsWith("plan|")) {
    const plans = [b.value, l.value, r.value] as PlanValue[];
    const unique = (p: PlanValue) => new Set(p.meals.map((m) => m.slot)).size === p.meals.length;
    if (!plans.every(unique)) return later(l, r); // one meal per slot is expected; don't collapse
    return { at, value: mergePlan(b.value as PlanValue, l.value as PlanValue, r.value as PlanValue, localWins) };
  }
  if (key.startsWith("s|")) {
    return { at, value: merge3(b.value as Fields, l.value as Fields, r.value as Fields, localWins) };
  }
  return later(l, r);
}

const liveLogSlots = (doc: SyncDoc, date: string) =>
  Object.entries(doc.units).flatMap(([k, e]) => (k.startsWith(`log|${date}|`) && !("deleted" in e) ? [k.slice(`log|${date}|`.length)] : []));

/** The user did something on this day here: anything logged, locked, or not planned by the app itself. */
function dayTouched(doc: SyncDoc, date: string, plan: PlanValue): boolean {
  return (
    plan.dayLocked ||
    plan.lockedSlots.length > 0 ||
    Object.keys(plan.sources).length > 0 ||
    plan.meals.some((m) => !m.selfPlanned) ||
    liveLogSlots(doc, date).length > 0
  );
}

/** Both sides planned the same new day: a day only the app planned gives way to one the user touched. */
function pickNewDay(date: string, l: UnitEntry, r: UnitEntry, local: SyncDoc, remote: SyncDoc): UnitEntry {
  if ("deleted" in l || "deleted" in r) return later(l, r);
  const here = dayTouched(local, date, l.value as PlanValue);
  const there = dayTouched(remote, date, r.value as PlanValue);
  if (here && there) return later(l, r);
  return here ? l : r;
}

/** A meal logged on one side only since the base keeps that side's food, so a log never sits on another meal. */
function keepLoggedMeals(date: string, pick: UnitEntry, local: SyncDoc, remote: SyncDoc, base: BaseDoc | null): UnitEntry {
  if ("deleted" in pick) return pick;
  const plan = pick.value as PlanValue;
  let meals = plan.meals;
  for (const slot of new Set([...liveLogSlots(local, date), ...liveLogSlots(remote, date)])) {
    const key = `log|${date}|${slot}`;
    const [l, r] = [local.units[key], remote.units[key]];
    const [lh, rh, bh] = [hashOf(l), hashOf(r), base?.units[key]?.h ?? DELETED];
    if (lh === rh) continue;
    const fromLocal = lh === bh ? false : rh === bh ? true : later(l, r) === l;
    if ((fromLocal ? lh : rh) === DELETED) continue; // the log was removed, not made, on that side
    const day = (fromLocal ? local : remote).units[`plan|${date}`];
    const meal = !day || "deleted" in day ? undefined : (day.value as PlanValue).meals.find((m) => m.slot === slot);
    if (!meal) continue;
    meals = meals.some((m) => m.slot === slot) ? meals.map((m) => (m.slot === slot ? meal : m)) : [...meals, meal];
  }
  if (meals === plan.meals || fingerprint(meals) === fingerprint(plan.meals)) return pick;
  return { at: pick.at, value: { ...plan, meals } };
}

export function mergeDocs(
  local: SyncDoc,
  remote: SyncDoc | null,
  now: Date = new Date(),
  base: BaseDoc | null = null,
): MergeResult {
  const remoteUnits = remote?.units ?? {};
  const keys = new Set([...Object.keys(local.units), ...Object.keys(remoteUnits)]);
  const cutoff = new Date(now.getTime() - TOMBSTONE_DAYS * 86_400_000).toISOString();
  const units: Record<string, UnitEntry> = {};
  let localChanged = false;
  let remoteChanged = remote == null;
  for (const key of keys) {
    const l = local.units[key];
    const r = remoteUnits[key];
    let pick: UnitEntry | undefined;
    const date = key.startsWith("plan|") ? key.slice(5) : null;
    if (!l || !r) pick = l ?? r;
    else if (!base) pick = date ? pickNewDay(date, l, r, local, remote!) : later(l, r);
    else {
      const b = base.units[key];
      const bh = b?.h ?? DELETED;
      const lh = hashOf(l);
      const rh = hashOf(r);
      if (lh === rh) pick = r;
      else if (lh === bh) pick = r; // only the account changed it (whatever the clocks say)
      else if (rh === bh) pick = l; // only this device changed it
      else if (date && !b) pick = pickNewDay(date, l, r, local, remote!);
      else pick = mergeBothChanged(key, b, l, r);
    }
    if (pick && date && l && r) pick = keepLoggedMeals(date, pick, local, remote!, base);
    if (!pick) continue;
    if ("deleted" in pick && pick.at < cutoff) continue; // old tombstones are dropped
    units[key] = pick;
    if (!sameEntry(pick, l)) localChanged = true;
    if (!sameEntry(pick, r)) remoteChanged = true;
  }
  if (remote && Object.keys(remoteUnits).some((k) => !(k in units))) remoteChanged = true;
  return { doc: { v: DOC_VERSION, units }, localChanged, remoteChanged };
}
