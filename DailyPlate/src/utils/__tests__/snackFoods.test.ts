import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { BerryOffers } from "@/components/SnackSettings";
import { mealCardActions } from "@/utils/mealActions";
import { BERRIES, saysBerries, snackFoodFrom } from "@/utils/snackFoodPick";
import { pickedSnackFoods, pickedSnackMeal, pickedSnackText, snackForTurn } from "@/utils/snackFoods";
import { apple, BERRIES_MIXED, fruit, kiwi, snackFood, STRAWBERRIES, strawberries } from "./snackFoodFixture";

describe("F7: each food in its usual unit", () => {
  it("kiwi and apples by the piece, berries by the cup", () => {
    expect(kiwi).toMatchObject({ name: "Kiwi", unit: "whole", each: 1, step: 1, food: { calories: 48, servingGrams: 75 } });
    expect(apple).toMatchObject({ name: "Apple", unit: "medium", step: 1, food: { calories: 122, servingGrams: 200 } });
    expect(strawberries).toMatchObject({ name: "Strawberries", unit: "cup", step: 0.5, food: { calories: 54, servingGrams: 150 } });
    expect(snackFood(BERRIES_MIXED)).toMatchObject({ unit: "cup", food: { servingGrams: 150 } });
  });

  it("nuts by the cup go up in quarters, and a packaged food by its serving", () => {
    const nuts = { ...STRAWBERRIES.food, id: "usda:1", name: "Almonds", sourceId: "1", calories: 600 };
    expect(snackFoodFrom(nuts, [{ label: "1 cup", grams: 141 }])).toMatchObject({ unit: "cup", step: 0.25 });
    const bar = { id: "off:9", name: "Oat bar", brand: "Acme", servingLabel: "1 bar (40 g)", servingGrams: 40, calories: 170, protein: 5, source: "off" as const, sourceId: "9" };
    expect(snackFoodFrom(bar as never, [])).toMatchObject({ unit: "serving", step: 1, food: { calories: 170 } });
  });
});

describe("F7: picking the amounts", () => {
  it("never more than 2 of a food or two foods, and the foods take turns", () => {
    for (let turn = 0; turn < 12; turn++) {
      for (const kcal of [60, 120, 220, 400, 900]) {
        const parts = snackForTurn(fruit, turn, kcal);
        expect(parts[0]!.food).toBe(fruit[turn % 3]);
        expect(parts.length).toBeLessThanOrEqual(2);
        for (const p of parts) expect(p.units).toBeLessThanOrEqual(2);
      }
    }
  });

  it("one food alone when that's closest", () => {
    expect(snackForTurn(fruit, 1, 122)).toEqual([{ food: apple, units: 1 }]);
    expect(snackForTurn([kiwi], 5, 400)).toEqual([{ food: kiwi, units: 2 }]);
  });

  it("reads in plain words", () => {
    expect(pickedSnackText(pickedSnackMeal("snack", fruit, 0, 220).recipe)).toBe("2 kiwis + 1 apple");
  });
});

it("F7: the setting counts only when it's on and has foods", () => {
  expect(pickedSnackFoods({})).toBeNull();
  expect(pickedSnackFoods({ snackFrom: "any", snackFoods: fruit })).toBeNull();
  expect(pickedSnackFoods({ snackFrom: "picked", snackFoods: [] })).toBeNull();
  expect(pickedSnackFoods({ snackFrom: "picked", snackFoods: fruit })).toEqual(fruit);
});

it("F7: \"berries\" offers strawberries, blueberries, raspberries or mixed berries", () => {
  for (const q of ["berries", "berry", "Fresh berries", "mixed berries"]) expect(saysBerries(q)).toBe(true);
  for (const q of ["strawberries", "berry yogurt", "kiwi", ""]) expect(saysBerries(q)).toBe(false);
  const html = renderToStaticMarkup(createElement(BerryOffers, { onPick: () => {} }));
  for (const b of BERRIES) expect(html).toContain(b.label);
});

it("F7: a picked snack can be swapped, and has no dislike", () => {
  expect(mealCardActions({ isToday: true, isPast: false, logged: false, locked: false, pickedSnack: true })).toMatchObject({ swap: true, dislike: false });
});
