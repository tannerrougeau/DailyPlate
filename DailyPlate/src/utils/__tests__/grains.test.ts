import { beforeEach, describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { useAppStore } from "@/store/useAppStore";
import type { GroceryItem, PantryAmount } from "@/types";
import { pantryWord, type FoodMatch } from "@/utils/foodList";
import type { FoodItem } from "@/utils/foodTypes";
import { applyPantryAmounts, buyGrainsDry, groceryVolumeLabel } from "@/utils/grocery";
import { grainOf, pantryLabel } from "@/utils/grains";
import { grainYield } from "@/utils/grainYield";
import { ownedFor, pantryCovers, pantryItems } from "@/utils/pantry";
import { splitPantryList } from "@/utils/pantryList";
import { resolveRecipeIngredients } from "@/utils/recipeDisplay";

const row = (name: string, quantity: number, unit: string): GroceryItem => ({ key: `Grains::${name.toLowerCase()}::${unit}`, name, quantity, unit, category: "Grains" });
const g = (quantity: number): PantryAmount => ({ quantity, unit: "g" });
const list = (rows: GroceryItem[], pantry: Record<string, PantryAmount> = {}) => applyPantryAmounts(buyGrainsDry(rows), pantry);
const said = (text: string) => splitPantryList(text).map((f) => `${pantryLabel(f.said)}${f.amount ? ` · ${f.amount.quantity} ${f.amount.unit}` : ""}`);
const match = (text: string, picked?: string): FoodMatch => ({ said: text, outcome: { local: [], remote: [], offline: false }, askBerries: false, food: picked ? ({ name: picked } as FoodItem) : null, ...(picked ? { changed: true } : {}) });
beforeEach(() => useAppStore.setState({ groceryOwnedKeys: [], pantryAmounts: {} }));

describe("G7: grains are bought dry", () => {
  it("500 g dry rice covers a week needing 700 g cooked", () => {
    const [r] = list([row("Cooked white rice", 700, "g")], { rice: g(500) });
    expect(r).toMatchObject({ name: "Rice (dry)", quantity: 0 });
    expect(groceryVolumeLabel(r!)).toBe("About 250 g dry needed (you have enough)");
  });

  it("100 g dry on hand leaves about 150 g dry to buy, as a package", () => {
    const [r] = list([row("Cooked white rice", 700, "g")], { rice: g(100) });
    expect(r!.quantity).toBeCloseTo(149.3, 0);
    expect(groceryVolumeLabel(r!)).toBe("1 lb bag (about 150 g dry to buy, you have 100 g)");
  });

  it("\"cooked rice, 300 g\" is subtracted as 300 g cooked", () => {
    const [food] = splitPantryList("cooked rice, 300 g");
    expect(food).toEqual({ said: "cooked rice", amount: g(300) });
    const [r] = list([row("Cooked white rice", 700, "g")], { [food!.said]: food!.amount! });
    expect(r!.quantity * grainYield("rice")).toBeCloseTo(400, 5);
    expect(groceryVolumeLabel(r!)).toContain("you have 300 g cooked");
  });

  it("white rice is about 2.8 times as heavy cooked, pasta 2.35", () => {
    expect(grainYield("rice")).toBeCloseTo(2.81, 2);
    expect(grainYield("pasta")).toBeCloseTo(2.35, 2);
    const [r] = list([row("Cooked pasta", 470, "g")]);
    expect(r!.quantity).toBeCloseTo(200, 0);
    expect(groceryVolumeLabel(r!)).toBe("1 lb box (about 200 g dry needed)");
  });

  it("oats and pasta a recipe lists dry aren't converted", () => {
    const rows = [row("Rolled oats", 3, "cup"), row("Orzo (dry)", 8, "oz")];
    expect(buyGrainsDry(rows)).toBe(rows);
    expect(list(rows, { oats: g(81) })[0]).toMatchObject({ quantity: 2, have: 1 });
    expect(groceryVolumeLabel(rows[0]!)).toBe("18 oz canister (about 3 cups dry needed)");
  });

  it("rice under several names is one row, and bigger amounts get bigger packages", () => {
    const out = list([row("Cooked rice", 2, "cup"), row("Cooked rice or quinoa", 1, "cup"), row("White rice", 100, "g"), row("Rice vinegar", 2, "tsp"), row("Microwave rice (cooked)", 1, "cup")]);
    expect(out.map((r) => r.name)).toEqual(["Rice (dry)", "Rice vinegar", "Microwave rice (cooked)"]);
    expect(out[0]!.quantity).toBeCloseTo((3 * 158) / (365 / 130) + 100, 5);
    const label = (cooked: number) => groceryVolumeLabel(list([row("Cooked rice", cooked, "g")])[0]!).split(" (")[0];
    expect([1000, 2000, 5000, 9000].map(label)).toEqual(["1 lb bag", "2 lb bag", "5 lb bag", "2 × 5 lb bags"]);
  });

  it("every cooked grain in the recipes, except microwave rice, becomes a dry row", () => {
    const names = new Set(recipeLibrary.flatMap((r) => (r.variationDetails?.map((v) => v.id) ?? [undefined]).flatMap((id) => resolveRecipeIngredients(r, id).map((i) => `${i.name}|${i.unit}`))));
    const cooked = [...names].map((n) => n.split("|")).filter(([n]) => grainOf(n!)?.cooked && !grainOf(n!)!.pouch);
    expect(cooked.length).toBeGreaterThan(1);
    for (const [n, unit] of cooked) expect(buyGrainsDry([row(n!, 1, unit!)])[0]!.name).toBe("Rice (dry)");
  });
});

describe("G7: what the pantry says", () => {
  it("grains are dry unless cooked is said; beans are canned unless dried is said", () => {
    expect(said("rice, about 500 g; spaghetti; uncooked quinoa; leftover pasta; oats; couscous, cooked, 200 g")).toEqual(["Rice (dry) · 500 g", "Spaghetti (dry)", "Quinoa (dry)", "Cooked pasta", "Oats (dry)", "Cooked couscous · 200 g"]);
    expect(said("black beans, dried chickpeas and green beans")).toEqual(["Black beans (canned)", "Dried chickpeas", "Green beans"]);
    expect(["rice vinegar", "pasta sauce", "oat milk", "riced cauliflower", "rice cakes"].map(grainOf)).toEqual([null, null, null, null, null]);
    expect(pantryCovers("dried black beans", "Black beans (canned, drained)")).toBe(false);
    expect(pantryCovers("black beans", "Black beans (canned, drained)")).toBe(true);
  });

  it("picking a cooked entry in the search says cooked", () => {
    expect(pantryWord(match("rice"))).toBe("rice");
    expect(pantryWord(match("rice", "Rice, white, long-grain, regular, cooked"))).toBe("cooked white rice");
    expect(pantryWord(match("rice", "Rice, brown, long-grain, raw"))).toBe("brown rice");
  });

  it("leftover rice and a bag of rice are two items, and both count", () => {
    const { setPantryItem } = useAppStore.getState();
    setPantryItem("Rice (dry)", g(100));
    setPantryItem("rice (cooked)", g(281));
    expect(useAppStore.getState().pantryAmounts).toEqual({ rice: g(100), "cooked rice": g(281) });
    const [r] = list([row("Cooked rice", 700, "g")], useAppStore.getState().pantryAmounts);
    expect(r!.quantity).toBeCloseTo(49.2, 0);
  });

  it("an older save isn't rewritten: rice reads as dry, and a marked or checked rice row still counts", () => {
    const saved = { groceryOwnedKeys: ["Grains::cooked rice::cup"], pantryAmounts: { rice: g(500) } };
    const copy = structuredClone(saved);
    expect(pantryItems(saved).map((i) => i.label)).toEqual(["Cooked rice", "Rice (dry)"]);
    const [r] = buyGrainsDry([row("Cooked rice", 2, "cup")]);
    expect(ownedFor(r!, saved.groceryOwnedKeys)).toEqual(saved.groceryOwnedKeys);
    expect(r!.from).toEqual(["Grains::cooked rice::cup"]);
    expect(saved).toEqual(copy);
  });
});
