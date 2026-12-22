import { describe, expect, it, vi } from "vitest";
import { createUpdateFlow, pageIsBusy, type PageLike } from "@/utils/updateFlow";

function page(open: string[] = [], active: PageLike["activeElement"] = { tagName: "BODY" }): PageLike {
  return {
    querySelector: (selector: string) =>
      selector.split(",").some((s) => open.includes(s.trim())) ? {} : null,
    activeElement: active,
  };
}

describe("pageIsBusy: a sheet or form is open", () => {
  it("nothing open is not busy", () => {
    expect(pageIsBusy(page(), true)).toBe(false);
  });
  it("an open sheet, dialog or form is busy", () => {
    expect(pageIsBusy(page(['[role="dialog"]']), true)).toBe(true);
    expect(pageIsBusy(page(['[aria-modal="true"]']), true)).toBe(true);
    expect(pageIsBusy(page(["form"]), true)).toBe(true);
  });
  it("typing in a field is busy", () => {
    expect(pageIsBusy(page([], { tagName: "INPUT" }), true)).toBe(true);
    expect(pageIsBusy(page([], { tagName: "textarea" }), true)).toBe(true);
    expect(pageIsBusy(page([], { tagName: "DIV", isContentEditable: true }), true)).toBe(true);
  });
  it("onboarding in progress is busy", () => {
    expect(pageIsBusy(page(), false)).toBe(true);
  });
});

describe("createUpdateFlow: new version on open or coming back on screen", () => {
  function setup(busy: boolean) {
    const state = { busy };
    const deps = {
      isBusy: () => state.busy,
      apply: vi.fn(),
      showBar: vi.fn(),
      check: vi.fn(),
    };
    return { state, deps, flow: createUpdateFlow(deps) };
  }

  it("each open or return to the screen checks for a new version", () => {
    const { deps, flow } = setup(false);
    flow.onVisible();
    flow.onVisible();
    expect(deps.check).toHaveBeenCalledTimes(2);
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it("with nothing open, a new version reloads right away and shows no bar", () => {
    const { deps, flow } = setup(false);
    flow.onReady();
    expect(deps.apply).toHaveBeenCalledTimes(1);
    expect(deps.showBar).not.toHaveBeenCalled();
  });

  it("with a sheet or form open, it shows the bar and waits; Update reloads", () => {
    const { deps, flow } = setup(true);
    flow.onReady();
    expect(deps.showBar).toHaveBeenCalledTimes(1);
    expect(deps.apply).not.toHaveBeenCalled();
    flow.update();
    expect(deps.apply).toHaveBeenCalledTimes(1);
  });

  it("a waiting version reloads by itself when the app comes back with nothing open", () => {
    const { state, deps, flow } = setup(true);
    flow.onReady();
    flow.onVisible(); // still busy: no reload
    expect(deps.apply).not.toHaveBeenCalled();
    state.busy = false;
    flow.onVisible();
    expect(deps.apply).toHaveBeenCalledTimes(1);
  });

  it("reloads only once", () => {
    const { deps, flow } = setup(false);
    flow.onReady();
    flow.update();
    flow.onVisible();
    expect(deps.apply).toHaveBeenCalledTimes(1);
  });
});
