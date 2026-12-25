import "@/test/pinnedClock";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastSyncedText, syncStatusText } from "@/components/AccountSection";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { baseProfile } from "@/store/__tests__/storeHelpers";
import { caughtUp } from "@/sync/accountGate";
import { baseFromDoc, DELETED, emptyMeta, localDoc, mergeDocs, stampChanges, upgradeFingerprints } from "@/sync/merge";
import { fingerprint, jsonbOrder, liveValues, orderedFingerprint, toUnits, type SyncDoc } from "@/sync/syncDoc";
import { BASE_KEY, createSyncEngine, META_KEY, useSyncUi, type SyncEngine } from "@/sync/syncEngine";
import type { MealSlotId, PlannedMeal } from "@/types";
import { computeDailyTargets } from "@/utils/tdee";
import { withPlanningDefaults } from "@/utils/planningPrefs";
import { foodLogForServings, mealsForDateKey, sumTrackedMacros } from "@/utils/mealTracking";
import { asJsonb, clock, defaults, fakeRemote, log, makeStore, meal, memoryStorage, profile, TODAY } from "./helpers";

const USER = "user-1";
const engines: SyncEngine[] = [];

function device(over: Record<string, unknown>, remote: ReturnType<typeof fakeRemote>, c: ReturnType<typeof clock>, opts = {}) {
  const store = makeStore(over);
  const storage = memoryStorage();
  const engine = createSyncEngine({ store, remote: remote.remote, storage, now: c.now, debounceMs: 60_000, ...opts });
  engines.push(engine);
  return { store, engine, storage };
}

afterEach(() => {
  while (engines.length) engines.pop()!.dispose();
  useSyncUi.setState({ status: "off", choice: null, lastSyncedAt: null, checkedAccount: false, recovering: false });
});

const own = (slot: string, name: string) => ({ ...meal(slot, name), selfPlanned: true });
const names = (d: ReturnType<typeof device>) => d.store.getState().dailyPlans[TODAY].map((m) => m.recipe.name);

async function pair(day: unknown[] = [meal("lunch", "Bowl"), meal("dinner", "Stew")]) {
  const remote = fakeRemote();
  const c = clock();
  const phone = device({ onboardingComplete: true, userProfile: profile(), dailyPlans: day.length ? { [TODAY]: day } : {} }, remote, c);
  await phone.engine.start(USER, "a@b.c");
  const laptop = device({}, remote, c);
  await laptop.engine.start(USER, "a@b.c");
  return { remote, c, phone, laptop };
}

describe("item 73: the account hands data back with its keys in another order", () => {
  it("that isn't a change", () => {
    const value = { slot: "lunch", id: "x", list: [{ bb: 1, a: 2 }] };
    expect(JSON.stringify(asJsonb(value))).not.toBe(JSON.stringify(value));
    expect(fingerprint(asJsonb(value))).toBe(fingerprint(value));
    expect(fingerprint({ ...value, id: "y" })).not.toBe(fingerprint(value));
    expect(fingerprint([1, 2])).not.toBe(fingerprint([2, 1]));
  });

  it("opening the laptop without changing anything saves nothing", async () => {
    const { remote, c, laptop } = await pair();
    const before = remote.calls.update;
    for (let i = 0; i < 3; i++) {
      c.advance(5);
      await laptop.engine.syncNow();
    }
    expect(remote.calls.update).toBe(before);
  });

  it("a swap and log made offline on the phone survive the laptop being opened later", async () => {
    const { remote, c, phone, laptop } = await pair();
    c.advance(1);
    remote.setOffline(true);
    phone.store.setState({
      dailyPlans: { [TODAY]: [meal("lunch", "Salmon"), meal("dinner", "Stew")] },
      mealTracking: { [TODAY]: { lunch: log(c.now().toISOString(), 640) } },
    } as never);
    await phone.engine.syncNow();
    remote.setOffline(false);
    c.advance(5);
    await laptop.engine.syncNow();
    c.advance(1);
    await phone.engine.syncNow();
    await laptop.engine.syncNow();
    expect(names(laptop)).toEqual(["Salmon", "Stew"]);
    expect(names(phone)).toEqual(["Salmon", "Stew"]);
  });
});

