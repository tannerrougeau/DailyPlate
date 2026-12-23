import { useAppStore } from "@/store/useAppStore";
import { createUpdateFlow, pageIsBusy } from "@/utils/updateFlow";

export const UPDATE_AVAILABLE_EVENT = "dailyplate:update-available";
export const UPDATING_EVENT = "dailyplate:updating";
const CHECK_EVERY_MS = 30 * 60 * 1000;

let flow: ReturnType<typeof createUpdateFlow> | null = null;

/**
 * Register the service worker. A new deploy takes over as soon as it's downloaded (skipWaiting +
 * clientsClaim in vite.config.ts); see createUpdateFlow for when the page reloads onto it. The
 * app checks for one each time it opens or comes back on screen, and every 30 minutes.
 */
export function registerServiceWorker() {
  // No worker in dev (the plugin builds sw.js for production only).
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  let registration: ServiceWorkerRegistration | undefined;
  // Only a change of controller after one was already in charge is an update (not a first install).
  let hadController = !!navigator.serviceWorker.controller;

  flow = createUpdateFlow({
    isBusy: () => pageIsBusy(document, useAppStore.getState().onboardingComplete === true),
    reload: () => window.location.reload(),
    showBar: () => window.dispatchEvent(new CustomEvent(UPDATE_AVAILABLE_EVENT)),
    showUpdating: () => window.dispatchEvent(new CustomEvent(UPDATING_EVENT)),
    check: () => void registration?.update().catch(() => undefined),
    // Older workers (Dec 22 builds) waited for this message; the new one takes over by itself.
    activateWaiting: () => registration?.waiting?.postMessage({ type: "SKIP_WAITING" }),
    schedule: (fn, ms) => void window.setTimeout(fn, ms),
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) flow?.onTakeover();
    hadController = true;
  });

  // Registered here rather than with the plugin's helper, which reloads by itself on a new
  // version even with a sheet open.
  void navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then((reg) => {
      registration = reg;
      const watchWaiting = (w: ServiceWorker | null) => {
        w?.addEventListener("statechange", () => {
          if (w.state === "installed" && reg.waiting === w) flow?.onWaiting();
        });
      };
      reg.addEventListener("updatefound", () => watchWaiting(reg.installing));
      if (reg.waiting) flow?.onWaiting();
      flow?.onVisible();
    })
    .catch(() => undefined);

  setInterval(() => {
    if (document.visibilityState === "visible") flow?.onVisible();
  }, CHECK_EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") flow?.onVisible();
  });
}

/** Update on the bar. */
export function reloadToNewVersion() {
  if (flow) flow.update();
  else window.location.reload();
}
