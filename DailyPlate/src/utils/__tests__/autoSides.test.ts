import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { applyGoalPortions, sideSuggestionFor } from "@/utils/mealPortions";
import { createPlannedMeal } from "@/utils/recipeDisplay";
import { applyTopic } from "@/utils/personalizeTopics";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const byName = (name: string) => recipeLibrary.find((r) => r.name === name)!;
const day = (calories: number) => ({ calories, protein: Math.round(calories * 0.075), carbs: 80, fat: 25, fiber: 8 });
const generated = (slot: "breakfast" | "snack", name: string) => ({ ...createPlannedMeal(slot, byName(name)), generated: true });

describe("F3: sides are optional", () => {
  it("off by default: a short generated meal gets no side, but one is offered", () => {
    const [m] = applyGoalPortions([generated("breakfast", "Frittata")], day(700));
    expect(m.sides ?? []).toHaveLength(0);
    expect(m.portion!.fits).toBe(false);
    expect(sideSuggestionFor(m)?.sides.length).toBeGreaterThan(0);
  });

  it("with the setting on, the side is added and the meal fits", () => {
    const [m] = applyGoalPortions([generated("breakfast", "Frittata")], day(700), { autoAddSides: true });
    expect(m.sides?.length).toBeGreaterThan(0);
    expect(m.portion!.fits).toBe(true);
  });

  it("snack pairings (F5) stay automatic either way", () => {
    for (const autoAddSides of [false, true]) {
      const [m] = applyGoalPortions([generated("snack", "Protein Drink")], day(420), { autoAddSides });
      expect(m.sides?.length).toBeGreaterThan(0);
    }
  });

  it("the Personalized questionnaire's cooking topic saves the answer", () => {
    const draft = { fit: { cookingAmount: "some", autoAddSides: true } } as never;
    expect(applyTopic(baseProfile, "cookingAmount", draft).autoAddSides).toBe(true);
    const off = { fit: { cookingAmount: "some" } } as never;
    expect(applyTopic({ ...baseProfile, autoAddSides: true }, "cookingAmount", off).autoAddSides).toBe(false);
  });

  describe("Settings", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore();
    });
    beforeEach(() => store.reset());

    it("turning it on saves a checkpoint; Restore turns it back off", () => {
      const s = store.useAppStore.getState;
      expect(s().userProfile!.autoAddSides ?? false).toBe(false);
      const cp = s().setPlanSetting("autoAddSides", true, "Sides added automatically")!;
      expect(s().userProfile!.autoAddSides).toBe(true);
      expect(s().checkpoints[0].what).toBe("Sides added automatically");
      s().restoreCheckpoint(cp.id);
      expect(s().userProfile!.autoAddSides).toBe(false);
    });

    it("setting the same value again changes nothing", () => {
      expect(store.useAppStore.getState().setPlanSetting("autoAddSides", false, "x")).toBeNull();
      expect(store.useAppStore.getState().checkpoints).toHaveLength(0);
    });
  });
});
