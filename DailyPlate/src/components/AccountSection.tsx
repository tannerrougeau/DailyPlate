import { useEffect, useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import { AccountSignupSection } from "@/components/AccountSignupSection";
import { authMessage, deleteAccount, exportMyData, signOut, syncNow } from "@/sync/account";
import { useSyncUi, type SyncStatus } from "@/sync/syncEngine";
import { confirmAction, notify } from "@/components/ConfirmHost";
import { DELETE_ACCOUNT, SIGN_OUT_UNSYNCED } from "@/utils/confirmWords";

/** What sync is doing right now, or null when it's simply up to date. */
export function syncStatusText(status: SyncStatus): string | null {
  if (status === "syncing") return "Syncing…";
  if (status === "pending") return "Saving changes…";
  if (status === "nothingToSync") return "Nothing to sync yet";
  if (status === "notSynced") return "Not synced yet";
  return null;
}

/** "Last synced: 3:42 PM" on this device, with the date when it wasn't today. */
export function lastSyncedText(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "Last synced: not yet";
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (at.toDateString() === now.toDateString()) return `Last synced: ${time}`;
  return `Last synced: ${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

const secondaryButton =
  "min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-40";

/** Settings → Account. */
export function AccountSection({ onSignedOut }: { onSignedOut?: () => void }) {
  const authSession = useAppStore((s) => s.authSession);
  const status = useSyncUi((s) => s.status);
  const lastSyncedAt = useSyncUi((s) => s.lastSyncedAt);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (!authSession) {
    return (
      <div className="space-y-3">
        <AccountSignupSection />
        <button type="button" onClick={exportMyData} className={secondaryButton}>
          Export my data
        </button>
      </div>
    );
  }

  async function handleSignOut() {
    setBusy(true);
    const synced = await signOut();
    setBusy(false);
    if (!synced) await notify(SIGN_OUT_UNSYNCED);
    onSignedOut?.();
  }

  async function handleDelete() {
    setNotice(null);
    if (!(await confirmAction(DELETE_ACCOUNT))) return;
    setBusy(true);
    const result = await deleteAccount();
    setBusy(false);
    if (result === "ok") {
      onSignedOut?.();
    } else {
      setNotice(authMessage(result));
    }
  }

  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold text-slate-900">Account</h3>
      <div className="text-sm text-slate-600">
        <p>Signed in as {authSession.email}</p>
        <p>{lastSyncedText(lastSyncedAt)}</p>
        <p className={status === "notSynced" ? "font-medium text-amber-700" : undefined} role="status">
          {syncStatusText(status)}
        </p>
      </div>
      <button type="button" disabled={busy || status === "syncing"} onClick={() => void syncNow()} className={secondaryButton}>
        Sync now
      </button>
      <button type="button" onClick={exportMyData} className={secondaryButton}>
        Export my data
      </button>
      <button type="button" disabled={busy} onClick={() => void handleSignOut()} className={secondaryButton}>
        Sign out
      </button>
      <p className="text-xs text-slate-500">Signing out keeps your data on this device.</p>

      {notice && (
        <p className="text-sm text-red-700" role="alert">
          {notice}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleDelete()}
        className="w-full text-sm font-semibold text-red-700 underline-offset-2 hover:underline disabled:opacity-40"
      >
        Delete account
      </button>
    </section>
  );
}
