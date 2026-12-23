/**
 * While any sheet is open, the screen behind it doesn't move: the page is pinned in place
 * (position: fixed at its scroll position, which also works on iOS Safari, where
 * overflow: hidden on the body doesn't stop touch scrolling) and put back when the last sheet
 * closes. Sheets themselves use overscroll-behavior: contain (index.css), so reaching their
 * top or bottom doesn't pass the swipe on.
 */
export const SHEET_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

type Win = Pick<Window, "scrollY" | "scrollTo">;
type Doc = Pick<Document, "querySelector" | "body" | "documentElement">;

const LOCKED_STYLE = { position: "fixed", left: "0", right: "0", width: "100%", overflow: "hidden" } as const;

export function createScrollLock(win: Win, doc: Doc) {
  let locked = false;
  let y = 0;
  const lock = () => {
    if (locked) return;
    locked = true;
    y = win.scrollY;
    Object.assign(doc.body.style, LOCKED_STYLE, { top: `-${y}px` });
    doc.documentElement.style.overscrollBehavior = "none";
    doc.documentElement.setAttribute("data-sheet-open", "");
  };
  const unlock = () => {
    if (!locked) return;
    locked = false;
    for (const k of [...Object.keys(LOCKED_STYLE), "top"]) doc.body.style.removeProperty(k);
    doc.documentElement.style.removeProperty("overscroll-behavior");
    doc.documentElement.removeAttribute("data-sheet-open");
    win.scrollTo(0, y);
  };
  /** Lock while a sheet is in the page, unlock when none is. */
  const sync = () => (doc.querySelector(SHEET_SELECTOR) ? lock() : unlock());
  return { sync, unlock, isLocked: () => locked };
}

/** Starts watching the page; returns a function that stops and unlocks. */
export function watchSheets(win: Window = window, doc: Document = document): () => void {
  const lock = createScrollLock(win, doc);
  lock.sync();
  const observer = new MutationObserver(() => lock.sync());
  observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "aria-modal"] });
  return () => {
    observer.disconnect();
    lock.unlock();
  };
}
