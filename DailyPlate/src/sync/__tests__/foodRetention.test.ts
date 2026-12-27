/** Item 75: each food's detail is kept for 90 days; older logs keep every total. */
import { afterEach, describe, expect, it } from "vitest";
import { loadStore } from "@/store/__tests__/storeHelpers";
import { createSyncEngine, useSyncUi, type SyncEngine } from "@/sync/syncEngine";
import type { LoggedFood, MealTrackingEntry } from "@/types";
import { addDays, appTodayKey, fromDateKey, toDateKey } from "@/utils/date";
import { foodDetailCutoff, trimOldFoods, trimUnitFoods } from "@/utils/foodRetention";
import { recipeFromEaten } from "@/utils/mealActions";
import { clock, fakeRemote, makeStore, memoryStorage, profile, TODAY } from "./helpers";

const back = (days: number, today = TODAY) => toDateKey(addDays(fromDateKey(today), -days));
const rice: LoggedFood = { name: "Rice", amount: 1, unit: "cup", grams: 158, source: "usda", sourceId: "168878", calories: 205, fiber: 0.6, micros: { sodium: 1.58 } };
const entry = (date: string, over: Partial<MealTrackingEntry> = {}): MealTrackingEntry => ({
  status: "custom",
  note: "Rice bowl",
  loggedAt: `${date}T12:00:00.000Z`,
  date,
  slot: "lunch",
  source: "manual",
  portionMultiplier: 1,
  calories: 205,
  protein: 4,
  carbs: 45,
  fat: 1,
  fiber: 1,
  micros: { sodium: 1.58, iron: 1.9, folate: 153 },
  microGaps: { iron: 10 },
  foods: [rice],
  ...over,
});
const totals = ({ foods: _f, ...rest }: MealTrackingEntry) => rest;
const eaten = (date: string) => ({ slot: "lunch" as const, recipe: recipeFromEaten(entry(date), "lunch"), scale: 1 });
const own = (date: string) => ({ slot: "dinner" as const, recipe: { ...recipeFromEaten(entry(date), "dinner"), id: "user-1", tags: ["personal"] }, scale: 1 });
const state = (dates: string[]) => ({
  mealTracking: Object.fromEntries(dates.map((d) => [d, { lunch: entry(d) }])),
  snackLogs: Object.fromEntries(dates.map((d) => [d, [entry(d, { slot: "snack" })]])),
  dailyPlans: Object.fromEntries(dates.map((d) => [d, [eaten(d), own(d)]])),
});

describe("trimming", () => {
  it("day 90 keeps its foods, day 91 keeps only the totals", () => {
    const [kept, old] = [back(89), back(90)];
    expect(foodDetailCutoff(TODAY)).toBe(kept);
    const s = state([TODAY, kept, old]);
    const out = trimOldFoods(s, TODAY)!;
    for (const d of [TODAY, kept]) {
      expect(out.mealTracking[d]).toBe(s.mealTracking[d]);
      expect(out.snackLogs[d]).toBe(s.snackLogs[d]);
      expect(out.dailyPlans[d]).toBe(s.dailyPlans[d]);
    }
    expect(out.mealTracking[old]!.lunch).toEqual(totals(entry(old)));
    expect(out.snackLogs[old]).toEqual([totals(entry(old, { slot: "snack" }))]);
    const [instead, mine] = out.dailyPlans[old]!;
    expect(instead!.recipe).not.toHaveProperty("foods");
    expect(instead!.recipe).toMatchObject({ calories: 205, micros: { sodium: 1.58, iron: 1.9, folate: 153 } });
    expect(mine!.recipe.foods).toEqual([rice]);
    expect(trimOldFoods(out, TODAY)).toBeNull();
    // The sync's version gives the same result.
    expect(trimUnitFoods(`log|${old}|lunch`, entry(old), TODAY)).toEqual(out.mealTracking[old]!.lunch);
    expect(trimUnitFoods(`plan|${old}`, { meals: s.dailyPlans[old] }, TODAY)).toEqual({ meals: out.dailyPlans[old] });
  });

  it("a year of logs stays well under the browser's 5 MB and the account's 5,000,000 bytes", () => {
    const foods = Array.from({ length: 10 }, () => ({ ...rice, micros: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`nutrient${i}`, 123.4])) }));
    const all = Object.fromEntries(Array.from({ length: 365 }, (_, i) => back(i)).map((d) => [d, Object.fromEntries(["breakfast", "lunch", "dinner", "snack"].map((slot) => [slot, entry(d, { foods })]))]));
    const s = { mealTracking: all, snackLogs: {}, dailyPlans: {} };
    expect(JSON.stringify(s).length).toBeGreaterThan(5_000_000);
    expect(JSON.stringify(trimOldFoods(s, TODAY)).length).toBeLessThan(2_500_000);
  });
});

