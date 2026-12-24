import { beforeAll, describe, expect, it } from "vitest";
import { loadStore } from "@/store/__tests__/storeHelpers";
import { isMessageClosed } from "@/utils/closedMessages";

describe("Q7: closed Today messages in the store", () => {
  let store: Awaited<ReturnType<typeof loadStore>>["useAppStore"];
  beforeAll(async () => {
    store = (await loadStore()).useAppStore;
  });

  it("a new personalized message made meanwhile doesn't bring it back; saved on this device, not synced", async () => {
    const s = () => store.getState();
    expect(s().closedMessages).toEqual({});
    s().closeMessage("insight");
    s().setUserProfile({ ...s().userProfile! });
    expect(s().personalizationInsight?.message).toBeTruthy();
    expect(isMessageClosed(s().closedMessages, "insight")).toBe(true);
    expect(JSON.parse(localStorage.getItem("dailyplate-storage")!).state.closedMessages.insight).toBeTruthy();
    const { SYNCED_FIELDS } = await import("@/sync/syncDoc");
    expect(SYNCED_FIELDS as readonly string[]).not.toContain("closedMessages");
  });
});
