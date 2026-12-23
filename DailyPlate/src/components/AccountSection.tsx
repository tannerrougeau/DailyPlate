import { useEffect, useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import { AccountSignupSection } from "@/components/AccountSignupSection";
import { authMessage, deleteAccount, exportMyData, signOut, syncNow } from "@/sync/account";
import { useSyncUi, type SyncStatus } from "@/sync/syncEngine";
import { confirmAction, notify } from "@/components/ConfirmHost";
import { DELETE_ACCOUNT, SIGN_OUT_UNSYNCED } from "@/utils/confirmWords";

export function syncStatusText(status: SyncStatus, lastSyncedAt: string | null, now: Date = new Date()): string {
  if (status === "syncing") return "Syncing…";
  if (status === "pending") return "Saving changes…";
  if (status === "nothingToSync") return "Nothing to sync yet";
  if (status === "notSynced" || !lastSyncedAt) return "Not synced yet";
  return `Last synced ${timeAgo(lastSyncedAt, now)}`;
}

function timeAgo(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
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
        <p className={status === "notSynced" ? "font-medium text-amber-700" : undefined} role="status">
          {syncStatusText(status, lastSyncedAt)}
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