describe("item 73: a laptop left open plans the new day by itself", () => {
  const phoneDay = (at: string) => ({
    dailyPlans: { [TODAY]: [meal("lunch", "Salmon"), own("dinner", "Stew")] },
    mealTracking: { [TODAY]: { lunch: log(at, 640) } },
  });
  const laptopDay = { dailyPlans: { [TODAY]: [own("lunch", "Pasta"), own("dinner", "Tacos")] } };

  it("the phone's day wins on both devices, though the laptop's plan is newer", async () => {
    const { c, phone, laptop } = await pair([]);
    c.advance(1);
    phone.store.setState(phoneDay(c.now().toISOString()) as never);
    await phone.engine.syncNow();
    c.advance(300);
    laptop.store.setState(laptopDay as never);
    await laptop.engine.syncNow();
    await phone.engine.syncNow();
    for (const d of [phone, laptop]) {
      expect(names(d)).toEqual(["Salmon", "Stew"]);
      expect(d.store.getState().mealTracking[TODAY].lunch?.calories).toBe(640);
    }
  });

  it("also when the laptop saved first and the phone was offline", async () => {
    const { c, phone, laptop } = await pair([]);
    c.advance(1);
    phone.store.setState(phoneDay(c.now().toISOString()) as never);
    c.advance(300);
    laptop.store.setState(laptopDay as never);
    await laptop.engine.syncNow();
    await phone.engine.syncNow();
    await laptop.engine.syncNow();
    for (const d of [phone, laptop]) expect(names(d)).toEqual(["Salmon", "Stew"]);
  });

  it("neither day touched: both devices end on the account's", async () => {
    const { c, phone, laptop } = await pair([]);
    phone.store.setState({ dailyPlans: { [TODAY]: [own("lunch", "Soup")] } } as never);
    await phone.engine.syncNow();
    c.advance(300);
    laptop.store.setState(laptopDay as never);
    await laptop.engine.syncNow();
    expect(names(laptop)).toEqual(["Soup"]);
  });

  it("looks at the account before planning, but not for longer than the wait", async () => {
    const order: string[] = [];
    await caughtUp(true, async () => void order.push("sync"));
    order.push("plan");
    expect(order).toEqual(["sync", "plan"]);
    await caughtUp(true, () => new Promise(() => {}), 5);
    await caughtUp(true, () => Promise.reject(new Error("offline")));
    const sync = vi.fn();
    await caughtUp(false, sync);
    expect(sync).not.toHaveBeenCalled();
  });
});

describe("item 73: merging one day", () => {
  const T = ["08", "09", "10"].map((h) => `2026-12-14T${h}:00:00.000Z`);
  const doc = (over: Record<string, unknown>, at: string): SyncDoc => {
    const values = toUnits({ ...defaults(), ...over } as never);
    return localDoc(values, stampChanges(values, emptyMeta(), at).meta.units);
  };
  const lunch = (d: SyncDoc) => (liveValues(d)[`plan|${TODAY}`] as { meals: PlannedMeal[] }).meals[0].recipe.name;
  const day = (m: unknown, entry?: unknown) => ({ dailyPlans: { [TODAY]: [m] }, ...(entry ? { mealTracking: { [TODAY]: { lunch: entry } } } : {}) });
  const base = baseFromDoc(doc(day(meal("lunch", "Bowl")), T[0]), TODAY);
  const both = (a: SyncDoc, b: SyncDoc) => [mergeDocs(a, b, new Date(T[2]), base).doc, mergeDocs(b, a, new Date(T[2]), base).doc].map(lunch);

  it("a later re-size by the app doesn't undo a swap", () => {
    const swapped = doc(day(meal("lunch", "Salmon")), T[1]);
    const resized = doc(day({ ...meal("lunch", "Bowl"), scale: 1.2, portion: { protein: 1.3 } }), T[2]);
    expect(both(swapped, resized)).toEqual(["Salmon", "Salmon"]);
  });

  it("a logged meal keeps the food it was logged with, even if the other device swapped it later", () => {
    const logged = doc(day(meal("lunch", "Bowl"), log(T[1])), T[1]);
    const swapped = doc(day(meal("lunch", "Salmon")), T[2]);
    expect(both(logged, swapped)).toEqual(["Bowl", "Bowl"]);
  });
});

