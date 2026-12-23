import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createScrollLock, SHEET_SELECTOR } from "@/utils/scrollLock";

/** A tiny stand-in for the page: whether a sheet is in it, the body's style, the scroll position. */
function page(scrollY = 640) {
  const style = new Map<string, string>();
  const styleObj = new Proxy({} as Record<string, string> & { removeProperty: (k: string) => void }, {
    get: (_t, k: string) => (k === "removeProperty" ? (p: string) => style.delete(p.replace(/-([a-z])/g, (_m, c) => c.toUpperCase())) : style.get(k) ?? ""),
    set: (_t, k: string, v: string) => (style.set(k, v), true),
  });
  const attrs = new Set<string>();
  const root = { style: styleObj, setAttribute: (a: string) => attrs.add(a), removeAttribute: (a: string) => attrs.delete(a) };
  let sheet = false;
  const win = { scrollY, scrolledTo: null as number | null, scrollTo(_x: number, y: number) { this.scrolledTo = y; } };
  const doc = { querySelector: (sel: string) => (sel === SHEET_SELECTOR && sheet ? {} : null), body: { style: styleObj }, documentElement: root };
  return { win, doc, style, attrs, open: (v: boolean) => (sheet = v) };
}

describe("while a sheet is open, the screen behind it doesn't move", () => {
  it("opening a sheet pins the page where it was; closing puts it back", () => {
    const p = page(640);
    const lock = createScrollLock(p.win as never, p.doc as never);
    lock.sync();
    expect(lock.isLocked()).toBe(false);
    p.open(true);
    lock.sync();
    expect(lock.isLocked()).toBe(true);
    expect(p.style.get("position")).toBe("fixed");
    expect(p.style.get("top")).toBe("-640px");
    expect(p.style.get("overflow")).toBe("hidden");
    expect(p.style.get("overscrollBehavior")).toBe("none");
    expect(p.attrs.has("data-sheet-open")).toBe(true);
    // A second sheet on top changes nothing; the page stays pinned at 640.
    lock.sync();
    expect(p.style.get("top")).toBe("-640px");
    p.open(false);
    lock.sync();
    expect(lock.isLocked()).toBe(false);
    expect(p.style.has("position")).toBe(false);
    expect(p.style.has("top")).toBe(false);
    expect(p.attrs.has("data-sheet-open")).toBe(false);
    expect(p.win.scrolledTo).toBe(640);
  });

  it("every kind of sheet counts: dialogs, confirms and modal panels", () => {
    expect(SHEET_SELECTOR).toContain('[role="dialog"]');
    expect(SHEET_SELECTOR).toContain('[role="alertdialog"]');
    expect(SHEET_SELECTOR).toContain('[aria-modal="true"]');
  });

  it("the app watches for sheets, and sheets don't pass scrolling on at their top or bottom", () => {
    const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
    expect(app).toMatch(/useEffect\(\(\) => watchSheets\(\), \[\]\)/);
    const css = readFileSync(new URL("../../index.css", import.meta.url), "utf8");
    expect(css).toMatch(/\[role="dialog"\],\s*\[role="alertdialog"\],\s*\[role="dialog"\] \.overflow-y-auto,\s*\[role="alertdialog"\] \.overflow-y-auto\s*\{\s*overscroll-behavior-y: contain;/);
    // Not on everything inside: a sideways row must still pass a vertical swipe to the sheet.
    expect(css).not.toMatch(/\[role="dialog"\] \*/);
  });
});
