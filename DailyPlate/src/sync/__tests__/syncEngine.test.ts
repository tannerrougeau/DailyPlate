import { afterEach, describe, expect, it, vi } from "vitest";
import { BASE_KEY, createSyncEngine, META_KEY, useSyncUi, type SyncEngine } from "@/sync/syncEngine";
import { decideFirstSignIn } from "@/sync/firstSignIn";
import { fromUnits, summarize, toUnits } from "@/sync/syncDoc";
import { localDoc, stampAll } from "@/sync/merge";
import { accountGate } from "@/sync/accountGate";
import { usdaRows } from "@/utils/__tests__/savedMealFixture";
import { savedMealFrom, savedMeals } from "@/utils/savedMeals";
import { fruit } from "@/utils/__tests__/snackFoodFixture";
import { pickedSnackMeal } from "@/utils/snackFoods";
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
  useSyncUi.setState({ status: "off", choice: null, lastSyncedAt: null, checkedAccount: false, recovering: false });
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

describe("S-009 (A1): account created from an empty PC browser, real data on the phone", () => {
  const profileGoal = (remote: ReturnType<typeof fakeRemote>) =>
    (remote.rows.get(USER)!.doc.units["s|profile"] as { value: { userProfile: { goal: string } | null } }).value.userProfile
      ?.goal;

  it("the empty PC signs in first: it doesn't link or upload, and says there's nothing to sync", async () => {
    const remote = fakeRemote();
    const pc = device({}, remote);
    await pc.engine.start(USER, "a@b.c");
    expect(remote.calls.insert + remote.calls.update).toBe(0);
    expect(remote.rows.has(USER)).toBe(false);
    expect(pc.meta()?.linkedUserId ?? null).toBeNull();
    expect(useSyncUi.getState()).toMatchObject({ status: "nothingToSync", checkedAccount: true });
  });

  it("the phone then uploads, and the PC downloads the phone's data", async () => {
    const remote = fakeRemote();
    const pc = device({}, remote);
    await pc.engine.start(USER, "a@b.c");
    const phone = device(onboarded("lose"), remote);
    await phone.engine.start(USER, "a@b.c");
    expect(phone.meta().linkedUserId).toBe(USER);
    expect(profileGoal(remote)).toBe("lose");

    pc.clock.advance(5);
    await pc.engine.syncNow();
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "lose" });
    expect(pc.store.getState().onboardingComplete).toBe(true);
    expect(pc.meta().linkedUserId).toBe(USER);
    expect(profileGoal(remote)).toBe("lose");
  });

  it("a blank account row left by an older version isn't touched by an empty device", async () => {
    const remote = fakeRemote();
    const blank = toUnits(defaults() as never);
    remote.rows.set(USER, { doc: localDoc(blank, stampAll(blank, "2026-12-14T07:00:00.000Z")), revision: 1 });
    await device({}, remote).engine.start(USER, "a@b.c");
    expect(remote.calls.update).toBe(0);
    await device(onboarded("lose"), remote).engine.start(USER, "a@b.c");
    expect(profileGoal(remote)).toBe("lose");
  });

  it("an empty device that gets data while the account is still empty uploads it", async () => {
    const remote = fakeRemote();
    const pc = device({}, remote);
    await pc.engine.start(USER, "a@b.c");
    pc.store.setState(onboarded("gain") as never);
    await vi.waitFor(() => expect(remote.rows.has(USER)).toBe(true));
    expect(profileGoal(remote)).toBe("gain");
    expect(pc.meta().linkedUserId).toBe(USER);
  });

  it("an empty device that finishes onboarding after the phone uploaded asks which to keep, and downloads the replaced copy first", async () => {
    const remote = fakeRemote();
    const pc = device({}, remote);
    await pc.engine.start(USER, "a@b.c");
    await device(onboarded("lose"), remote).engine.start(USER, "a@b.c");

    pc.store.setState(onboarded("gain") as never);
    await vi.waitFor(() => expect(useSyncUi.getState().choice).not.toBeNull());
    expect(remote.rows.get(USER)!.revision).toBe(1);
    expect(profileGoal(remote)).toBe("lose");

    expect(await pc.engine.resolveChoice("account")).toBe(true);
    expect((pc.downloads[0].data as { account: { userProfile: { goal: string } } }).account.userProfile.goal).toBe("gain");
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "lose" });
  });
});

