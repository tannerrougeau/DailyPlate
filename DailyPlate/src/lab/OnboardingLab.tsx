import { useState } from "react";
import { OnboardingFlow } from "@/onboarding/OnboardingFlow";
import type { OnboardingResult, OnboardingStart } from "@/onboarding/onboardingResult";
import { labSummary, labSummaryText } from "@/lab/labSummary";

/**
 * Onboarding lab: the real onboarding on a throwaway profile. Everything stays in this page's
 * memory: nothing is written to the browser, nothing syncs, and reloading starts fresh.
 */
export function OnboardingLab() {
  const [run, setRun] = useState(0);
  const [start, setStart] = useState<OnboardingStart | undefined>(undefined);
  const [last, setLast] = useState<OnboardingResult | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [copied, setCopied] = useState(false);

  function startOver() {
    setStart(undefined);
    setLast(null);
    setShowSummary(false);
    setRun((n) => n + 1);
  }
  function toSummary(r: OnboardingResult) {
    setLast(r);
    setShowSummary(true);
    setCopied(false);
    window.scrollTo(0, 0);
  }
  function change(to: OnboardingStart) {
    setStart(to);
    setShowSummary(false);
    setRun((n) => n + 1);
    window.scrollTo(0, 0);
  }
  async function copy() {
    if (!last) return;
    const text = labSummaryText(last);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers: select a temporary text area and copy.
      const t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
  }

  return (
    <div className="min-h-dvh bg-[#f5f5f4]">
      <header className="sticky top-0 z-10 border-b border-amber-200 bg-amber-50 px-4 py-2">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <p className="text-sm font-semibold text-amber-900">
            Onboarding lab <span className="font-normal">· throwaway profile, nothing is saved</span>
          </p>
          <button
            type="button"
            onClick={startOver}
            className="min-h-[36px] shrink-0 rounded-xl border-2 border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900"
          >
            Start over
          </button>
        </div>
      </header>

      {showSummary && last ? (
        <main className="mx-auto max-w-lg space-y-5 px-4 py-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-slate-900">Lab summary</h1>
            <button
              type="button"
              onClick={copy}
              className="min-h-[40px] rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white"
            >
              {copied ? "Copied" : "Copy summary"}
            </button>
          </div>
          {labSummary(last).map((section) => (
            <section key={section.title} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <h2 className="mb-2 text-base font-bold text-slate-900">{section.title}</h2>
              <ul className="space-y-2">
                {section.lines.map((line) => (
                  <li key={line.label} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-800">{line.label}</span>
                      <span className="block break-words text-slate-600">{line.text}</span>
                    </span>
                    {line.change && (
                      <button
                        type="button"
                        onClick={() => change(line.change!)}
                        className="shrink-0 text-sm font-semibold text-[#2563EB]"
                      >
                        Change
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </main>
      ) : (
        <OnboardingFlow key={run} start={start} onFinish={toSummary} onLabSnapshot={last ? toSummary : undefined} />
      )}
    </div>
  );
}
