import { registerSW } from "virtual:pwa-register";
import { useAppStore } from "@/store/useAppStore";
import { createUpdateFlow, pageIsBusy } from "@/utils/updateFlow";

export const UPDATE_AVAILABLE_EVENT = "dailyplate:update-available";
const CHECK_EVERY_MS = 30 * 60 * 1000;
/** If activating the new version hasn't reloaded the page by then, reload anyway. */
const RELOAD_FALLBACK_MS = 3000;

let flow: ReturnType<typeof createUpdateFlow> | null = null;

/**
 * Register the service worker. A new deploy downloads in the background and waits (it doesn't
 * take over on its own). The app checks for one each time it opens or comes back on screen, and
 * every 30 minutes. When one is ready: with no sheet or form open it reloads onto it right away;
 * otherwise a "New version ready" bar offers Update.
 */
export function registerServiceWorker() {
  let registration: ServiceWorkerRegistration | undefined;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      flow?.onReady();
    },
    onRegisteredSW(_url, reg) {
      registration = reg;
      flow?.onVisible();
    },
  });

  flow = createUpdateFlow({
    isBusy: () => pageIsBusy(document, useAppStore.getState().onboardingComplete === true),
    apply: () => {
      void updateSW(true);
      setTimeout(() => window.location.reload(), RELOAD_FALLBACK_MS);
    },
    showBar: () => window.dispatchEvent(new CustomEvent(UPDATE_AVAILABLE_EVENT)),
    check: () => void registration?.update().catch(() => undefined),
  });

  setInterval(() => {
    if (document.visibilityState === "visible") flow?.onVisible();
  }, CHECK_EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") flow?.onVisible();
  });
  return updateSW;
}

/** Update on the bar: activate the waiting version and reload onto it. */
export function reloadToNewVersion() {
  if (flow) flow.update();
  else window.location.reload();
}