describe("item 73: the update itself", () => {
  /** Rewrite a device's saved notes the way the version before item 73 left them. */
  function asOldVersion(d: ReturnType<typeof device>) {
    const values = toUnits(d.store.getState());
    const meta = JSON.parse(d.storage.getItem(META_KEY)!);
    delete meta.fp;
    for (const k of Object.keys(values)) meta.units[k].h = orderedFingerprint(values[k]);
    d.storage.setItem(META_KEY, JSON.stringify(meta));
    const base = JSON.parse(d.storage.getItem(BASE_KEY)!);
    for (const k of Object.keys(values)) base.units[k].h = orderedFingerprint(jsonbOrder(values[k]));
    d.storage.setItem(BASE_KEY, JSON.stringify(base));
  }

  it("an out-of-date laptop that updates doesn't look freshly edited", async () => {
    const { remote, c, phone, laptop } = await pair();
    c.advance(1);
    phone.store.setState({ dailyPlans: { [TODAY]: [meal("lunch", "Salmon"), meal("dinner", "Stew")] } } as never);
    await phone.engine.syncNow();
    c.advance(60);
    asOldVersion(laptop);
    const saves = remote.calls.update;
    await laptop.engine.start(USER, "a@b.c");
    expect(names(laptop)).toEqual(["Salmon", "Stew"]);
    expect(remote.calls.update).toBe(saves);
    expect(JSON.parse(laptop.storage.getItem(META_KEY)!).fp).toBe(2);
  });

  it("keeps real changes and deletions as changes", () => {
    const old = { ...emptyMeta(), fp: 1, units: { a: { at: "1", h: orderedFingerprint({ b: 1, a: 1 }) }, b: { at: "1", h: "other" }, c: { at: "1", h: DELETED } } };
    const base = { units: { a: { h: orderedFingerprint({ b: 1, a: 1 }) }, b: { h: "other" }, c: { h: DELETED } } };
    const values = { a: { b: 1, a: 1 }, b: 2 };
    const next = upgradeFingerprints(values, old, base);
    expect(stampChanges(values, next.meta, "2").meta.units).toMatchObject({ a: { at: "1" }, b: { at: "2" }, c: { at: "1", h: DELETED } });
    expect(Object.keys(next.base!.units)).toEqual(["a", "c"]);
  });
});

describe("item 73: opening, coming back, and leaving", () => {
  it("coming back on screen picks up the phone's change", async () => {
    const { phone, laptop } = await pair();
    phone.store.setState({ dailyPlans: { [TODAY]: [meal("lunch", "Salmon"), meal("dinner", "Stew")] } } as never);
    await phone.engine.syncNow();
    laptop.engine.wake();
    await vi.waitFor(() => expect(names(laptop)).toEqual(["Salmon", "Stew"]));
  });

  it("leaving the app saves a change at once, and saves nothing when there's none", async () => {
    const { remote, phone } = await pair();
    const fetches = remote.calls.fetch;
    phone.engine.flush();
    expect(remote.calls.fetch).toBe(fetches);
    phone.store.setState({ favoriteIds: ["salmon"] } as never);
    phone.engine.flush();
    await vi.waitFor(() => expect(remote.rows.get(USER)!.doc.units["s|taste"]).toMatchObject({ value: { favoriteIds: ["salmon"] } }));
  });

  it("a request that never answers doesn't block the next sync", async () => {
    const remote = fakeRemote();
    const d = device({ onboardingComplete: true, userProfile: profile() }, remote, clock(), { requestTimeoutMs: 10 });
    const real = remote.remote.fetch;
    remote.remote.fetch = () => new Promise(() => {});
    await d.engine.start(USER, "a@b.c");
    expect(useSyncUi.getState().status).toBe("notSynced");
    remote.remote.fetch = real;
    await d.engine.syncNow();
    expect(useSyncUi.getState().status).toBe("synced");
  });

  it("Settings shows when this device last synced", () => {
    const now = new Date(2026, 11, 24, 18, 0);
    const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const today = new Date(2026, 11, 24, 15, 42);
    const before = new Date(2026, 11, 22, 9, 5);
    expect(lastSyncedText(today.toISOString(), now)).toBe(`Last synced: ${time(today)}`);
    expect(lastSyncedText(before.toISOString(), now)).toBe(`Last synced: ${before.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time(before)}`);
    expect(lastSyncedText(null, now)).toBe("Last synced: not yet");
    expect(syncStatusText("synced")).toBeNull();
    expect(syncStatusText("notSynced")).toBe("Not synced yet");
  });
});

