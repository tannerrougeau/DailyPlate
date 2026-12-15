import { afterEach, describe, expect, it, vi } from "vitest";
import { createSyncEngine, META_KEY, useSyncUi, type SyncEngine } from "@/sync/syncEngine";
import { decideFirstSignIn } from "@/sync/firstSignIn";
import { summarize, toUnits } from "@/sync/syncDoc";
import { clock, defaults, fakeRemote, log, makeStore, meal, memoryStorage, profile, TODAY } from "./helpers";

const USER = "user-1";
const engines: SyncEngine[] = [];

function device(over: Record<string, unknown> = {}, remote = fakeRemote(), c = clock()) {
  const store = makeStore(over);
  const storage = memoryStorage();
  const downloads: { name: string; data: unknown }[] = [];
  const engine = createSyncEngine({
    store,
    remote: remote.remote,
    storage,
    now: c.now,
    debounceMs: 10,
    download: (name, data) => downloads.push({ name, data }),
  });
  engines.push(engine);
  const meta = () => JSON.parse(storage.getItem(META_KEY) ?? "null");
  return { store, storage, engine, downloads, remote, clock: c, meta };
}

const onboarded = (goal = "maintain", extra: Record<string, unknown> = {}) => ({
  onboardingComplete: true,
  userProfile: profile(goal),
  dailyPlans: { [TODAY]: [meal("lunch", "Bowl")] },
  ...extra,
});

afterEach(() => {
  while (engines.length) engines.pop()!.dispose();
  useSyncUi.setState({ status: "off", choice: null, lastSyncedAt: null, recovering: false });
});

describe("first sign-in on a device", () => {
  it("decision table", () => {
    const empty = toUnits(defaults() as never);
    const a = toUnits({ ...defaults(), ...onboarded("lose") } as never);
    const b = toUnits({ ...defaults(), ...onboarded("gain") } as never);
    expect(decideFirstSignIn(empty, null)).toBe("merge");
    expect(decideFirstSignIn(empty, empty)).toBe("merge");
    expect(decideFirstSignIn(a, null)).toBe("upload");
    expect(decideFirstSignIn(a, empty)).toBe("upload");
    expect(decideFirstSignIn(empty, b)).toBe("download");
    expect(decideFirstSignIn(a, a)).toBe("merge");
    expect(decideFirstSignIn(a, b)).toBe("ask");
  });

  it("account empty: this device's data is uploaded", async () => {
    const d = device(onboarded());
    await d.engine.start(USER, "a@b.c");
    const row = d.remote.rows.get(USER)!;
    expect(row.doc.units["s|profile"]).toBeDefined();
    expect(d.meta().linkedUserId).toBe(USER);
    expect(useSyncUi.getState().status).toBe("synced");
  });

  it("device empty: the account's data comes down", async () => {
    const remote = fakeRemote();
    const a = device(onboarded("lose"), remote);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote);
    await b.engine.start(USER, "a@b.c");
    expect(b.store.getState().userProfile).toMatchObject({ goal: "lose" });
    expect(b.store.getState().dailyPlans[TODAY]).toHaveLength(1);
    expect(b.downloads).toHaveLength(0);
  });

  it("both have different data: asks, showing what each holds, and changes nothing yet", async () => {
    const remote = fakeRemote();
    const a = device(onboarded("lose", { userRecipes: [{ id: "r1", name: "R" }] }), remote);
    await a.engine.start(USER, "a@b.c");
    const b = device(onboarded("gain", { myFoods: [{ id: "usda:1", name: "Oats" }] }), remote);
    await b.engine.start(USER, "a@b.c");
    const choice = useSyncUi.getState().choice!;
    expect(choice.local).toMatchObject({ goal: "gain", savedFoods: 1, customRecipes: 0, daysPlanned: 1 });
    expect(choice.remote).toMatchObject({ goal: "lose", savedFoods: 0, customRecipes: 1, daysPlanned: 1 });
    expect(b.store.getState().userProfile).toMatchObject({ goal: "gain" });
    expect(remote.rows.get(USER)!.revision).toBe(1);
    expect(b.meta()?.linkedUserId ?? null).toBeNull();
  });

  it("'Keep the account's' replaces this device, after downloading this device's copy", async () => {
    const remote = fakeRemote();
    await device(onboarded("lose"), remote).engine.start(USER, "a@b.c");
    const b = device(onboarded("gain"), remote);
    await b.engine.start(USER, "a@b.c");
    expect(await b.engine.resolveChoice("account")).toBe(true);
    expect(b.downloads[0].name).toMatch(/^dailyplate-export-/);
    expect((b.downloads[0].data as { account: { userProfile: { goal: string } } }).account.userProfile.goal).toBe("gain");
    expect(b.store.getState().userProfile).toMatchObject({ goal: "lose" });
    expect(useSyncUi.getState().choice).toBeNull();
  });

  it("'Keep this device's' replaces the account, after downloading the account's copy", async () => {
    const remote = fakeRemote();
    const a = device(onboarded("lose", { userRecipes: [{ id: "r1", name: "R" }] }), remote);
    await a.engine.start(USER, "a@b.c");
    const b = device(onboarded("gain"), remote);
    await b.engine.start(USER, "a@b.c");
    expect(await b.engine.resolveChoice("device")).toBe(true);
    expect(b.downloads[0].name).toMatch(/^dailyplate-account-export-/);
    expect(summarize(Object.fromEntries(
      Object.entries(remote.rows.get(USER)!.doc.units).flatMap(([k, e]) => ("deleted" in e ? [] : [[k, e.value]])),
    ), null)).toMatchObject({ goal: "gain", customRecipes: 0 });
    // Device A picks up the replacement, including the deleted recipe.
    a.clock.advance(5);
    await a.engine.syncNow();
    expect(a.store.getState().userProfile).toMatchObject({ goal: "gain" });
    expect(a.store.getState().userRecipes).toEqual([]);
  });
});

