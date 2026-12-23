import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetOverlayBack,
  acquireOverlayEntry,
  releaseOverlayEntry,
  type OverlaySlot,
} from "@/hooks/useOverlayBack";

/** Browser-like history: back() is async (a task later), pushState is sync and drops forward entries. */
function fakeBrowser() {
  const entries: unknown[] = ["app"];
  let index = 0;
  let popListener: (() => void) | null = null;
  const pendingBacks: number[] = [];
  const history = {
    get state() {
      return entries[index];
    },
    pushState(state: unknown) {
      entries.splice(index + 1);
      entries.push(state);
      index += 1;
    },
    back() {
      pendingBacks.push(1);
    },
  };
  const window = {
    addEventListener: (_: string, fn: () => void) => (popListener = fn),
  };
  /** Run queued back() traversals, like the browser does on a later task. */
  const runBacks = () => {
    while (pendingBacks.shift()) {
      index -= 1;
      popListener?.();
    }
  };
  return { history, window, entries, runBacks, index: () => index };
}

const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(r));

describe("Menus and Back under React StrictMode", () => {
  let b: ReturnType<typeof fakeBrowser>;
  beforeEach(() => {
    __resetOverlayBack();
    b = fakeBrowser();
    vi.stubGlobal("history", b.history);
    vi.stubGlobal("window", b.window);
  });
  afterEach(() => vi.unstubAllGlobals());

  /** StrictMode in dev: mount, cleanup, mount again in one commit. */
  function strictMount(slot: OverlaySlot, onClose: () => void) {
    const first = acquireOverlayEntry(slot, onClose);
    releaseOverlayEntry(slot, first);
    return acquireOverlayEntry(slot, onClose);
  }

  it("the double mount pushes one history entry and doesn't go back", async () => {
    const slot: OverlaySlot = { current: null };
    strictMount(slot, () => {});
    await flushMicrotasks();
    b.runBacks();
    expect(b.entries).toHaveLength(2);
    expect(b.index()).toBe(1);
  });

  it("closing the menu returns to the app's own entry, never past it", async () => {
    const slot: OverlaySlot = { current: null };
    const onClose = vi.fn();
    const entry = strictMount(slot, onClose);
    await flushMicrotasks();
    // Choose an action: the menu closes itself.
    releaseOverlayEntry(slot, entry);
    await flushMicrotasks();
    b.runBacks();
    expect(b.index()).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
    // Open and close it again several times: history stays balanced.
    for (let i = 0; i < 3; i++) {
      const e = strictMount(slot, onClose);
      await flushMicrotasks();
      releaseOverlayEntry(slot, e);
      await flushMicrotasks();
      b.runBacks();
    }
    expect(b.index()).toBe(0);
  });

  it("the Back button closes the open menu exactly once", async () => {
    const slot: OverlaySlot = { current: null };
    const onClose = vi.fn();
    const entry = strictMount(slot, onClose);
    await flushMicrotasks();
    b.history.back();
    b.runBacks();
    expect(onClose).toHaveBeenCalledOnce();
    // The component then unmounts; no second back().
    releaseOverlayEntry(slot, entry);
    await flushMicrotasks();
    b.runBacks();
    expect(b.index()).toBe(0);
  });

  it("without StrictMode it still pushes on open and goes back on close", async () => {
    const slot: OverlaySlot = { current: null };
    const entry = acquireOverlayEntry(slot, () => {});
    expect(b.index()).toBe(1);
    releaseOverlayEntry(slot, entry);
    await flushMicrotasks();
    b.runBacks();
    expect(b.index()).toBe(0);
  });
});
