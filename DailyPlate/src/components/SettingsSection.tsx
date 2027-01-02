import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Q8: one section of Settings. Closed it's one line: its name and what's set now. */
export function SettingsSection({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="border-b border-slate-100">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className="flex min-h-[56px] w-full items-center gap-2 text-left">
          <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
            <span className="text-base font-semibold text-slate-900">{title}</span> · {summary}
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h3>
      {open && (
        <div id={id} className="space-y-5 pb-5 pt-1">
          {children}
        </div>
      )}
    </section>
  );
}