describe("syncing", () => {
  it("two devices editing the same day keep both meals", async () => {
    const remote = fakeRemote();
    const c = clock();
    const a = device(onboarded(), remote, c);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote, c);
    await b.engine.start(USER, "a@b.c");

    c.advance(1);
    a.store.setState({ mealTracking: { [TODAY]: { breakfast: log(c.now().toISOString(), 400) } } });
    c.advance(1);
    b.store.setState({ mealTracking: { [TODAY]: { dinner: log(c.now().toISOString(), 700) } } });
    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();
    for (const d of [a, b]) {
      expect(Object.keys(d.store.getState().mealTracking[TODAY]).sort()).toEqual(["breakfast", "dinner"]);
    }
  });

  it("a save that loses the race pulls, merges and tries again", async () => {
    const remote = fakeRemote();
    const c = clock();
    const a = device(onboarded(), remote, c);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote, c);
    await b.engine.start(USER, "a@b.c");
    c.advance(1);
    b.store.setState({ favoriteIds: ["b"] });
    await b.engine.syncNow(); // the account moves on; A still has the old revision
    c.advance(1);
    a.store.setState({ groceryOwnedKeys: ["rice"] });
    const realFetch = remote.remote.fetch;
    let first = true;
    // A reads the account just before B's save, so its own save hits a conflict.
    remote.remote.fetch = async (id) => {
      if (first) {
        first = false;
        const row = await realFetch(id);
        return { ...row!, revision: row!.revision - 1 };
      }
      return realFetch(id);
    };
    await a.engine.syncNow();
    expect(remote.calls.conflicts).toBeGreaterThan(0);
    expect(a.store.getState().favoriteIds).toEqual(["b"]);
    expect(a.store.getState().groceryOwnedKeys).toEqual(["rice"]);
    expect(useSyncUi.getState().status).toBe("synced");
  });

  it("offline or paused server: shows 'Not synced yet' and keeps local data", async () => {
    const remote = fakeRemote();
    const a = device(onboarded(), remote);
    await a.engine.start(USER, "a@b.c");
    remote.setOffline(true);
    a.store.setState({ favoriteIds: ["x"] });
    await a.engine.syncNow();
    expect(useSyncUi.getState().status).toBe("notSynced");
    expect(a.store.getState().favoriteIds).toEqual(["x"]);
    remote.setOffline(false);
    a.engine.wake();
    await a.engine.syncNow();
    expect(useSyncUi.getState().status).toBe("synced");
    expect(remote.rows.get(USER)!.doc.units["s|taste"]).toMatchObject({ value: { favoriteIds: ["x"] } });
  });

  it("a change is saved by itself after a short pause", async () => {
    vi.useFakeTimers();
    try {
      const remote = fakeRemote();
      const a = device(onboarded(), remote);
      await a.engine.start(USER, "a@b.c");
      a.store.setState({ favoriteIds: ["later"] });
      expect(useSyncUi.getState().status).toBe("pending");
      await vi.advanceTimersByTimeAsync(50);
      expect(remote.rows.get(USER)!.doc.units["s|taste"]).toMatchObject({ value: { favoriteIds: ["later"] } });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("signing out", () => {
  it("keeps this device's data and unlinks it from the account", async () => {
    const a = device(onboarded("lose"));
    await a.engine.start(USER, "a@b.c");
    expect(await a.engine.flushBeforeSignOut()).toBe(true);
    a.engine.stop();
    expect(a.store.getState().userProfile).toMatchObject({ goal: "lose" });
    expect(a.store.getState().dailyPlans[TODAY]).toHaveLength(1);
    expect(a.meta().linkedUserId).toBeNull();
    expect(useSyncUi.getState().status).toBe("off");
  });

  it("signing back in to the same account with unchanged data doesn't ask", async () => {
    const a = device(onboarded("lose"));
    await a.engine.start(USER, "a@b.c");
    a.engine.stop();
    await a.engine.start(USER, "a@b.c");
    expect(useSyncUi.getState().choice).toBeNull();
    expect(a.meta().linkedUserId).toBe(USER);
  });

  it("reports when changes could not be saved before signing out", async () => {
    const remote = fakeRemote();
    const a = device(onboarded(), remote);
    await a.engine.start(USER, "a@b.c");
    remote.setOffline(true);
    a.store.setState({ favoriteIds: ["x"] });
    expect(await a.engine.flushBeforeSignOut(200)).toBe(false);
    a.engine.stop();
    expect(a.store.getState().favoriteIds).toEqual(["x"]);
  });
});
