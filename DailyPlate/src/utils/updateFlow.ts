/** The parts of `document` the busy check reads (a fake in tests). */
export type PageLike = {
  querySelector: (selector: string) => unknown;
  activeElement: { tagName?: string; isContentEditable?: boolean } | null;
};

/** An open sheet or dialog, or any form on screen (sign-in, describe a meal, search). */
const OPEN_SELECTOR = '[role="dialog"], [aria-modal="true"], form';
const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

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
 * What to do with a new version once it is downloaded and waiting: reload onto it right away
 * when nothing is open, otherwise show the "New version ready" bar. The bar stays until Update
 * is tapped, but the next time the app comes back on screen with nothing open it reloads itself.
 */
export function createUpdateFlow(deps: {
  isBusy: () => boolean;
  /** Activate the waiting version and reload. */
  apply: () => void;
  /** Show the "New version ready" bar. */
  showBar: () => void;
  /** Ask the browser whether a new version is out. */
  check: () => void;
}) {
  let ready = false;
  let applied = false;
  const applyOnce = () => {
    if (applied) return;
    applied = true;
    deps.apply();
  };
  return {
    /** A new version is installed and waiting. */
    onReady() {
      ready = true;
      if (deps.isBusy()) deps.showBar();
      else applyOnce();
    },
    /** The app opened or came back on screen. */
    onVisible() {
      if (ready && !deps.isBusy()) applyOnce();
      else deps.check();
    },
    /** Update was tapped on the bar. */
    update() {
      applyOnce();
    },
    get ready() {
      return ready;
    },
  };
}
