import { describe, expect, it } from "vitest";
import { localDoc, mergeDocs, stampChanges, emptyMeta, metaFromDoc } from "@/sync/merge";
import { fromUnits, liveValues, toUnits, SYNCED_FIELDS, type SyncDoc } from "@/sync/syncDoc";
import { defaults, log, meal, profile, TODAY } from "./helpers";

const T1 = "2026-12-14T08:00:00.000Z";
const T2 = "2026-12-14T09:00:00.000Z";
const T3 = "2026-12-14T10:00:00.000Z";

const state = (over: Record<string, unknown> = {}) => ({ ...defaults(), ...over }) as never;

/** A device's doc: its state, with every unit stamped at `at`. */
function deviceDoc(over: Record<string, unknown>, at: string): SyncDoc {
  const values = toUnits(state(over));
  return localDoc(values, stampChanges(values, emptyMeta(), at).meta.units);
}

const merged = (doc: SyncDoc) => fromUnits(liveValues(doc), defaults() as never, TODAY);

describe("store ↔ units", () => {
  it("round-trips every synced field", () => {
    const s = state({
      onboardingComplete: true,
      userProfile: profile(),
      dailyPlans: { [TODAY]: [meal("breakfast", "Omelette")], "2026-12-15": [meal("lunch", "Bowl")] },
      plannedMeals: [meal("breakfast", "Omelette")],
      lockedDays: ["2026-12-15"],
      lockedMeals: [`${TODAY}:breakfast`],
      slotSourceOverrides: { [TODAY]: { lunch: "buy" } },
      mealTracking: { [TODAY]: { breakfast: log(T1) } },
      snackLogs: { [TODAY]: [log(T1, 150), log(T2, 200)] },
      userRecipes: [{ id: "user-b", name: "B" }, { id: "user-a", name: "A" }],
      myFoods: [{ id: "usda:1", name: "Oats" }],
      savedSnacks: [{ id: "s1", name: "Bar", calories: 200, protein: 20 }],
      favoriteIds: ["omelette"],
      groceryOwnedKeys: ["rice"],
      // Item 50: D11 unmarked meals, S10 declined offers, G7 pantry amounts.
      unassumedMeals: { [TODAY]: ["lunch"] },
      leftoverOfferDeclined: [`${TODAY}:dinner`],
      pantryAmounts: { "cooked rice": { quantity: 500, unit: "g" } },
    });
    const back = fromUnits(toUnits(s), defaults() as never, TODAY, s);
    for (const f of SYNCED_FIELDS) expect(back[f], f).toEqual((s as Record<string, unknown>)[f]);
  });

  it("leaves device-only data out of the doc", () => {
    const text = JSON.stringify(toUnits(state({ scanCorrections: true, scanNoticeSeen: true, pendingBarcodes: ["123"] })));
    expect(text).not.toMatch(/scanCorrections|scanNoticeSeen|pendingBarcodes|123/);
  });
});

