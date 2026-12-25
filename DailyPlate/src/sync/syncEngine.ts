/**
 * Local-first sync. The app always reads and writes the local store; while signed in, this engine
 * stamps what changed, merges with the account's copy (merge.ts) and saves it back. Any failure
 * (offline, timeout, paused server) leaves local data alone and shows "Not synced yet".
 */
import { create } from "zustand";
import type { AppState, useAppStore } from "@/store/useAppStore";
import { buildExport, exportFileName } from "./exportData";
import { decideFirstSignIn } from "./firstSignIn";
import {
  baseFromDoc,
  emptyMeta,
  localDoc,
  mergeDocs,
  metaFromDoc,
  stampAll,
  stampChanges,
  upgradeFingerprints,
  type BaseDoc,
  type SyncMeta,
} from "./merge";
import type { RemoteRow, RemoteStore } from "./supabase";
import {
  FINGERPRINT_VERSION,
  fingerprint,
  fromUnits,
  hasAccountData,
  lastChangedAt,
  liveValues,
  summarize,
  toUnits,
  type DataSummary,
  type SyncDoc,
} from "./syncDoc";

/** nothingToSync: signed in, but neither this device nor the account has data yet (A1): not linked. */
export type SyncStatus = "off" | "pending" | "syncing" | "synced" | "notSynced" | "nothingToSync";

export type SyncUi = {
  status: SyncStatus;
  lastSyncedAt: string | null;
  /** The first look at the account since signing in has finished (whatever the outcome). */
  checkedAccount: boolean;
  /** Set when both this device and the account have different data: the user picks one. */
  choice: { local: DataSummary; remote: DataSummary } | null;
  /** Opened from a password reset link: show "Set a new password". */
  recovering: boolean;
};

export const useSyncUi = create<SyncUi>(() => ({
  status: "off",
  lastSyncedAt: null,
  checkedAccount: false,
  choice: null,
  recovering: false,
}));

type AppStoreApi = Pick<typeof useAppStore, "getState" | "setState" | "subscribe" | "getInitialState">;

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type SyncEngineDeps = {
  store: AppStoreApi;
  remote: RemoteStore;
  storage: KeyValueStorage;
  now?: () => Date;
  download?: (fileName: string, data: unknown) => void;
  /** Data from an old on-device account (before item 48), used once if this device is empty. */
  legacyStateFor?: (email: string) => Partial<AppState> | null;
  /** Debounce before saving after a change (ms). */
  debounceMs?: number;
  /** Give up on one request after this long (ms), so a stuck one can't block later syncs. */
  requestTimeoutMs?: number;
};

export const META_KEY = "dailyplate-sync-meta";
/** The copy this device and the account last agreed on (merge.ts BaseDoc). */
export const BASE_KEY = "dailyplate-sync-base";
const MAX_ATTEMPTS = 3;
const RETRY_MIN_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;
const RETRY_MAX_MS = 5 * 60_000;

export type SyncEngine = ReturnType<typeof createSyncEngine>;

