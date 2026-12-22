/** The parts of `document` the busy check reads (a fake in tests). */
export type PageLike = {
  querySelector: (selector: string) => unknown;
  activeElement: { tagName?: string; isContentEditable?: boolean } | null;
};

/** An open sheet or dialog, or any form on screen (sign-in, describe a meal, search). */
const OPEN_SELECTOR = '[role="dialog"], [aria-modal="true"], form';
const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** After Update is tapped, reload by then even if the new version hasn't taken over. */
export const UPDATE_RELOAD_FALLBACK_MS = 5000;

/**
 * Something the user could lose to a reload: a sheet or form is open, they are typing,
 * or onboarding is still in progress.
 */
export function pageIsBusy(page: PageLike, onboardingComplete: boolean): boolean {
  if (!onboardingComplete) return true;
  if (page.querySelector(OPEN_SELECTOR)) return true;
  const el = page.activeElement;
  return !!el && (TYPING_TAGS.has((el.tagName ?? "").toUpperCase()) || el.isContentEditable === true);
}

/**
 * A new version takes over by itself as soon as it's downloaded (skipWaiting + clientsClaim).
 * The page then reloads onto it right away when nothing is open; otherwise the "New version
 * ready" bar offers Update, and the next return to the screen with nothing open reloads too.
 * Update shows "Updating…" over the app and reloads; if the new version hasn't taken over yet,
 * it's told to, and the page reloads anyway after UPDATE_RELOAD_FALLBACK_MS.
 */
export function createUpdateFlow(deps: {
  isBusy: () => boolean;
  reload: () => void;
  /** Show the "New version ready" bar. */
  showBar: () => void;
  /** Show "Updating…" over the app until the reload. */
  showUpdating: () => void;
  /** Ask the browser whether a new version is out. */
  check: () => void;
  /** Tell a downloaded version that is still waiting to take over now (an older worker may wait). */
  activateWaiting: () => void;
  schedule: (fn: () => void, ms: number) => void;
}) {
  let tookOver = false;
  let updating = false;
  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    deps.showUpdating();
    deps.reload();
  };
  return {
    /** The new version now runs this page's network and cache. */
    onTakeover() {
      tookOver = true;
      if (updating || !deps.isBusy()) reloadOnce();
      else deps.showBar();
    },
    /** A downloaded version is waiting instead of taking over. */
    onWaiting() {
      deps.activateWaiting();
    },
    /** The app opened or came back on screen. */
    onVisible() {
      if (tookOver && !deps.isBusy()) reloadOnce();
      else deps.check();
    },
    /** Update was tapped on the bar. */
    update() {
      if (updating || reloaded) return;
      updating = true;
      deps.showUpdating();
      if (tookOver) {
        reloadOnce();
        return;
      }
      deps.activateWaiting();
      deps.schedule(reloadOnce, UPDATE_RELOAD_FALLBACK_MS);
    },
  };
}