describe("A1: a device that hasn't been set up checks the account before onboarding", () => {
  it("gate: waits for the account, then shows the app, onboarding, or onboarding with a note", () => {
    const ui = (status: string, checkedAccount: boolean) => ({ status, checkedAccount }) as never;
    expect(accountGate(false, false, ui("off", false), false)).toBe("onboarding");
    expect(accountGate(true, true, ui("pending", false), false)).toBe("app");
    expect(accountGate(true, false, ui("pending", false), false)).toBe("checking");
    expect(accountGate(true, false, ui("syncing", false), true)).toBe("onboardingOffline");
    expect(accountGate(true, false, ui("nothingToSync", true), false)).toBe("onboarding");
    expect(accountGate(true, false, ui("notSynced", true), false)).toBe("onboardingOffline");
  });

  it("the account has data: it comes down and the device skips onboarding", async () => {
    const remote = fakeRemote();
    await device(onboarded("lose"), remote).engine.start(USER, "a@b.c");
    const fresh = device({}, remote);
    const started = fresh.engine.start(USER, "a@b.c");
    expect(accountGate(true, fresh.store.getState().onboardingComplete, useSyncUi.getState(), false)).toBe("checking");
    await started;
    expect(fresh.store.getState().onboardingComplete).toBe(true);
    expect(accountGate(true, fresh.store.getState().onboardingComplete, useSyncUi.getState(), false)).toBe("app");
  });

  it("the account can't be reached: onboarding shows with the note, and the device stays unlinked", async () => {
    const remote = fakeRemote();
    remote.setOffline(true);
    const fresh = device({}, remote);
    await fresh.engine.start(USER, "a@b.c");
    expect(accountGate(true, false, useSyncUi.getState(), false)).toBe("onboardingOffline");
    expect(fresh.meta()?.linkedUserId ?? null).toBeNull();
  });
});

