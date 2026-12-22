/**
 * What a device that hasn't been set up shows while signed in (A1): it looks at the account first,
 * so it takes the account's data instead of starting over.
 */
import type { SyncUi } from "./syncEngine";

/** After this long, stop waiting for the account and show onboarding with a note. */
export const ACCOUNT_CHECK_TIMEOUT_MS = 10_000;

export type AccountGate = "app" | "checking" | "onboarding" | "onboardingOffline";

export function accountGate(
  signedIn: boolean,
  onboardingComplete: boolean,
  ui: Pick<SyncUi, "status" | "checkedAccount">,
  timedOut: boolean,
): AccountGate {
  if (onboardingComplete) return "app";
  if (!signedIn) return "onboarding";
  if (!ui.checkedAccount) return timedOut ? "onboardingOffline" : "checking";
  return ui.status === "notSynced" ? "onboardingOffline" : "onboarding";
}

/**
 * D12: may today be planned yet? Signed in, wait for the first sync so another device's plan
 * arrives first, but never longer than ACCOUNT_CHECK_TIMEOUT_MS: offline or a stuck sync still
 * gets a plan, and A1 sorts out any difference later.
 */
export function autoPlanReady(
  signedIn: boolean,
  ui: Pick<SyncUi, "status" | "checkedAccount">,
  timedOut: boolean,
): boolean {
  if (!signedIn || timedOut) return true;
  return ui.checkedAccount && ui.status !== "syncing";
}
