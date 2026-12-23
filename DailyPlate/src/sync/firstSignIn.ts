/**
 * First sign-in on a device (item 48 §4): what to do with this device's data and the account's.
 *   - Neither has data           → link and keep syncing ("merge")
 *   - Only this device has data  → upload it ("upload")
 *   - Only the account has data  → download it ("download")
 *   - Both, and they're the same → link ("merge")
 *   - Both, and they differ      → ask which to keep ("ask")
 */
import { fingerprint, hasAccountData } from "./syncDoc";

export type FirstSignInAction = "merge" | "upload" | "download" | "ask";

export function decideFirstSignIn(
  local: Record<string, unknown>,
  remote: Record<string, unknown> | null,
): FirstSignInAction {
  const localHas = hasAccountData(local);
  const remoteHas = remote != null && hasAccountData(remote);
  if (!localHas && !remoteHas) return "merge";
  if (localHas && !remoteHas) return "upload";
  if (!localHas && remoteHas) return "download";
  return sameValues(local, remote!) ? "merge" : "ask";
}

function sameValues(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => k in b && fingerprint(a[k]) === fingerprint(b[k]));
}