export function createSyncEngine(deps: SyncEngineDeps) {
  const { store, storage } = deps;
  const requestTimeoutMs = deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  /** A laptop waking from sleep can leave a request that never answers. */
  function limited<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Sync request timed out")), requestTimeoutMs);
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
  }
  const remote: RemoteStore = {
    fetch: (userId) => limited(deps.remote.fetch(userId)),
    insert: (userId, doc) => limited(deps.remote.insert(userId, doc)),
    update: (userId, doc, revision) => limited(deps.remote.update(userId, doc, revision)),
  };
  const now = deps.now ?? (() => new Date());
  const debounceMs = deps.debounceMs ?? 3000;

  let user: { id: string; email: string } | null = null;
  let running: Promise<void> | null = null;
  let rerun = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = RETRY_MIN_MS;
  let pendingChoice: { userId: string; row: RemoteRow } | null = null;
  let applying = false;

  function loadMeta(): SyncMeta {
    try {
      const raw = storage.getItem(META_KEY);
      if (!raw) return emptyMeta();
      const parsed = JSON.parse(raw) as SyncMeta;
      return { ...emptyMeta(), ...parsed, units: parsed.units ?? {}, fp: parsed.fp ?? 1 };
    } catch {
      return emptyMeta();
    }
  }
  function saveMeta(meta: SyncMeta) {
    storage.setItem(META_KEY, JSON.stringify(meta));
  }
  /**
   * The base is a convenience: if storage is full, drop it (merges then use the later-edit rule)
   * rather than fail the sync or take space the app's own data needs.
   */
  function saveBase(doc: SyncDoc) {
    try {
      storage.setItem(BASE_KEY, JSON.stringify(baseFromDoc(doc, store.getState().todayDateKey)));
    } catch {
      clearBase();
    }
  }
  function clearBase() {
    try {
      storage.removeItem(BASE_KEY);
    } catch {
      // Nothing more to do: without a base the later-edit rule applies.
    }
  }
  function loadBase(): BaseDoc | null {
    try {
      const parsed = JSON.parse(storage.getItem(BASE_KEY) ?? "null") as BaseDoc | null;
      return parsed?.units ? parsed : null;
    } catch {
      return null;
    }
  }

  const values = () => toUnits(store.getState());

  /** Once per device after the item 73 update (see upgradeFingerprints). */
  function upgradeNotes() {
    const meta = loadMeta();
    if (meta.fp === FINGERPRINT_VERSION) return;
    const next = upgradeFingerprints(values(), meta, loadBase());
    try {
      if (next.base) storage.setItem(BASE_KEY, JSON.stringify(next.base));
    } catch {
      clearBase();
    }
    saveMeta(next.meta);
  }

  /** Note the time of every change (also while offline), so merges compare real edit times. */
  function stamp(): boolean {
    const meta = loadMeta();
    const result = stampChanges(values(), meta, now().toISOString());
    if (result.changed) saveMeta(result.meta);
    return result.changed;
  }

  function applyDoc(doc: SyncDoc) {
    const s = store.getState();
    const defaults = store.getInitialState();
    const patch = fromUnits(liveValues(doc), { ...defaults, todayDateKey: s.todayDateKey }, s.todayDateKey, s);
    applying = true;
    try {
      store.setState(patch);
      store.getState().normalizeProfileDefaults();
    } finally {
      applying = false;
    }
  }

  function setUi(partial: Partial<SyncUi>) {
    useSyncUi.setState(partial);
  }

  function scheduleRetry() {
    if (retryTimer || !user) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void syncNow();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
  }

  /** Saved at `revision`: both sides now hold `doc`, which becomes the base for the next merge. */
  function finished(meta: SyncMeta, revision: number, doc: SyncDoc) {
    const at = now().toISOString();
    clearBase(); // never leave a base from an older revision next to the new one
    saveMeta({ ...meta, revision, lastSyncedAt: at });
    saveBase(doc);
    retryDelay = RETRY_MIN_MS;
    setUi({ status: "synced", lastSyncedAt: at });
  }

  /** This device's data replaces the account's (upload, or "Keep this device's"). */
  async function replaceRemote(userId: string, row: RemoteRow | null): Promise<boolean> {
    const vals = values();
    const units = stampAll(vals, now().toISOString(), row ? Object.keys(row.doc.units) : []);
    const doc = localDoc(vals, units);
    const res = row ? await remote.update(userId, doc, row.revision) : await remote.insert(userId, doc);
    if (res === "conflict") return false;
    finished({ ...loadMeta(), linkedUserId: userId, units }, res.revision, doc);
    return true;
  }

  /** The account's data replaces this device's (download, or "Keep the account's"). */
  function takeRemote(userId: string, row: RemoteRow) {
    applyDoc(row.doc);
    finished({ ...loadMeta(), linkedUserId: userId, units: metaFromDoc(row.doc) }, row.revision, row.doc);
    // Normalizing may have filled in newer defaults; those go up on the next round.
    if (stamp()) queueSync();
  }

  async function firstLink(userId: string, email: string, row: RemoteRow | null): Promise<boolean> {
    let local = values();
    const remoteValues = row ? liveValues(row.doc) : null;
    let action = decideFirstSignIn(local, remoteValues);
    if (action === "download" || action === "merge") {
      // An account saved on this device before accounts synced: use it as this device's data once.
      const legacy = deps.legacyStateFor?.(email);
      if (legacy) {
        applying = true;
        try {
          store.setState(legacy);
          store.getState().normalizeProfileDefaults();
        } finally {
          applying = false;
        }
        local = values();
        action = decideFirstSignIn(local, remoteValues);
      }
    }
    if (action === "ask") {
      pendingChoice = { userId, row: row! };
      const meta = loadMeta();
      const localLast = Object.values(meta.units).reduce<string | null>((m, u) => (!m || u.at > m ? u.at : m), null);
      setUi({
        status: "notSynced",
        choice: {
          local: summarize(local, localLast),
          remote: summarize(remoteValues!, lastChangedAt(row!.doc)),
        },
      });
      return true;
    }
    if (action === "download") {
      takeRemote(userId, row!);
      return true;
    }
    if (action === "upload") return replaceRemote(userId, row);
    if (!hasAccountData(local)) {
      // A1: nothing here to keep, so don't link and don't write. Once this device has data, or the
      // account does, the next round uploads, downloads or asks.
      setUi({ status: "nothingToSync" });
      return true;
    }
    // merge: link, keeping this device's change times, and fall through to a normal merge.
    saveMeta({ ...loadMeta(), linkedUserId: userId });
    return mergeAndSave(userId, row);
  }

  async function mergeAndSave(userId: string, firstRow: RemoteRow | null): Promise<boolean> {
    let row = firstRow;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      stamp();
      let meta = loadMeta();
      const before = values();
      const { doc, localChanged, remoteChanged } = mergeDocs(
        localDoc(before, meta.units),
        row?.doc ?? null,
        now(),
        loadBase(),
      );
      if (localChanged) {
        // Something changed on this device while we were waiting: start over with it.
        if (fingerprint(values()) !== fingerprint(before)) continue;
        applyDoc(doc);
        meta = { ...meta, units: metaFromDoc(doc) };
        saveMeta(meta);
      }
      if (!remoteChanged && row) {
        finished(meta, row.revision, doc);
        if (stamp()) queueSync();
        return true;
      }
      const res = row ? await remote.update(userId, doc, row.revision) : await remote.insert(userId, doc);
      if (res === "conflict") {
        row = await remote.fetch(userId);
        continue;
      }
      finished(meta, res.revision, doc);
      if (stamp()) queueSync();
      return true;
    }
    return false;
  }

  async function runOnce() {
    if (!user) return;
    if (pendingChoice) return; // waiting for the user to pick
    const { id, email } = user;
    setUi({ status: "syncing" });
    try {
      stamp();
      const row = await remote.fetch(id);
      if (user?.id !== id) return;
      const meta = loadMeta();
      const ok = meta.linkedUserId === id ? await mergeAndSave(id, row) : await firstLink(id, email, row);
      if (!ok) throw new Error("Too many conflicting saves");
    } catch {
      if (user?.id === id) {
        setUi({ status: "notSynced" });
        scheduleRetry();
      }
    } finally {
      if (user?.id === id && !useSyncUi.getState().checkedAccount) setUi({ checkedAccount: true });
    }
  }

  /** Run a sync now (one at a time; a request during a run starts one more after it). */
  function syncNow(): Promise<void> {
    if (!user) return Promise.resolve();
    if (running) {
      rerun = true;
      return running;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    running = runOnce().finally(() => {
      running = null;
      if (rerun) {
        rerun = false;
        return syncNow(); // whoever asked during the run also waits for the newer one
      }
    });
    return running;
  }

  function queueSync() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void syncNow();
    }, debounceMs);
  }

  const unsubscribe = store.subscribe(() => {
    if (applying || !user || pendingChoice) return;
    if (loadMeta().linkedUserId !== user.id) {
      // Not linked yet (nothing to sync, or the first look failed). Once this device has data,
      // look again: the first sign-in decision uploads it, or asks if the account has data too.
      if (hasAccountData(values())) queueSync();
      return;
    }
    if (useSyncUi.getState().status !== "syncing") setUi({ status: "pending" });
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      stamp();
      void syncNow();
    }, debounceMs);
  });

  return {
    /** Signed in (or the app opened with a saved session). */
    start(userId: string, email: string) {
      const sameUser = user?.id === userId;
      user = { id: userId, email };
      upgradeNotes();
      const meta = loadMeta();
      setUi({
        status: "pending",
        lastSyncedAt: meta.linkedUserId === userId ? meta.lastSyncedAt : null,
        ...(sameUser ? {} : { checkedAccount: false }),
      });
      return syncNow();
    },
    syncNow,
    /** Pick which copy to keep after "Which data do you want to keep?". */
    async resolveChoice(keep: "device" | "account"): Promise<boolean> {
      if (!pendingChoice) return false;
      const { userId, row } = pendingChoice;
      const download = deps.download;
      // Save the side that is about to be replaced, so nothing is lost by mistake.
      if (keep === "device") {
        const accountState = fromUnits(liveValues(row.doc), { ...store.getInitialState() }, store.getState().todayDateKey);
        download?.(exportFileName("account", now()), buildExport(accountState, "account", now()));
      } else {
        download?.(exportFileName("this-device", now()), buildExport(store.getState(), "this-device", now()));
      }
      pendingChoice = null;
      setUi({ choice: null, status: "syncing" });
      try {
        if (keep === "account") {
          takeRemote(userId, row);
          return true;
        }
        const latest = await remote.fetch(userId);
        const ok = await replaceRemote(userId, latest);
        if (!ok) throw new Error("conflict");
        return true;
      } catch {
        setUi({ status: "notSynced" });
        // Not linked yet: the next attempt asks again only if the data still differs.
        scheduleRetry();
        return false;
      }
    },
    /** "Cancel" on the choice: nothing changes on either side. */
    cancelChoice() {
      pendingChoice = null;
      setUi({ choice: null });
    },
    /**
     * Before signing out: try one last save. Returns false if changes may not have reached the account.
     * Local data always stays.
     */
    async flushBeforeSignOut(timeoutMs = 5000): Promise<boolean> {
      if (!user || pendingChoice || loadMeta().linkedUserId !== user.id) return true;
      stamp();
      const attempt = syncNow().then(() => useSyncUi.getState().status === "synced");
      const timeout = new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs));
      return Promise.race([attempt, timeout]);
    },
    /** Signed out or account deleted: keep the data, drop the link to the account. */
    stop() {
      user = null;
      pendingChoice = null;
      for (const t of [debounceTimer, retryTimer]) if (t) clearTimeout(t);
      debounceTimer = null;
      retryTimer = null;
      retryDelay = RETRY_MIN_MS;
      const meta = loadMeta();
      saveMeta({ ...meta, linkedUserId: null, revision: null, lastSyncedAt: null });
      clearBase();
      setUi({ status: "off", lastSyncedAt: null, checkedAccount: false, choice: null });
    },
    /** The app is going to the background: save a change now instead of after the usual pause. */
    flush() {
      if (!user || pendingChoice || !debounceTimer) return;
      clearTimeout(debounceTimer);
      debounceTimer = null;
      if (loadMeta().linkedUserId === user.id) stamp();
      void syncNow();
    },
    /** Connection came back or the app returned to the foreground. */
    wake() {
      if (user && !pendingChoice) void syncNow();
    },
    dispose() {
      unsubscribe();
      for (const t of [debounceTimer, retryTimer]) if (t) clearTimeout(t);
    },
  };
}
