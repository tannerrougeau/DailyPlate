import "@/test/pinnedClock";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { LEGACY_ACCOUNTS_KEY, stripLegacyPasswords, takeLegacyState } from "@/sync/legacyAccounts";
import { createSyncEngine, useSyncUi } from "@/sync/syncEngine";
import { buildExport } from "@/sync/exportData";
import { fakeRemote, memoryStorage, profile } from "./helpers";

const legacyRecord = {
  email: "old@example.com",
  passwordHash: "abc123",
  savedAt: "2026-11-01T00:00:00.000Z",
  state: {
    onboardingComplete: true,
    userProfile: profile("lose"),
    targets: { calories: 1900, protein: 150, carbs: 180, fat: 60, fiber: 30 },
    todayDateKey: "2026-11-01",
    plannedMeals: [],
    dailyPlans: {},
    lockedDays: [],
    lockedMeals: [],
    selectedPlanDateKey: null,
    grocerySelectedDateKeys: [],
    groceryCheckedKeys: [],
    dismissedUsageNotes: { today: false, plan: false, recipes: false, grocery: false, calorieFloor: false },
    favoriteIds: ["omelette"],
    dislikedIds: [],
    profileAnchoredAt: null,
    tdeeFeedbackHistory: [],
    lastFeedbackSubmittedAt: null,
    lastFeedbackPromptDismissedAt: null,
    adaptiveTdeeEstimate: null,
  },
};

describe("old on-device accounts", () => {
  it("password hashes are removed at startup; the data copy is kept", () => {
    const s = memoryStorage();
    s.setItem(LEGACY_ACCOUNTS_KEY, JSON.stringify({ "old@example.com": legacyRecord }));
    stripLegacyPasswords(s);
    const stored = JSON.parse(s.getItem(LEGACY_ACCOUNTS_KEY)!);
    expect(stored["old@example.com"].passwordHash).toBeUndefined();
    expect(stored["old@example.com"].state.favoriteIds).toEqual(["omelette"]);
  });

  it("the copy is read once, for the same email, then deleted", () => {
    const s = memoryStorage();
    s.setItem(LEGACY_ACCOUNTS_KEY, JSON.stringify({ "old@example.com": legacyRecord }));
    expect(takeLegacyState("other@example.com", s)).toBeNull();
    expect(takeLegacyState(" Old@Example.com ", s)).toMatchObject({ favoriteIds: ["omelette"] });
    expect(s.getItem(LEGACY_ACCOUNTS_KEY)).toBeNull();
    expect(takeLegacyState("old@example.com", s)).toBeNull();
  });
});

type Store = typeof import("@/store/useAppStore").useAppStore;
let useAppStore: Store;
const storage = memoryStorage();

describe("with the real store", () => {
  beforeAll(async () => {
    storage.setItem(
      "dailyplate-storage",
      JSON.stringify({
        state: { authSession: { email: "old@example.com" }, onboardingComplete: false },
        version: 0,
      }),
    );
    storage.setItem(LEGACY_ACCOUNTS_KEY, JSON.stringify({ "old@example.com": legacyRecord }));
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { localStorage: storage });
    ({ useAppStore } = await import("@/store/useAppStore"));
    await useAppStore.persist.rehydrate();
  });

  it("an old on-device sign-in isn't treated as signed in", () => {
    expect(useAppStore.getState().authSession).toBeNull();
  });

  it("first sign-in with an empty device uses the old copy for that email, then uploads it", async () => {
    const remote = fakeRemote();
    const engine = createSyncEngine({
      store: useAppStore,
      remote: remote.remote,
      storage,
      legacyStateFor: (email) => takeLegacyState(email, storage),
    });
    await engine.start("u1", "old@example.com");
    expect(useAppStore.getState().favoriteIds).toEqual(["omelette"]);
    expect(remote.rows.get("u1")!.doc.units["s|profile"]).toMatchObject({ value: { onboardingComplete: true } });
    expect(storage.getItem(LEGACY_ACCOUNTS_KEY)).toBeNull();
    expect(useSyncUi.getState().status).toBe("synced");

    // Signing out keeps everything on the device.
    engine.stop();
    useAppStore.getState().setAuthSession(null);
    expect(useAppStore.getState().favoriteIds).toEqual(["omelette"]);
    expect(useAppStore.getState().onboardingComplete).toBe(true);
    engine.dispose();
  });

  it("a second device downloads into the real store and round-trips without changes", async () => {
    const remote = fakeRemote();
    const engine = createSyncEngine({ store: useAppStore, remote: remote.remote, storage: memoryStorage() });
    await engine.start("u2", "x@example.com"); // uploads this device's data
    const revision = remote.rows.get("u2")!.revision;
    await engine.syncNow(); // nothing changed: no new save
    expect(remote.rows.get("u2")!.revision).toBe(revision);
    engine.dispose();
  });

  it("export holds account and device data, never scan photos", () => {
    const file = buildExport(useAppStore.getState(), "this-device", new Date("2026-12-14T00:00:00Z"));
    expect(file.account.favoriteIds).toEqual(["omelette"]);
    expect(file.device).toHaveProperty("scanCorrections");
    expect(JSON.stringify(file)).not.toMatch(/"photo"/);
  });
});
