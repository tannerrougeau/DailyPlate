/** Item 75: plain grains are cooked without salt unless asked, and names keep what was eaten. */
import { describe, expect, it } from "vitest";
import commonForms from "@/data/commonForms.json";
import { commonFormItems, rankAndDedupe, tidyUsdaName, usdaDetails } from "@/server/foodSources";
import { isUnaskedSalt, plainGrain } from "@/utils/commonForms";
import { describedMatch } from "@/utils/describeMatch";
import { shortName } from "@/utils/foodName";
import { searchLocal } from "@/utils/foodSearch";
import type { FoodItem } from "@/utils/foodTypes";
import { queryKey } from "@/utils/foodWords";
import { newLine, sizedLine, withPortions } from "@/utils/mealBuilder";

const sodium = (f: FoodItem) => f.micros!.sodium!;
const item = (name: string) => ({ name, brand: null, amount: 1, unit: "cup", confidence: 0.9 });
const saltedRice: FoodItem = {
  id: "usda:2708408",
  name: "Rice, white, cooked, no added fat",
  servingLabel: "1 cup, cooked (158 g)",
  servingGrams: 158,
  calories: 204,
  protein: 4.2,
  source: "usda",
  sourceId: "2708408",
  dataset: "Survey (FNDDS)",
};

describe("plain grains", () => {
  it("every grain name has an entry without salt first, and a salted one when asked", () => {
    for (const name of commonForms.grains) {
      expect(queryKey(name)).toBe(name);
      for (const f of commonFormItems(name)) expect(sodium(f), `${name}: ${f.name}`).toBeLessThan(25);
      const salted = commonFormItems(`salted ${name}`);
      expect(salted.length, name).toBeGreaterThan(0);
      expect(sodium(salted[0]!), name).toBeGreaterThan(sodium(commonFormItems(name)[0]!) * 5);
    }
  });

  it("reads salted, unsalted and cooked in the words", () => {
    expect(plainGrain("cooked white rice")).toEqual({ key: "white rice", salted: false });
    expect(plainGrain("rice without salt")).toEqual({ key: "rice", salted: false });
    expect(plainGrain("unsalted pasta")).toEqual({ key: "pasta", salted: false });
    expect(plainGrain("rice cooked with salt")).toEqual({ key: "rice", salted: true });
    expect(plainGrain("Salted oatmeal")).toEqual({ key: "oatmeal", salted: true });
    for (const other of ["fried rice", "rice and beans", "restaurant rice", "dry pasta", "oats", "instant oatmeal", "salted butter"]) expect(plainGrain(other), other).toBeNull();
  });

  it("describing picks it, and an earlier saved salted entry doesn't come back", () => {
    const find = (name: string, local: FoodItem[] = []) => describedMatch(item(name), { local, remote: commonFormItems(name) });
    expect(find("white rice", [saltedRice])?.sourceId).toBe("168878");
    expect(find("salted rice")?.sourceId).toBe("169753");
    expect(find("steamed jasmine rice")?.sourceId).toBe("168878");
    expect(find("oatmeal")?.sourceId).toBe("173905");
    expect(searchLocal("rice", [saltedRice])).toEqual([]);
    expect(searchLocal("rice pilaf", [{ ...saltedRice, id: "x", sourceId: "1", name: "Rice pilaf" }])).toHaveLength(1);
  });

  it("search leaves out salted plain entries, but not dishes or bought food", () => {
    const pilaf = { ...saltedRice, id: "usda:2709077", sourceId: "2709077", name: "Rice pilaf" };
    const bought = { ...saltedRice, id: "usda:9", sourceId: "9", name: "Ready Rice", brand: "Uncle Ben's", dataset: "Branded" };
    const ids = (q: string) => rankAndDedupe(q, [saltedRice, pilaf, bought, ...commonFormItems(q)]).map((f) => f.sourceId);
    expect(ids("rice")).toEqual(expect.arrayContaining(["168878", "169704", "2709077", "9"]));
    expect(ids("rice")).not.toContain("2708408");
    expect(ids("salted rice")).toContain("2708408");
    expect(isUnaskedSalt("rice and beans", saltedRice)).toBe(false);
  });

  it("a cup of pasta is USDA's cup of cooked pasta, not of lasagne", async () => {
    const body = { foodPortions: [{ amount: 1, modifier: "cup lasagne", gramWeight: 116 }, { amount: 1, modifier: "cup elbows not packed", gramWeight: 120 }] };
    const { portions } = await usdaDetails("169737", "k", (async () => new Response(JSON.stringify(body))) as typeof fetch);
    const line = withPortions(newLine("a", commonFormItems("pasta")[0]!, { amount: 1, unit: "cup", name: "pasta" }), portions);
    expect(sizedLine(line)!.food.servingGrams).toBe(140);
  });
});

describe("names", () => {
  it.each([
    ["Pork, fresh, loin, whole, separable lean and fat, cooked, broiled", "Pork loin, whole, broiled"],
    ["Pork, fresh, loin, center loin (chops), bone-in, separable lean only, cooked, broiled", "Pork loin, center loin (chops), bone-in, lean only, broiled"],
    ["Oil, oat", "Oat oil"],
    ["Oil, olive, salad or cooking", "Olive oil"],
    ["Restaurant, family style, sirloin steak", "Sirloin steak (restaurant)"],
    ["Restaurant, family style, shrimp, breaded and fried", "Shrimp, breaded and fried (restaurant)"],
    ["Restaurant, Chinese, fried rice, without meat", "Fried rice, without meat (Chinese restaurant)"],
    ["Rice, white, long-grain, regular, enriched, cooked", "White rice, long-grain, cooked"],
    ["Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program)", "Brown rice, long-grain, cooked"],
    ["Pasta, cooked, enriched, without added salt", "Pasta, cooked, without added salt"],
    ["Cereals, oats, regular and quick, unenriched, cooked with water (includes boiling and microwaving), without salt", "Oats, regular and quick, cooked with water (includes boiling and microwaving), without salt"],
    ["Chicken, broilers or fryers, breast, meat only, cooked, roasted", "Chicken breast, roasted"],
    ["Beef, ground, 80% lean meat / 20% fat, patty, cooked, broiled", "Ground beef, 80% lean meat / 20% fat, patty, broiled"],
    ["Fish, salmon, Atlantic, farmed, cooked, dry heat", "Salmon, Atlantic, farmed, cooked"],
    ["Egg, whole, cooked, scrambled", "Egg, scrambled"],
    ["Egg omelet or scrambled egg, no added fat", "Scrambled egg"],
    ["Milk, whole", "Milk, whole"],
    ["Fish, salmon, raw", "Salmon, raw"],
    ["Snickers Bar", "Snickers Bar"],
  ])("%s → %s", (usda, short) => expect(shortName(usda)).toBe(short));

  it("a hot cereal keeps its name", () => {
    const tidy = (description: string) => tidyUsdaName({ description, dataType: "SR Legacy" });
    expect(tidy("Cereals, CREAM OF WHEAT, 1 minute cook time, dry")).toEqual({ name: "Cream of Wheat, 1 minute cook time, dry" });
    expect(tidy("Candies, MARS SNACKFOOD US, SNICKERS Bar")).toEqual({ name: "Snickers Bar", brand: "Mars Snackfood" });
  });
});
