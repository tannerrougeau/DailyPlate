/**
 * Upgrading from the live app (main) to this branch.
 *
 * `__fixtures__/mainSavedState.json` is exactly what main (commit 263177c) writes to localStorage,
 * made by running main's own store code (`__fixtures__/mainSavedState.generator.ts.txt`, run in a
 * checkout of main): an onboarded profile with a household, a generated week, a meal marked eaten
 * the way Today logs it, a snack, a saved recipe, a favorite, My foods, a saved snack, a locked
 * meal, grocery and pantry checks and a display setting.
 *
 *   (a) It loads with nothing lost. Only computed meal sizes (`portion`) may change, since the new
 *       rules re-size today's and future meals, and library recipes, which are refreshed from the library.
 *   (b) First sign-in on that phone, into a new empty account, keeps the data and uploads it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import type { Recipe } from "@/types";
import fixture from "./__fixtures__/mainSavedState.json";
import { fakeRemote, memoryStorage } from "@/sync/__tests__/helpers";

type Store = typeof import("@/store/useAppStore").useAppStore;
let useAppStore: Store;
const storage = memoryStorage();
const saved = fixture.state as unknown as Record<string, unknown>;

/** A planned meal without its computed size. */
const withoutPortion = (plans: Record<string, unknown[]>) =>
  Object.fromEntries(
    Object.entries(plans).map(([d, meals]) => [
      d,
      (meals as Record<string, unknown>[]).map(({ portion: _p, ...m }) => m),
    ]),
  );

/** The saved plans with each library recipe as the library has it now: a fixed recipe reaches saved plans too. */
const withCurrentRecipes = (plans: Record<string, unknown[]>) =>
  Object.fromEntries(
    Object.entries(plans).map(([d, meals]) => [
      d,
      (meals as { recipe: Recipe }[]).map((m) => ({ ...m, recipe: recipeLibrary.find((r) => r.id === m.recipe.id) ?? m.recipe })),
    ]),
  );

beforeAll(async () => {
  // The fixture was saved on its todayDateKey; load it on that day so the test passes on any date.
  // Only Date is faked, so promises and timers still run normally.
  const [y, m, d] = String(saved.todayDateKey).split("-").map(Number);
  vi.useFakeTimers({ now: new Date(y, m - 1, d, 12), toFake: ["Date"] });
  storage.setItem("dailyplate-storage", JSON.stringify(fixture));
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
  ({ useAppStore } = await import("@/store/useAppStore"));
  await useAppStore.persist.rehydrate();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("(a) data saved by the live app (main) loads with nothing lost", () => {
  it("the fixture really holds the data this test is about", () => {
    expect(Object.keys(saved.dailyPlans as object).length).toBe(7);
    expect(saved.userRecipes).toHaveLength(1);
    expect(saved.favoriteIds).toHaveLength(1);
    expect(Object.keys(saved.mealTracking as object)).toHaveLength(1);
    expect(saved.lockedMeals).toHaveLength(1);
  });

  it("every saved field comes back the same; plans keep every meal and only re-size", () => {
    const state = useAppStore.getState() as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(saved)) {
      if (key === "dailyPlans") {
        expect(withoutPortion(state.dailyPlans as never), key).toEqual(withCurrentRecipes(withoutPortion(value as never)));
      } else if (key === "plannedMeals") {
        expect(withoutPortion({ t: state.plannedMeals as never }), key).toEqual(withCurrentRecipes(withoutPortion({ t: value as never })));
      } else {
        expect(state[key], key).toEqual(value);
      }
    }
  });

  it("and every saved field is written back", () => {
    useAppStore.setState({});
    const rewritten = JSON.parse(storage.getItem("dailyplate-storage")!).state as Record<string, unknown>;
    for (const key of Object.keys(saved)) expect(rewritten, key).toHaveProperty(key);
  });
});

describe("(b) first sign-in on a phone with local data, into a new empty account", () => {
  it("keeps this phone's data and uploads it; the empty account never replaces it", async () => {
    const { createSyncEngine, META_KEY, useSyncUi } = await import("@/sync/syncEngine");
    const before = JSON.stringify({
      favoriteIds: useAppStore.getState().favoriteIds,
      userRecipes: useAppStore.getState().userRecipes,
      mealTracking: useAppStore.getState().mealTracking,
      snackLogs: useAppStore.getState().snackLogs,
      myFoods: useAppStore.getState().myFoods,
      savedSnacks: useAppStore.getState().savedSnacks,
      plans: withoutPortion(useAppStore.getState().dailyPlans as never),
    });
    const remote = fakeRemote();
    const meta = memoryStorage();
    const engine = createSyncEngine({ store: useAppStore, remote: remote.remote, storage: meta });
    await engine.start("new-user", "new@example.com");

    // Nothing asked, nothing replaced.
    expect(useSyncUi.getState().choice).toBeNull();
    expect(useSyncUi.getState().status).toBe("synced");
    const s = useAppStore.getState();
    expect(s.onboardingComplete).toBe(true);
    expect(JSON.stringify({
      favoriteIds: s.favoriteIds,
      userRecipes: s.userRecipes,
      mealTracking: s.mealTracking,
      snackLogs: s.snackLogs,
      myFoods: s.myFoods,
      savedSnacks: s.savedSnacks,
      plans: withoutPortion(s.dailyPlans as never),
    })).toBe(before);

    // Uploaded to the new account.
    const row = remote.rows.get("new-user")!;
    expect(row).toBeDefined();
    const doc = JSON.stringify(row.doc);
    expect(row.doc.units["s|profile"]).toBeDefined();
    expect(doc).toContain("Grandma's chili");
    expect(doc).toContain((saved.favoriteIds as string[])[0]);
    expect(doc).toContain(Object.values((saved.mealTracking as Record<string, Record<string, { loggedAt: string }>>)[Object.keys(saved.mealTracking as object)[0]!]!)[0]!.loggedAt);
    expect(doc).toContain("Greek yogurt");
    expect(JSON.parse(meta.getItem(META_KEY)!).linkedUserId).toBe("new-user");
    engine.dispose();
  });
});
