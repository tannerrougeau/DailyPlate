import { ChevronLeft, ChevronRight, Settings } from "lucide-react";

function formatLongDate(d: Date) {
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

const arrow = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-200/60 disabled:text-slate-300 disabled:hover:bg-transparent";

export function TodayHeader({
  viewDate,
  onBack,
  onForward,
  onToday,
  householdChip,
  onHousehold,
  onSettings,
}: {
  viewDate: Date;
  /** D15: one day back or forward; omitted at the ends. */
  onBack?: () => void;
  onForward?: () => void;
  /** Back to today, while another day is showing. */
  onToday?: () => void;
  householdChip: string;
  onHousehold: () => void;
  onSettings: () => void;
}) {
  return (
    <header className="mb-3 pt-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="-ml-2 flex items-center gap-0.5">
            <button type="button" aria-label="Previous day" disabled={!onBack} onClick={onBack} className={arrow}>
              <ChevronLeft className="h-5 w-5" />
            </button>
            <p aria-live="polite" className="min-w-0 text-sm font-semibold text-slate-700">
              {formatLongDate(viewDate)}
            </p>
            <button type="button" aria-label="Next day" disabled={!onForward} onClick={onForward} className={arrow}>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
          {onToday ? (
            <button type="button" onClick={onToday} className="mt-1 min-h-[40px] rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white">
              Today
            </button>
          ) : (
          <button
            type="button"
            onClick={onHousehold}
            className="mt-1 inline-flex max-w-full items-center rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 shadow-sm hover:border-slate-300 hover:text-slate-900"
          >
            <span className="truncate">{householdChip}</span>
          </button>
          )}
        </div>
        {/* Regenerate today now sits under the meals; Settings is the only thing left up here. */}
        <button
          type="button"
          onClick={onSettings}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-200/60 active:bg-slate-200"
          aria-label="Settings"
        >
          <Settings className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}
