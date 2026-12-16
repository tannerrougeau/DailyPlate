import { describe, expect, it } from "vitest";
import { baseFromDoc, localDoc, mergeDocs, stampChanges, emptyMeta, metaFromDoc } from "@/sync/merge";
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

  it("same day plan changed on both devices: merged meal by meal; the later edit wins only for the same meal", () => {
    const day = (meals: unknown[]) => ({ dailyPlans: { [TODAY]: meals } });
    const base = deviceDoc(day([meal("breakfast", "Oats"), meal("lunch", "Bowl")]), T1);
    // Device A changes breakfast at T3; device B changes lunch and adds dinner at T2.
    const a = deviceDoc(day([meal("breakfast", "Eggs"), meal("lunch", "Bowl")]), T3);
    const b = deviceDoc(day([meal("breakfast", "Oats"), meal("lunch", "Soup"), meal("dinner", "Stew")]), T2);
    const names = (doc: SyncDoc) => merged(doc).dailyPlans[TODAY].map((m) => `${m.slot}:${m.recipe.name}`);
    const both = ["breakfast:Eggs", "lunch:Soup", "dinner:Stew"];
    expect(names(mergeDocs(a, b, new Date(T3), baseFromDoc(base, TODAY)).doc)).toEqual(both);
    expect(names(mergeDocs(b, a, new Date(T3), baseFromDoc(base, TODAY)).doc)).toEqual(both);

    // Both changed lunch: the later edit wins for lunch; breakfast from A is still kept.
    const a2 = deviceDoc(day([meal("breakfast", "Eggs"), meal("lunch", "Wrap")]), T3);
    expect(names(mergeDocs(a2, b, new Date(T3), baseFromDoc(base, TODAY)).doc)).toEqual(["breakfast:Eggs", "lunch:Wrap", "dinner:Stew"]);
  });

  it("the base keeps values for sections and plan days from 14 days ago on; older days keep a fingerprint", () => {
    const plan = [meal("lunch", "Bowl")];
    const doc = deviceDoc({ dailyPlans: { "2026-11-29": plan, "2026-11-30": plan, [TODAY]: plan, "2026-12-20": plan } }, T1);
    const base = baseFromDoc(doc, TODAY).units;
    expect(base["plan|2026-11-29"]).toEqual({ h: expect.any(String) });
    expect(base["plan|2026-11-30"].value).toBeDefined();
    expect(base[`plan|${TODAY}`].value).toBeDefined();
    expect(base["plan|2026-12-20"].value).toBeDefined();
    expect(base["s|profile"].value).toBeDefined();

    // An old day changed on both sides: the later edit wins for the day.
    const day = (name: string) => ({ dailyPlans: { "2026-11-29": [meal("lunch", name), meal("dinner", "Stew")] } });
    const old = deviceDoc(day("Bowl"), T1);
    const a = deviceDoc({ dailyPlans: { "2026-11-29": [meal("lunch", "Soup"), meal("dinner", "Stew")] } }, T2);
    const b = deviceDoc({ dailyPlans: { "2026-11-29": [meal("lunch", "Bowl"), meal("dinner", "Curry")] } }, T3);
    const out = merged(mergeDocs(a, b, new Date(T3), baseFromDoc(old, TODAY)).doc).dailyPlans["2026-11-29"];
    expect(out.map((m) => m.recipe.name)).toEqual(["Bowl", "Curry"]);
  });

  it("with a base, a unit changed on one side only takes that side, whatever the clocks say", () => {
    const base = deviceDoc({ favoriteIds: ["a"] }, T2);
    const stale = deviceDoc({ favoriteIds: ["a"] }, T3); // same value, newer clock
    const changed = deviceDoc({ favoriteIds: ["a", "b"] }, T1); // real change, older clock
    expect(merged(mergeDocs(stale, changed, new Date(T3), baseFromDoc(base, TODAY)).doc).favoriteIds).toEqual(["a", "b"]);
    expect(merged(mergeDocs(changed, stale, new Date(T3), baseFromDoc(base, TODAY)).doc).favoriteIds).toEqual(["a", "b"]);
  });

  it("a section changed on both sides is merged field by field", () => {
    const base = deviceDoc({ favoriteIds: ["a"], dislikedIds: [] }, T1);
    const a = deviceDoc({ favoriteIds: ["a", "b"], dislikedIds: [] }, T3);
    const b = deviceDoc({ favoriteIds: ["a"], dislikedIds: ["x"] }, T2);
    const out = merged(mergeDocs(a, b, new Date(T3), baseFromDoc(base, TODAY)).doc);
    expect(out.favoriteIds).toEqual(["a", "b"]);
    expect(out.dislikedIds).toEqual(["x"]);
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
