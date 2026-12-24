import type { ReactNode } from "react";
import { X } from "lucide-react";

export function CloseMessageButton({ onClose, label = "Close message" }: { onClose: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      className="-my-1 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}

/** Q7: a message at the top of Today: one short line, sometimes one action, and ✕. */
export function TodayMessage({
  children,
  action,
  onClose,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-[13px] leading-snug text-slate-600"
    >
      <p className="min-w-0 flex-1">
        {children}
        {action && (
          <>
            {" "}
            <button
              type="button"
              onClick={action.onClick}
              className="font-semibold text-[#2563EB] underline-offset-2 hover:underline"
            >
              {action.label}
            </button>
          </>
        )}
      </p>
      <CloseMessageButton onClose={onClose} />
    </div>
  );
}
