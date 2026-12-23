import { useEffect, useRef } from "react";

type CloseFn = () => void;

const stack: CloseFn[] = [];
let listenerBound = false;
let ignorePop = 0;

function onPopState() {
  if (ignorePop > 0) {
    ignorePop -= 1;
    return;
  }
  const close = stack.pop();
  close?.();
}

function ensureListener() {
  if (listenerBound) return;
  listenerBound = true;
  window.addEventListener("popstate", onPopState);
}

/** One open overlay's history entry. */
export type OverlayEntry = {
  close: CloseFn;
  closedByPop: boolean;
  /** Cleanup ran; the entry is released on the next microtask unless the overlay remounts first. */
  releasing: boolean;
};

export type OverlaySlot = { current: OverlayEntry | null };

/**
 * Open (or keep) an overlay's history entry. React StrictMode runs effects
 * mount → cleanup → mount in one commit; the second mount finds the entry
 * still "releasing" and reuses it, so no extra pushState / history.back() pair
 * is issued. (That pair raced: back() is async, so the second pushState landed
 * first and a later Back went one entry too far, blanking the page.)
 */
export function acquireOverlayEntry(slot: OverlaySlot, onClose: () => void): OverlayEntry {
  const existing = slot.current;
  if (existing && existing.releasing && !existing.closedByPop) {
    existing.releasing = false;
    return existing;
  }
  ensureListener();
  const entry: OverlayEntry = {
    closedByPop: false,
    releasing: false,
    close: () => {
      entry.closedByPop = true;
      onClose();
    },
  };
  stack.push(entry.close);
  history.pushState({ ...(history.state ?? {}), dpOverlay: true }, "");
  slot.current = entry;
  return entry;
}

/** Release on the next microtask, after any StrictMode remount has had its chance. */
export function releaseOverlayEntry(slot: OverlaySlot, entry: OverlayEntry) {
  entry.releasing = true;
  queueMicrotask(() => {
    if (!entry.releasing) return; // remounted: still open
    if (slot.current === entry) slot.current = null;
    const idx = stack.lastIndexOf(entry.close);
    if (idx >= 0) stack.splice(idx, 1);
    if (!entry.closedByPop) {
      ignorePop += 1;
      history.back();
    }
  });
}

/**
 * Push a history entry while an overlay / expanded view is open so Android /
 * browser Back closes it instead of leaving the app.
 */
export function useOverlayBack(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const slot = useRef<OverlayEntry | null>(null);

  useEffect(() => {
    if (!open) return;
    const entry = acquireOverlayEntry(slot, () => onCloseRef.current());
    return () => releaseOverlayEntry(slot, entry);
  }, [open]);
}

/** Test hook: reset module state. */
export function __resetOverlayBack() {
  stack.length = 0;
  ignorePop = 0;
  listenerBound = false;
}
