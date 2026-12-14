/**
 * Accounts before item 48 lived only on the device: localStorage "dailyplate-accounts" held an
 * email, an unsalted password hash and a copy of the data. On startup the password hashes are
 * removed; the copy is used once, if this device is empty when that email signs in, and then deleted.
 */
import type { AppState } from "@/store/useAppStore";
import type { SavedAccountState } from "@/auth/types";

export const LEGACY_ACCOUNTS_KEY = "dailyplate-accounts";

type LegacyRecord = { email: string; savedAt?: string; state: SavedAccountState; passwordHash?: string };
type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function readAll(storage: KeyValueStorage): Record<string, LegacyRecord> {
  try {
    const raw = storage.getItem(LEGACY_ACCOUNTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, LegacyRecord>) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** Remove the stored password hashes (they were never safe to keep). */
export function stripLegacyPasswords(storage: KeyValueStorage): void {
  const all = readAll(storage);
  const keys = Object.keys(all);
  if (keys.length === 0) return;
  if (!keys.some((k) => all[k].passwordHash != null)) return;
  for (const k of keys) delete all[k].passwordHash;
  storage.setItem(LEGACY_ACCOUNTS_KEY, JSON.stringify(all));
}

/** The old on-device copy for this email, as a store patch; it is deleted once read. */
export function takeLegacyState(email: string, storage: KeyValueStorage): Partial<AppState> | null {
  const all = readAll(storage);
  const key = email.trim().toLowerCase();
  const record = all[key];
  if (!record?.state) return null;
  delete all[key];
  if (Object.keys(all).length === 0) storage.removeItem(LEGACY_ACCOUNTS_KEY);
  else storage.setItem(LEGACY_ACCOUNTS_KEY, JSON.stringify(all));
  return savedStateToPatch(record.state);
}

export function savedStateToPatch(state: SavedAccountState): Partial<AppState> {
  return {
    onboardingComplete: state.onboardingComplete,
    userProfile: state.userProfile,
    targets: state.targets,
    plannedMeals: state.plannedMeals,
    dailyPlans: state.dailyPlans,
    lockedDays: state.lockedDays,
    lockedMeals: state.lockedMeals,
    grocerySelectedDateKeys: state.grocerySelectedDateKeys,
    groceryCheckedKeys: state.groceryCheckedKeys,
    groceryOwnedKeys: state.groceryOwnedKeys ?? [],
    pantryCheckedKeys: state.pantryCheckedKeys ?? [],
    userRecipes: state.userRecipes ?? [],
    todayHouseholdOverride: state.todayHouseholdOverride ?? null,
    lastBeverageBySlot: state.lastBeverageBySlot ?? {},
    snackLogs: state.snackLogs ?? {},
    savedSnacks: state.savedSnacks ?? [],
    swapLog: state.swapLog ?? [],
    slotSourceOverrides: state.slotSourceOverrides ?? {},
    displayPrefs: state.displayPrefs ?? null,
    checkpoints: state.checkpoints ?? [],
    myFoods: state.myFoods ?? [],
    dismissedUsageNotes: state.dismissedUsageNotes,
    favoriteIds: state.favoriteIds,
    dislikedIds: state.dislikedIds,
    profileAnchoredAt: state.profileAnchoredAt,
    tdeeFeedbackHistory: state.tdeeFeedbackHistory,
    lastFeedbackSubmittedAt: state.lastFeedbackSubmittedAt,
    lastFeedbackPromptDismissedAt: state.lastFeedbackPromptDismissedAt,
    adaptiveTdeeEstimate: state.adaptiveTdeeEstimate,
  };
}
