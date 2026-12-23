import { useEffect, useState } from "react";

/**
 * P8: an in-app confirm instead of the browser's OK / Cancel box. One short line says what will
 * change, and the buttons name the action ("Replace" / "Keep", "Remove" / "Keep").
 */
export type ConfirmRequest = {
  /** What will change, in one short line. */
  line: string;
  /** The action, e.g. "Replace" or "Remove". */
  confirm: string;
  /** Leaving things as they are, e.g. "Keep" or "Cancel". */
  cancel: string;
  /** Red action button (removing something). */
  destructive?: boolean;
};
/** A notice with a single button (instead of the browser's alert). */
export type NoticeRequest = { line: string; ok?: string };

type Pending = (ConfirmRequest & { resolve: (ok: boolean) => void }) | (NoticeRequest & { resolve: () => void; notice: true });

let show: ((p: Pending) => void) | null = null;

/** Ask before a change. Resolves true for the action, false to leave things as they are. */
export function confirmAction(req: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) {
      resolve(false);
      return;
    }
    show({ ...req, resolve });
  });
}

/** Tell the user something that needs no choice. */
export function notify(req: NoticeRequest): Promise<void> {
  return new Promise((resolve) => {
    if (!show) {
      resolve();
      return;
    }
    show({ ...req, resolve, notice: true });
  });
}

/** Mounted once in the app shell. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    show = setPending;
    return () => {
      show = null;
    };
  }, []);
  if (!pending) return null;
  const close = (ok: boolean) => {
    setPending(null);
    if ("notice" in pending) pending.resolve();
    else pending.resolve(ok);
  };
  const isNotice = "notice" in pending;
  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-slate-900/40" onClick={() => close(false)} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-line"
        className="relative z-[121] w-full max-w-sm rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <p id="confirm-line" className="text-base font-semibold leading-snug text-slate-900">
          {pending.line}
        </p>
        <div className="mt-4 flex gap-2">
          {isNotice ? (
            <button type="button" onClick={() => close(true)} className="min-h-[48px] flex-1 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white">
              {pending.ok ?? "OK"}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => close(false)}
                className="min-h-[48px] flex-1 rounded-2xl border-2 border-slate-200 text-sm font-semibold text-slate-700"
              >
                {pending.cancel}
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                className={`min-h-[48px] flex-1 rounded-2xl text-sm font-semibold text-white ${pending.destructive ? "bg-red-600" : "bg-[#2563EB]"}`}
              >
                {pending.confirm}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