describe("item 73: everything Today shows reaches the other device (real store)", () => {
  /** A second copy of the app: its own store module. */
  async function app() {
    vi.resetModules();
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { localStorage: storage });
    return (await import("@/store/useAppStore")).useAppStore;
  }
  const today = (store: Awaited<ReturnType<typeof app>>) => {
    const s = store.getState();
    const meals = mealsForDateKey(s.todayDateKey, s.dailyPlans, s.plannedMeals, s.todayDateKey);
    return asJsonb(JSON.parse(JSON.stringify({
      meals,
      tracking: s.mealTracking[s.todayDateKey],
      snacks: s.snackLogs[s.todayDateKey],
      totals: sumTrackedMacros(meals, s.mealTracking[s.todayDateKey], s.snackLogs[s.todayDateKey]),
      targets: s.targets,
      household: s.todayHouseholdOverride,
      disliked: s.dislikedIds,
      plans: s.dailyPlans,
    })));
  };

  it("swaps, described and scanned foods, added meals, snacks, dislikes and their replacements", async () => {
    const remote = fakeRemote();
    const phone = await app();
    const p = withPlanningDefaults({ ...baseProfile, snacksPerDay: 2 } as never);
    phone.setState({ userProfile: p, targets: computeDailyTargets(p), onboardingComplete: true });
    const key = phone.getState().todayDateKey;
    expect(phone.getState().planTodayIfEmpty()).toBe(true);
    phone.getState().generateDay("2026-12-15");
    const at = (slot: MealSlotId) => phone.getState().dailyPlans[key].find((m) => m.slot === slot)!;
    expect(at("lunch").selfPlanned).toBe(true);

    const engine = (store: typeof phone) => {
      const e = createSyncEngine({ store, remote: remote.remote, storage: memoryStorage(), debounceMs: 60_000 });
      engines.push(e);
      return e;
    };
    const phoneSync = engine(phone);
    await phoneSync.start(USER, "a@b.c");
    const laptop = await app();
    const laptopSync = engine(laptop as typeof phone);
    await laptopSync.start(USER, "a@b.c");
    expect(today(laptop)).toEqual(today(phone));

    const swap = recipeLibrary.find((r) => r.mealSlots.includes("lunch") && r.id !== at("lunch").recipe.id)!;
    phone.getState().replaceMealSlot(key, "lunch", swap.id);
    phone.getState().setMealTracking(key, "lunch", foodLogForServings(key, at("lunch"), 1));
    const eaten = (source: "manual" | "scan", note: string, calories: number, ms: number) => ({
      status: "custom" as const, source, note, calories, protein: 20, carbs: 30, fat: 10, fiber: 3, portionMultiplier: 1,
      loggedAt: new Date(Date.now() + ms).toISOString(),
    });
    phone.getState().ateSomethingElse(key, "breakfast", eaten("manual", "Kodiak waffles", 420, 1) as never);
    phone.getState().ateSomethingElse(key, "snack", eaten("scan", "Scanned bar", 210, 2) as never);
    phone.getState().addSnackLog(key, eaten("manual", "Added meal", 500, 3) as never);
    phone.getState().addSnackLog(key, eaten("scan", "Apple", 95, 4) as never);
    const dinner = at("dinner").recipe.id;
    phone.getState().toggleDislike(dinner);
    expect(at("dinner").recipe.id).not.toBe(dinner);

    await phoneSync.syncNow();
    await laptopSync.syncNow();
    expect(today(laptop)).toEqual(today(phone));
    const seen = today(laptop) as { meals: PlannedMeal[]; totals: { eaten: { calories: number } } };
    expect(seen.meals.map((m) => m.recipe.name)).toEqual(expect.arrayContaining([swap.name, "Kodiak waffles", "Scanned bar"]));
    expect(seen.totals.eaten.calories).toBeGreaterThan(420 + 210 + 500 + 95);
    // The laptop only looked: nothing goes back up.
    const revision = remote.rows.get(USER)!.revision;
    await laptopSync.syncNow();
    await phoneSync.syncNow();
    expect(remote.rows.get(USER)!.revision).toBe(revision);
  });
});