describe("S-010 (A1): PC tab left open and out of date while the phone saves changes", () => {
  /** Phone signs in with data; the PC (its clock 10 minutes ahead) downloads it. */
  async function phoneAndPc(phoneData: Record<string, unknown> = {}) {
    const remote = fakeRemote();
    const phone = device(onboarded("lose", phoneData), remote);
    await phone.engine.start(USER, "a@b.c");
    const pc = device({}, remote, clock("2026-12-14T08:10:00.000Z"));
    await pc.engine.start(USER, "a@b.c");
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "lose" });
    return { remote, phone, pc };
  }
  const account = (remote: ReturnType<typeof fakeRemote>) =>
    fromUnits(
      Object.fromEntries(
        Object.entries(remote.rows.get(USER)!.doc.units).flatMap(([k, e]) => ("deleted" in e ? [] : [[k, e.value]])),
      ),
      defaults() as never,
      TODAY,
    );

  it("the stale PC edits one setting: it catches up first and keeps both devices' changes", async () => {
    const { remote, phone, pc } = await phoneAndPc();
    phone.clock.advance(1);
    phone.store.setState({ userProfile: profile("gain"), favoriteIds: ["oats"], lastBeverageBySlot: { breakfast: "coffee" } } as never);
    await phone.engine.syncNow();
    expect(remote.rows.get(USER)!.revision).toBe(2);

    // The PC still has revision 1, and its clock says its edit is newest.
    pc.store.setState({ dislikedIds: ["liver"], dismissedUsageNotes: { ...defaults().dismissedUsageNotes, today: true } } as never);
    await pc.engine.syncNow();
    const result = account(remote);
    expect(result.userProfile).toMatchObject({ goal: "gain" }); // phone's profile, untouched by the PC
    expect(result.favoriteIds).toEqual(["oats"]); // phone's taste field
    expect(result.dislikedIds).toEqual(["liver"]); // PC's taste field, same section
    expect(result.lastBeverageBySlot).toEqual({ breakfast: "coffee" }); // phone's settings field
    expect(result.dismissedUsageNotes.today).toBe(true); // PC's settings field, same section
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "gain" });

    await phone.engine.syncNow();
    expect(phone.store.getState().dislikedIds).toEqual(["liver"]);
  });

  it("the stale PC changes nothing: it takes the phone's changes even with its clock ahead", async () => {
    const { remote, phone, pc } = await phoneAndPc();
    phone.clock.advance(1);
    phone.store.setState({ userProfile: profile("gain") } as never);
    await phone.engine.syncNow();
    await pc.engine.syncNow();
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "gain" });
    expect(account(remote).userProfile).toMatchObject({ goal: "gain" });
  });

  it("same day on both devices: breakfast changed and logged on the phone, dinner changed and a snack logged on the PC", async () => {
    const day = { dailyPlans: { [TODAY]: [meal("breakfast", "Oats"), meal("dinner", "Stew")] } };
    const { remote, phone, pc } = await phoneAndPc(day);
    phone.clock.advance(1);
    phone.store.setState({
      dailyPlans: { [TODAY]: [meal("breakfast", "Eggs"), meal("dinner", "Stew")] },
      mealTracking: { [TODAY]: { breakfast: log("2026-12-14T08:01:00.000Z", 400) } },
    } as never);
    await phone.engine.syncNow();

    pc.store.setState({
      dailyPlans: { [TODAY]: [meal("breakfast", "Oats"), meal("dinner", "Curry")] },
      snackLogs: { [TODAY]: [log("2026-12-14T08:11:00.000Z", 150)] },
    } as never);
    await pc.engine.syncNow();
    const result = account(remote);
    expect(result.dailyPlans[TODAY].map((m) => m.recipe.name)).toEqual(["Eggs", "Curry"]);
    expect(result.mealTracking[TODAY].breakfast?.calories).toBe(400);
    expect(result.snackLogs[TODAY].map((e) => e.calories)).toEqual([150]);
  });
});

describe("A1: the base copy never gets in the way of saving", () => {
  it("storage full: the sync still finishes without a base, and later merges use the later-edit rule", async () => {
    const remote = fakeRemote();
    const phone = device(onboarded("lose"), remote);
    await phone.engine.start(USER, "a@b.c");
    const pc = device({}, remote);
    const setItem = pc.storage.setItem.bind(pc.storage);
    pc.storage.setItem = (k: string, v: string) => {
      if (k === BASE_KEY) throw new DOMException("full", "QuotaExceededError");
      setItem(k, v);
    };
    await pc.engine.start(USER, "a@b.c");
    expect(useSyncUi.getState().status).toBe("synced");
    expect(pc.storage.getItem(BASE_KEY)).toBeNull();
    expect(pc.meta()).toMatchObject({ linkedUserId: USER, revision: 1 });

    phone.clock.advance(1);
    phone.store.setState({ userProfile: profile("gain") } as never);
    await phone.engine.syncNow();
    pc.clock.advance(2);
    await pc.engine.syncNow();
    expect(pc.store.getState().userProfile).toMatchObject({ goal: "gain" });
    expect(useSyncUi.getState().status).toBe("synced");
  });
});

