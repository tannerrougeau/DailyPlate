import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { reloadToNewVersion, UPDATE_AVAILABLE_EVENT, UPDATING_EVENT } from "@/utils/swUpdate";

/**
 * "New version ready" with Update, shown when a new version took over while a sheet or form was
 * open. While the page reloads onto it, "Updating…" shows over the app (never a blank screen).
 */
export function UpdateBanner() {
  const [state, setState] = useState<"none" | "ready" | "updating">("none");
  // Closed for this visit; the next start loads the new version anyway.
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const ready = () => setState((s) => (s === "updating" ? s : "ready"));
    const updating = () => setState("updating");
    window.addEventListener(UPDATE_AVAILABLE_EVENT, ready);
    window.addEventListener(UPDATING_EVENT, updating);
    return () => {
      window.removeEventListener(UPDATE_AVAILABLE_EVENT, ready);
      window.removeEventListener(UPDATING_EVENT, updating);
    };
  }, []);
  if (state === "none" || (state === "ready" && closed)) return null;
  if (state === "updating") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-[140] flex items-start justify-center bg-white/40 px-4 pt-3 backdrop-blur-[1px] lg:pl-60"
      >
        <div className="rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xl">Updating…</div>
      </div>
    );
  }
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[130] flex justify-center px-4 pt-3 lg:pl-60">
      <div className="flex items-center gap-3 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-xl">
        <span>New version ready</span>
        <button type="button" onClick={reloadToNewVersion} className="font-bold text-emerald-300">
          Update
        </button>
        <button type="button" onClick={() => setClosed(true)} aria-label="Close message" className="-my-1 -mr-2 flex h-9 w-9 items-center justify-center text-slate-300">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
