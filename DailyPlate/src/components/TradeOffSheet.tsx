/** T7 / T8: a trade-off shown in plain words, with the user's choices. Nothing is blocked. */
export type TradeOffChoice = { label: string; onChoose: () => void; primary?: boolean };

export function TradeOffSheet({
  title,
  text,
  choices,
}: {
  title: string;
  text: string;
  choices: TradeOffChoice[];
}) {
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-slate-900/40" aria-hidden />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="tradeoff-title"
        className="relative z-[96] w-full max-w-lg space-y-4 rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <h2 id="tradeoff-title" className="text-lg font-bold text-slate-900">
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-slate-700">{text}</p>
        <div className="space-y-2">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={c.onChoose}
              className={
                c.primary
                  ? "min-h-[48px] w-full rounded-2xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white"
                  : "min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700"
              }
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