describe("Item 77: a tracking-only meal syncs (L9)", () => {
  const bagel = savedMealFrom({ name: "Smoked salmon bagel", slot: "breakfast", lines: usdaRows }, "m1", "2026-12-14T08:00:00.000Z");
  const bar = { id: "s1", name: "My bar", calories: 210, protein: 20 };

  it("reaches the other device with its foods, amounts and nutrients; an edit and a delete do too", async () => {
    const remote = fakeRemote();
    const c = clock();
    const a = device(onboarded("maintain", { savedSnacks: [bar, bagel] }), remote, c);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote, c);
    await b.engine.start(USER, "a@b.c");
    const onB = () => b.store.getState().savedSnacks;
    expect(onB().find((s) => s.id === "m1")).toEqual(JSON.parse(JSON.stringify(bagel)));
    expect(savedMeals(onB()).map((m) => m.name)).toEqual(["Smoked salmon bagel"]);

    c.advance(1);
    b.store.setState({ savedSnacks: onB().map((s) => (s.id === "m1" ? { ...s, name: "Deli bagel" } : s)) });
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect(a.store.getState().savedSnacks.map((s) => s.name).sort()).toEqual(["Deli bagel", "My bar"]);

    c.advance(1);
    a.store.setState({ savedSnacks: [bar] });
    await a.engine.syncNow();
    await b.engine.syncNow();
    expect(onB()).toEqual([bar]);
  });

  it("is kept under the saved snacks' key, which devices on an older version pass on unchanged", () => {
    const units = toUnits({ ...defaults(), savedSnacks: [bagel] } as never);
    expect(units["savedSnack|m1"]).toEqual(bagel);
    const back = fromUnits(units, defaults() as never, TODAY);
    expect(toUnits({ ...defaults(), ...back } as never)["savedSnack|m1"]).toEqual(bagel);
  });
});

describe("Item 78: a meal described in Swap syncs with its original plan", () => {
  it("reaches the other device whole, inside the day's plan, which older versions pass on unchanged", async () => {
    const remote = fakeRemote();
    const c = clock();
    const sushi = { ...meal("lunch", "Sushi"), original: meal("lunch", "Bowl") };
    const a = device(onboarded("maintain", { dailyPlans: { [TODAY]: [sushi] } }), remote, c);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote, c);
    await b.engine.start(USER, "a@b.c");
    expect(b.store.getState().dailyPlans[TODAY]).toEqual([JSON.parse(JSON.stringify(sushi))]);

    // The other device changes something else: the original comes back untouched.
    c.advance(1);
    b.store.setState({ dailyPlans: { [TODAY]: [...b.store.getState().dailyPlans[TODAY]!, meal("dinner", "Soup")] } } as never);
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect(a.store.getState().dailyPlans[TODAY]!.find((m) => m.slot === "lunch")).toEqual(JSON.parse(JSON.stringify(sushi)));
  });
});

describe("Item 91: the foods snacks are planned from sync (F7)", () => {
  it("reach the other device with the planned snack, and a device without the setting passes both on unchanged", async () => {
    const remote = fakeRemote();
    const c = clock();
    const snack = pickedSnackMeal("snack", fruit, 0, 220);
    const userProfile = { ...profile("maintain"), snackFrom: "picked", snackFoods: fruit };
    const a = device(onboarded("maintain", { userProfile, dailyPlans: { [TODAY]: [snack] } }), remote, c);
    await a.engine.start(USER, "a@b.c");
    const b = device({}, remote, c);
    await b.engine.start(USER, "a@b.c");
    expect(b.store.getState().userProfile).toMatchObject(JSON.parse(JSON.stringify({ snackFrom: "picked", snackFoods: fruit })));
    expect(b.store.getState().dailyPlans[TODAY]).toEqual([JSON.parse(JSON.stringify(snack))]);

    c.advance(1);
    b.store.setState({ userProfile: { ...b.store.getState().userProfile!, goal: "lose" } } as never);
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect(a.store.getState().userProfile).toMatchObject(JSON.parse(JSON.stringify({ goal: "lose", snackFrom: "picked", snackFoods: fruit })));
  });
});
