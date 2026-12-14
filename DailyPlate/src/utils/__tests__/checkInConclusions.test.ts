import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Checkpoint } from "@/utils/displayPrefs";
import { adjustTopicFor, conclusionsSince } from "@/utils/checkInConclusions";
import { baseProfile, loadStore } from "@/store/__tests__/storeHelpers";

const cp = (id: string, at: string, extra: Partial<Checkpoint> = {}): Checkpoint => ({
  id,
  at,
  what: `Change ${id}`,
  why: "From a question",
  before: {},
  after: {},
  ...extra,
});

describe("Q3: applied conclusions are listed at the next check-in", () => {
  const list = [
    cp("old", "2026-12-01T10:00:00Z", { conclusion: true }),
    cp("new", "2026-12-10T10:00:00Z", { conclusion: true }),
    cp("settings", "2026-12-11T10:00:00Z"),
    cp("newer", "2026-12-12T10:00:00Z", { conclusion: true }),
  ];

  it("only conclusions after the last check-in, newest first", () => {
    expect(conclusionsSince(list, "2026-12-05T00:00:00Z").map((c) => c.id)).toEqual(["newer", "new"]);
  });

  it("all conclusions on the first check-in; none when there are none", () => {
    expect(conclusionsSince(list, null).map((c) => c.id)).toEqual(["newer", "new", "old"]);
    expect(conclusionsSince([cp("s", "2026-12-11T10:00:00Z")], null)).toEqual([]);
  });

  it("a conclusion already undone isn't listed", () => {
    const undone = [...list, cp("r", "2026-12-13T10:00:00Z", { what: "Restored: Change newer" })];
    expect(conclusionsSince(undone, "2026-12-05T00:00:00Z").map((c) => c.id)).toEqual(["new"]);
  });

  it("Adjust opens the matching question", () => {
    expect(adjustTopicFor(cp("a", "x", { after: { preferredCuisines: ["thai"] } }))).toBe("cuisines");
    expect(adjustTopicFor(cp("a", "x", { after: { favoriteFoodCustom: "salmon" } }))).toBe("love");
    expect(adjustTopicFor(cp("a", "x", { after: { dislikedFoodCustom: "olives" } }))).toBe("avoid");
    expect(adjustTopicFor(cp("a", "x", { after: { dislikedFoodChips: [] } }))).toBe("avoid");
  });

  describe("through the store", () => {
    let store: Awaited<ReturnType<typeof loadStore>>;
    beforeAll(async () => {
      store = await loadStore();
    });
    beforeEach(() => store.reset(baseProfile));

    it("a taste Yes is marked as a conclusion; a Settings change isn't; Undo restores it", () => {
      const s = store.useAppStore.getState;
      const before = s().userProfile!.dislikedFoodCustom ?? "";
      const c = s().applyQuestionChange({ kind: "avoid", ingredient: "olives" }, "You skipped meals with olives", "taste")!;
      expect(c.conclusion).toBe(true);
      expect(s().userProfile!.dislikedFoodCustom).toMatch(/olives/);
      const settings = s().setPlanSetting("autoAddSides", true, "Add sides automatically");
      expect(settings?.conclusion).toBeUndefined();
      expect(conclusionsSince(s().checkpoints, null).map((x) => x.id)).toEqual([c.id]);
      s().restoreCheckpoint(c.id);
      expect(s().userProfile!.dislikedFoodCustom ?? "").toBe(before);
      expect(conclusionsSince(s().checkpoints, null)).toEqual([]);
    });
  });
});
