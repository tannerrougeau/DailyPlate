import { createStore } from "zustand/vanilla";
import type { AppState } from "@/store/useAppStore";
import type { RemoteRow, RemoteStore } from "@/sync/supabase";
import type { SyncDoc } from "@/sync/syncDoc";

export const TODAY = "2026-12-14";

export function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

/** The account fields of the store with their defaults (as in useAppStore). */
export function defaults() {
  return {
    todayDateKey: TODAY,
    onboardingComplete: false,
    userProfile: null,
    targets: { calories: 2000, protein: 165, carbs: 220, fat: 73, fiber: 31 },
    profileAnchoredAt: null,
    adaptiveTdeeEstimate: null,
    tdeeFeedbackHistory: [],
    lastFeedbackSubmittedAt: null,
    lastFeedbackPromptDismissedAt: null,
    displayPrefs: null,
    dismissedUsageNotes: { today: false, plan: false, recipes: false, grocery: false, calorieFloor: false },
    lastBeverageBySlot: {},
    checkpoints: [],
    todayHouseholdOverride: null,
    favoriteIds: [],
    dislikedIds: [],
    swapLog: [],
    grocerySelectedDateKeys: [],
    groceryCheckedKeys: [],
    groceryOwnedKeys: [],
    pantryCheckedKeys: [],
    pantryAmounts: {},
    unassumedMeals: {},
    leftoverOfferDeclined: [],
    autoPlannedDateKey: null,
    questionLog: {},
    lastQuestionAskedAt: null,
    questionSkipStreak: 0,
    lastNextStepAt: null,
    dailyPlans: {},
    plannedMeals: [],
    lockedDays: [],
    lockedMeals: [],
    slotSourceOverrides: {},
    mealTracking: {},
    snackLogs: {},
    userRecipes: [],
    myFoods: [],
    savedSnacks: [],
    // device-only
    scanCorrections: false,
    scanNoticeSeen: false,
    pendingBarcodes: [],
  };
}

/** A small stand-in for useAppStore with the same account fields. */
export function makeStore(overrides: Record<string, unknown> = {}) {
  const initial = { ...defaults(), normalizeProfileDefaults: () => {} };
  const store = createStore<Record<string, unknown>>(() => ({ ...initial, ...overrides }));
  return Object.assign(store, { getInitialState: () => initial }) as unknown as Parameters<
    typeof import("@/sync/syncEngine").createSyncEngine
  >[0]["store"] & { getState: () => AppState };
}

export const profile = (goal = "maintain") => ({ goal, age: 38, sex: "male", heightCm: 178, weightKg: 86 });

export const meal = (slot: string, name: string) => ({ slot, recipe: { id: name.toLowerCase(), name }, scale: 1 });

export const log = (at: string, calories = 500) => ({ status: "all" as const, loggedAt: at, calories });

/** What Postgres jsonb gives back: the same data, with object keys in its own order (length, then bytes). */
export function asJsonb<T>(v: T): T {
  if (Array.isArray(v)) return v.map(asJsonb) as T;
  if (v == null || typeof v !== "object") return v;
  const keys = Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(keys.map((k) => [k, asJsonb((v as Record<string, unknown>)[k])])) as T;
}

/** The account's row, in memory, with the same revision check and key order as the real table. */
export function fakeRemote() {
  const rows = new Map<string, RemoteRow>();
  let offline = false;
  const calls = { fetch: 0, insert: 0, update: 0, conflicts: 0 };
  const clone = <T>(v: T): T => asJsonb(JSON.parse(JSON.stringify(v)));
  const remote: RemoteStore = {
    async fetch(userId) {
      calls.fetch++;
      if (offline) throw new Error("offline");
      const row = rows.get(userId);
      return row ? clone(row) : null;
    },
    async insert(userId, doc: SyncDoc) {
      calls.insert++;
      if (offline) throw new Error("offline");
      if (rows.has(userId)) {
        calls.conflicts++;
        return "conflict";
      }
      rows.set(userId, { doc: clone(doc), revision: 1 });
      return { revision: 1 };
    },
    async update(userId, doc: SyncDoc, revision) {
      calls.update++;
      if (offline) throw new Error("offline");
      const row = rows.get(userId);
      if (!row || row.revision !== revision) {
        calls.conflicts++;
        return "conflict";
      }
      rows.set(userId, { doc: clone(doc), revision: revision + 1 });
      return { revision: revision + 1 };
    },
  };
  return {
    remote,
    rows,
    calls,
    setOffline: (v: boolean) => {
      offline = v;
    },
  };
}

/** A clock the test moves forward. */
export function clock(start = "2026-12-14T08:00:00.000Z") {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    advance: (mins: number) => {
      t += mins * 60_000;
    },
  };
}