describe("merge rules", () => {
  it("newer change wins per section", () => {
    const a = deviceDoc({ userProfile: profile("lose") }, T1);
    const b = deviceDoc({ userProfile: profile("gain") }, T2);
    expect(merged(mergeDocs(a, b).doc).userProfile).toMatchObject({ goal: "gain" });
    expect(merged(mergeDocs(b, a).doc).userProfile).toMatchObject({ goal: "gain" });
  });

  it("same day, different meals logged on two devices: both are kept", () => {
    const a = deviceDoc({ mealTracking: { [TODAY]: { breakfast: log(T1, 400) } } }, T1);
    const b = deviceDoc({ mealTracking: { [TODAY]: { dinner: log(T2, 700) } } }, T2);
    const result = merged(mergeDocs(a, b).doc).mealTracking[TODAY];
    expect(result.breakfast?.calories).toBe(400);
    expect(result.dinner?.calories).toBe(700);
  });

  it("same day plan changed on both devices: the later edit wins for that day", () => {
    const a = deviceDoc({ dailyPlans: { [TODAY]: [meal("lunch", "Soup")] } }, T2);
    const b = deviceDoc({ dailyPlans: { [TODAY]: [meal("lunch", "Bowl")] } }, T1);
    expect(merged(mergeDocs(a, b).doc).dailyPlans[TODAY][0].recipe.name).toBe("Soup");
  });

  it("snacks logged on both devices are combined", () => {
    const a = deviceDoc({ snackLogs: { [TODAY]: [log(T1, 100)] } }, T1);
    const b = deviceDoc({ snackLogs: { [TODAY]: [log(T2, 200)] } }, T2);
    expect(merged(mergeDocs(a, b).doc).snackLogs[TODAY].map((e) => e.calories).sort()).toEqual([100, 200]);
  });

  it("a deleted recipe stays deleted, unless the other device edited it later", () => {
    const recipe = { id: "user-1", name: "Mine" };
    const values = toUnits(state({ userRecipes: [recipe] }));
    let meta = stampChanges(values, emptyMeta(), T1).meta;
    meta = stampChanges(toUnits(state({ userRecipes: [] })), meta, T2).meta; // deleted at T2
    const deleter = localDoc(toUnits(state({ userRecipes: [] })), meta.units);
    const keeper = deviceDoc({ userRecipes: [recipe] }, T1);
    expect(merged(mergeDocs(keeper, deleter).doc).userRecipes).toEqual([]);

    const editor = deviceDoc({ userRecipes: [{ ...recipe, name: "Mine v2" }] }, T3);
    expect(merged(mergeDocs(editor, deleter).doc).userRecipes).toEqual([{ id: "user-1", name: "Mine v2" }]);
  });

  it("an exact tie goes to the account's copy, so every device ends the same", () => {
    const a = deviceDoc({ favoriteIds: ["a"] }, T1);
    const b = deviceDoc({ favoriteIds: ["b"] }, T1);
    expect(merged(mergeDocs(a, b).doc).favoriteIds).toEqual(["b"]);
  });

  it("reports which side needs updating", () => {
    const a = deviceDoc({ favoriteIds: ["a"] }, T1);
    expect(mergeDocs(a, a)).toMatchObject({ localChanged: false, remoteChanged: false });
    expect(mergeDocs(a, null)).toMatchObject({ localChanged: false, remoteChanged: true });
    const newer = deviceDoc({ favoriteIds: ["b"] }, T2);
    expect(mergeDocs(a, newer)).toMatchObject({ localChanged: true, remoteChanged: false });
    expect(mergeDocs(newer, a)).toMatchObject({ localChanged: false, remoteChanged: true });
  });

  it("drops tombstones older than 180 days", () => {
    const old = { v: 1, units: { "recipe|x": { at: "2026-01-01T00:00:00.000Z", deleted: true as const } } };
    expect(mergeDocs(old, null, new Date(T1)).doc.units["recipe|x"]).toBeUndefined();
  });

  it("stamps only units that changed", () => {
    const first = stampChanges(toUnits(state({ favoriteIds: ["a"] })), emptyMeta(), T1).meta;
    const second = stampChanges(toUnits(state({ favoriteIds: ["a"], groceryOwnedKeys: ["rice"] })), first, T2);
    expect(second.changed).toBe(true);
    expect(second.meta.units["s|taste"].at).toBe(T1);
    expect(second.meta.units["s|grocery"].at).toBe(T2);
    expect(metaFromDoc(localDoc(toUnits(state({ favoriteIds: ["a"] })), first.units))["s|taste"]).toEqual(first.units["s|taste"]);
  });
});

describe("change times", () => {
  it("an edit in the same millisecond as the last one still counts as newer", () => {
    const first = stampChanges(toUnits(state({ favoriteIds: ["a"] })), emptyMeta(), T1).meta;
    const next = stampChanges(toUnits(state({ favoriteIds: ["b"] })), first, T1).meta;
    expect(next.units["s|taste"].at > first.units["s|taste"].at).toBe(true);
    const backwards = stampChanges(toUnits(state({ favoriteIds: ["c"] })), next, "2026-12-13T00:00:00.000Z").meta;
    expect(backwards.units["s|taste"].at > next.units["s|taste"].at).toBe(true);
  });
});
