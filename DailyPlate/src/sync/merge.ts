/**
 * Merge rules (pure). Each unit carries the time it was last changed; for every unit the newer
 * change wins, and on an exact tie the account's copy wins so every device lands on the same result.
 * A deletion is kept as a tombstone, so a device that still has the item doesn't bring it back
 * (unless it changed the item after the deletion).
 */
import { DOC_VERSION, fingerprint, type SyncDoc, type UnitEntry } from "./syncDoc";

/** This device's record of when each unit last changed. h = fingerprint, or "deleted". */
export type UnitMeta = { at: string; h: string };
export type SyncMeta = {
  /** The account this device's data is linked to; null until the first sign-in is settled. */
  linkedUserId: string | null;
  /** The account row's revision this device last saw. */
  revision: number | null;
  lastSyncedAt: string | null;
  units: Record<string, UnitMeta>;
};

export const DELETED = "deleted";
const TOMBSTONE_DAYS = 180;

export function emptyMeta(): SyncMeta {
  return { linkedUserId: null, revision: null, lastSyncedAt: null, units: {} };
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

export function mergeDocs(local: SyncDoc, remote: SyncDoc | null, now: Date = new Date()): MergeResult {
  const remoteUnits = remote?.units ?? {};
  const keys = new Set([...Object.keys(local.units), ...Object.keys(remoteUnits)]);
  const cutoff = new Date(now.getTime() - TOMBSTONE_DAYS * 86_400_000).toISOString();
  const units: Record<string, UnitEntry> = {};
  let localChanged = false;
  let remoteChanged = remote == null;
  for (const key of keys) {
    const l = local.units[key];
    const r = remoteUnits[key];
    const pick = !l ? r : !r ? l : r.at >= l.at ? r : l;
    if (!pick) continue;
    if ("deleted" in pick && pick.at < cutoff) continue; // old tombstones are dropped
    units[key] = pick;
    if (!sameEntry(pick, l)) localChanged = true;
    if (!sameEntry(pick, r)) remoteChanged = true;
  }
  if (remote && Object.keys(remoteUnits).some((k) => !(k in units))) remoteChanged = true;
  return { doc: { v: DOC_VERSION, units }, localChanged, remoteChanged };
}
