import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import { PROTEIN_CLASH_SHARE, proteinClash, proteinClashText, tasteClash } from "@/utils/conflicts";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const handSet = (g: number) => ({ ...baseProfile, minimumProteinGrams: g, minimumProteinCustom: true }) as UserProfile;

describe("T7: hand-set protein vs a new calorie target", () => {
  it("flags only above 40% of calories", () => {
    expect(PROTEIN_CLASH_SHARE).toBe(0.4);
    expect(proteinClash(handSet(150), 1500)).toBeNull(); // exactly 40%
    expect(proteinClash(handSet(151), 1500)).not.toBeNull();
  });

  it("no clash when the protein minimum wasn't typed", () => {
    expect(proteinClash({ ...baseProfile, minimumProteinGrams: 200, minimumProteinCustom: false }, 1500)).toBeNull();
  });

  it("shows the trade-off in numbers", () => {
    const c = proteinClash(handSet(200), 1500)!;
    expect(c).toMatchObject({ proteinG: 200, sharePct: 53, leftKcal: 700 });
    expect(c.carbsG).toBe(Math.round((700 * 0.52) / 4));
    expect(c.fatG).toBe(Math.round((700 * 0.48) / 9));
    expect(c.recommendedG).toBeLessThan(200);
    expect(proteinClashText(c)).toBe(
      `Your protein minimum of 200 g would be 53% of 1,500 kcal, leaving 700 kcal for carbs and fat (about ${c.carbsG} g carbs, ${c.fatG} g fat).`,
    );
  });
});

const recipe = (name: string, ingredients: string[], id = name.toLowerCase()) =>
  ({ id, name, ingredients: ingredients.map((n) => ({ name: n, quantity: 1, unit: "cup", category: "Produce" })) }) as unknown as Recipe;

describe("T7: stated tastes vs a recipe pick", () => {
  const profile = { ...baseProfile, dislikedFoodChips: ["mushrooms"], dislikedFoodCustom: "olives" } as UserProfile;

  it("an avoided food (chip or typed word) is named, with a way to take it off the list", () => {
    const c = tasteClash(recipe("Pizza", ["Mushrooms, sliced", "Black olives", "Cheese"]), profile, [])!;
    expect(c.text).toBe("Pizza has mushrooms and olives, which you asked to avoid.");
    expect(c.unavoid.map((u) => u.chip ?? u.token)).toEqual(["mushrooms", "olives"]);
  });

  it("a recipe marked 'not for me' is a clash too", () => {
    const c = tasteClash(recipe("Soup", ["Carrots"]), profile, ["soup"])!;
    expect(c.disliked).toBe(true);
    expect(c.text).toBe("You marked Soup as not for you.");
  });

  it("nothing to show for a recipe that fits the user's tastes", () => {
    expect(tasteClash(recipe("Salad", ["Lettuce"]), profile, [])).toBeNull();
  });

  describe("choices", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore(profile);
    });
    beforeEach(() => store.reset(profile));

    it("'Take mushrooms off my avoid list' changes it with a checkpoint (and Undo)", () => {
      const s = store.useAppStore.getState;
      const c = tasteClash(recipe("Pizza", ["Mushrooms"]), s().userProfile, [])!;
      const cp = s().applyQuestionChange(c.unavoid[0], "You picked Pizza.", "taste")!;
      expect(s().userProfile!.dislikedFoodChips).not.toContain("mushrooms");
      s().restoreCheckpoint(cp.id);
      expect(s().userProfile!.dislikedFoodChips).toContain("mushrooms");
    });

    it("'Use the recommended' at check-in Apply replaces the typed protein minimum", () => {
      store.reset({ ...profile, minimumProteinGrams: 220, minimumProteinCustom: true });
      const s = store.useAppStore.getState;
      const c = proteinClash(s().userProfile!, 1600)!;
      s().applyCalorieRecommendation(1600, { recommendedG: c.recommendedG });
      expect(s().userProfile!.minimumProteinCustom).toBe(false);
      expect(s().targets.calories).toBe(1600);
      expect(s().targets.protein).toBe(c.recommendedG);
    });

    it("'Keep' at check-in Apply leaves the protein minimum as typed", () => {
      store.reset({ ...profile, minimumProteinGrams: 220, minimumProteinCustom: true });
      const s = store.useAppStore.getState;
      s().applyCalorieRecommendation(1600);
      expect(s().userProfile!.minimumProteinGrams).toBe(220);
      expect(s().targets.protein).toBe(220);
    });
  });
});