describe("on a device without an account", () => {
  it("opening the app trims old foods", async () => {
    const { useAppStore } = await loadStore();
    const today = appTodayKey();
    const old = back(90, today);
    useAppStore.setState({ ...state([today, old]), authSession: null });
    useAppStore.getState().ensureTodaySynced();
    const s = useAppStore.getState();
    expect(s.mealTracking[today]!.lunch!.foods).toEqual([rice]);
    expect(s.mealTracking[old]!.lunch).toEqual(totals(entry(old)));
    // Signed in, it waits for the sync.
    useAppStore.setState({ ...state([old]), authSession: { userId: "u", email: "" } });
    useAppStore.getState().ensureTodaySynced();
    expect(useAppStore.getState().mealTracking[old]!.lunch!.foods).toEqual([rice]);
    useAppStore.setState({ authSession: null });
  });
});

describe("syncing", () => {
  const engines: SyncEngine[] = [];
  afterEach(() => {
    while (engines.length) engines.pop()!.dispose();
    useSyncUi.setState({ status: "off", choice: null, lastSyncedAt: null, checkedAccount: false, recovering: false });
  });
  const device = (remote: ReturnType<typeof fakeRemote>, c: ReturnType<typeof clock>, over: Record<string, unknown> = {}) => {
    const store = makeStore(over);
    const engine = createSyncEngine({ store, remote: remote.remote, storage: memoryStorage(), now: c.now, debounceMs: 60_000 });
    engines.push(engine);
    return { store, engine, lunch: () => store.getState().mealTracking[TODAY]!.lunch! };
  };
  const LATER = back(-90);
  const data = { onboardingComplete: true, userProfile: profile(), mealTracking: { [TODAY]: { lunch: entry(TODAY) } } };

  it("both devices and the account end up with the totals only, and nothing keeps changing", async () => {
    const [remote, c] = [fakeRemote(), clock()];
    const a = device(remote, c, data);
    await a.engine.start("u", "a@b.c");
    const b = device(remote, c);
    await b.engine.start("u", "a@b.c");
    expect(b.lunch().foods).toEqual([rice]);
    c.advance(90 * 24 * 60);
    for (const d of [a, b]) d.store.setState({ todayDateKey: LATER });
    await a.engine.syncNow();
    await b.engine.syncNow();
    for (const d of [a, b]) expect(d.lunch()).toEqual(totals(entry(TODAY)));
    expect(remote.rows.get("u")!.doc.units[`log|${TODAY}|lunch`]).toMatchObject({ value: totals(entry(TODAY)) });
    const revision = remote.rows.get("u")!.revision;
    await a.engine.syncNow();
    await b.engine.syncNow();
    expect(remote.rows.get("u")!.revision).toBe(revision);
  });

  it("a device away for months doesn't bring its old copy back over a newer edit", async () => {
    const [remote, c] = [fakeRemote(), clock()];
    const a = device(remote, c, data);
    await a.engine.start("u", "a@b.c");
    const b = device(remote, c);
    await b.engine.start("u", "a@b.c");
    c.advance(60);
    b.store.setState({ mealTracking: { [TODAY]: { lunch: entry(TODAY, { calories: 400 }) } } });
    await b.engine.syncNow();
    c.advance(90 * 24 * 60);
    a.store.setState({ todayDateKey: LATER });
    await a.engine.syncNow();
    expect(a.lunch()).toEqual(totals(entry(TODAY, { calories: 400 })));
    expect(remote.rows.get("u")!.doc.units[`log|${TODAY}|lunch`]).toMatchObject({ value: { calories: 400 } });
  });

  it("signing in doesn't ask which data to keep when only old foods differ", async () => {
    const [remote, c] = [fakeRemote(), clock()];
    const a = device(remote, c, data);
    await a.engine.start("u", "a@b.c");
    const b = device(remote, c, { ...data, mealTracking: { [TODAY]: { lunch: totals(entry(TODAY)) } }, todayDateKey: LATER });
    await b.engine.start("u", "a@b.c");
    expect(useSyncUi.getState().choice).toBeNull();
    expect(b.lunch()).not.toHaveProperty("foods");
  });
});
