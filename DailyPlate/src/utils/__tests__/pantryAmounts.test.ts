import { describe, expect, it } from "vitest";
import type { GroceryItem } from "@/types";
import { applyPantryAmounts, groceryVolumeLabel } from "@/utils/grocery";
import { pantryKey } from "@/utils/pantry";
import { gramsForIngredient } from "@/utils/ingredientNutrition";

const row = (name: string, quantity: number, unit: string): GroceryItem => ({
  key: `Grains::${name.toLowerCase()}::${unit}`,
  name,
  quantity,
  unit,
  category: "Grains",
});

describe("G7: pantry amounts", () => {
  it("same unit: only the shortfall is bought, and the label says what's at home", () => {
    const [r] = applyPantryAmounts([row("Cooked rice", 3, "cup")], { [pantryKey("Cooked rice")]: { quantity: 1, unit: "cup" } });
    expect(r).toMatchObject({ quantity: 2, needed: 3, have: 1 });
    expect(groceryVolumeLabel(r!)).toBe("Buy about 2 cups (you have about 1 cup)");
  });

  it("g ↔ cup through ingredients.json", () => {
    const name = "Cooked rice";
    const cupGrams = gramsForIngredient({ name, quantity: 1, unit: "cup" })!;
    expect(cupGrams).toBeGreaterThan(0);
    const [r] = applyPantryAmounts([row(name, 2, "cup")], { [pantryKey(name)]: { quantity: cupGrams, unit: "g" } });
    expect(r!.quantity).toBeCloseTo(1, 5);
  });

  it("enough at home → nothing to buy, kept on the list as in the pantry", () => {
    const [r] = applyPantryAmounts([row("Cooked rice", 1, "cup")], { [pantryKey("Cooked rice")]: { quantity: 4, unit: "cup" } });
    expect(r).toMatchObject({ quantity: 0, needed: 1, have: 1 });
  });

  it("a unit that can't be converted: the full amount, with what's at home next to it (no guessing)", () => {
    const [r] = applyPantryAmounts([row("Mystery spice blend", 200, "g")], { [pantryKey("Mystery spice blend")]: { quantity: 3, unit: "piece" } });
    expect(r).toMatchObject({ quantity: 200, pantryUnitMismatch: true });
    expect(groceryVolumeLabel(r!)).toBe("~200 g (you have 3 pieces)");
  });

  it("plural units and plain words", () => {
    expect(groceryVolumeLabel({ ...row("Salsa", 2, "cup"), needed: 3, have: 1 })).toBe("Buy about 2 cups (you have about 1 cup)");
    expect(groceryVolumeLabel({ ...row("Salsa", 0.5, "cup"), needed: 2.5, have: 2 })).toBe("Buy about ½ cup (you have about 2 cups)");
    expect(groceryVolumeLabel(row("Bread", 3, "slice"))).toBe("~3 slices");
    expect(groceryVolumeLabel(row("Onion", 2, "medium"))).toBe("~2 medium");
    expect(groceryVolumeLabel(row("Oil", 3, "tbsp"))).toBe("~3 tbsp");
    expect(groceryVolumeLabel(row("Garlic", 4, "cloves"))).toBe("~4 cloves");
  });

  it("a name listed in two units is subtracted once in total", () => {
    const name = "Cooked rice";
    const cupGrams = gramsForIngredient({ name, quantity: 1, unit: "cup" })!;
    const out = applyPantryAmounts([row(name, 1, "cup"), row(name, cupGrams, "g")], {
      [pantryKey(name)]: { quantity: 1.5, unit: "cup" },
    });
    expect(out[0]!.quantity).toBe(0);
    expect(out[1]!.quantity).toBeCloseTo(cupGrams * 0.5, 3);
  });

  it("no pantry amounts → the list is unchanged; names match like the grocery list", () => {
    const items = [row("Cooked rice", 1, "cup")];
    expect(applyPantryAmounts(items, {})).toBe(items);
    expect(pantryKey("Cooked Rice (leftover)  ")).toBe(pantryKey("cooked rice"));
  });
});
