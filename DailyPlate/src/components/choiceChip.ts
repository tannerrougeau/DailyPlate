/** A small choice chip's classes (selected or not). Kept free of the store so onboarding can use it. */
export const choiceChip = (on: boolean) =>
  `min-h-[36px] rounded-xl border px-3 text-sm font-semibold ${
    on ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"
  }`;
