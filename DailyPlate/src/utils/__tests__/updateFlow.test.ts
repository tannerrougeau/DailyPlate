import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { versionLabel } from "@/utils/buildInfo";
import { createUpdateFlow, pageIsBusy, UPDATE_RELOAD_FALLBACK_MS, type PageLike } from "@/utils/updateFlow";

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

describe("createUpdateFlow: an update always finishes", () => {
  function setup(busy: boolean) {
    const state = { busy };
    const timers: { fn: () => void; ms: number }[] = [];
    const deps = {
      isBusy: () => state.busy,
      reload: vi.fn(),
      showBar: vi.fn(),
      showUpdating: vi.fn(),
      check: vi.fn(),
      activateWaiting: vi.fn(),
      schedule: (fn: () => void, ms: number) => void timers.push({ fn, ms }),
    };
    return { state, deps, timers, flow: createUpdateFlow(deps) };
  }

  it("each open or return to the screen checks for a new version", () => {
    const { deps, flow } = setup(false);
    flow.onVisible();
    flow.onVisible();
    expect(deps.check).toHaveBeenCalledTimes(2);
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it("with nothing open, the new version takes over and the app reloads at once, showing Updating…", () => {
    const { deps, flow } = setup(false);
    flow.onTakeover();
    expect(deps.showUpdating).toHaveBeenCalled();
    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(deps.showBar).not.toHaveBeenCalled();
  });

  it("with a sheet or form open, the bar shows; Update shows Updating… and reloads", () => {
    const { deps, flow } = setup(true);
    flow.onTakeover();
    expect(deps.showBar).toHaveBeenCalledTimes(1);
    expect(deps.reload).not.toHaveBeenCalled();
    flow.update();
    expect(deps.showUpdating).toHaveBeenCalled();
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it("Update before the new version took over: it's told to take over, and the app reloads anyway after about 5 s", () => {
    const { deps, flow, timers } = setup(true);
    flow.update();
    expect(deps.showUpdating).toHaveBeenCalled();
    expect(deps.activateWaiting).toHaveBeenCalled();
    expect(deps.reload).not.toHaveBeenCalled();
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(UPDATE_RELOAD_FALLBACK_MS);
    expect(UPDATE_RELOAD_FALLBACK_MS).toBe(5000);
    timers[0]!.fn();
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it("Update, then the new version takes over: reloads right away even with a sheet open", () => {
    const { deps, flow, timers } = setup(true);
    flow.update();
    flow.onTakeover();
    expect(deps.reload).toHaveBeenCalledTimes(1);
    timers[0]!.fn(); // the fallback finds it already done
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it("a version left waiting (older builds) is told to take over", () => {
    const { deps, flow } = setup(false);
    flow.onWaiting();
    expect(deps.activateWaiting).toHaveBeenCalledTimes(1);
  });

  it("after the bar, coming back with nothing open reloads by itself", () => {
    const { state, deps, flow } = setup(true);
    flow.onTakeover();
    flow.onVisible(); // still busy
    expect(deps.reload).not.toHaveBeenCalled();
    state.busy = false;
    flow.onVisible();
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it("reloads only once", () => {
    const { deps, flow } = setup(false);
    flow.onTakeover();
    flow.update();
    flow.onVisible();
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });
});

describe("the update setup", () => {
  const root = path.resolve(__dirname, "../../..");
  it("the new version takes over right away (skipWaiting and clientsClaim); the plugin doesn't register or reload", () => {
    const config = readFileSync(path.join(root, "vite.config.ts"), "utf8");
    expect(config).toMatch(/skipWaiting:\s*true/);
    expect(config).toMatch(/clientsClaim:\s*true/);
    expect(config).toMatch(/injectRegister:\s*false/);
  });
  it("the page never starts blank: fonts don't block the first paint and #root has a placeholder", () => {
    const html = readFileSync(path.join(root, "index.html"), "utf8");
    expect(html).toMatch(/fonts\.googleapis\.com[^>]*media="print"/s);
    expect(html).toMatch(/<div id="root"><div[^>]*>DailyPlate<\/div><\/div>/);
  });
});

describe("Settings shows the running version", () => {
  it("date and short commit", () => {
    const label = versionLabel({ commit: "5d778eb630e1", date: "2026-12-22T20:04:00.000Z" }, "en-US");
    expect(label).toMatch(/^Version Dec 22, 2026, \d{1,2}:\d{2}\s?[AP]M · 5d778eb$/);
    expect(versionLabel({ commit: "unknown", date: "" })).toBe("Version dev build · unknown");
  });
});
