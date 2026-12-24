import { CloseMessageButton } from "@/components/TodayMessage";
import { PauseQuestionsLink } from "@/components/PauseQuestionsLink";
import type { Question, QuestionAnswer } from "@/utils/questionQueue";
import { questionAction } from "@/utils/confirmWords";

/** One short question; the first button names the action (P8), then Not now / No thanks. Nothing changes without it. */
export function QuestionCard({
  question,
  onAnswer,
  onClose,
  onPaused,
}: {
  question: Question;
  onAnswer: (answer: QuestionAnswer) => void;
  /** ✕ on Today (Q7). The end of a check-in has no ✕. */
  onClose?: () => void;
  /** Called after the user pauses questions from this card. */
  onPaused?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm" role="group" aria-label="Quick question">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold text-slate-900">{question.text}</p>
        {onClose && <CloseMessageButton onClose={onClose} label="Close question" />}
      </div>
      <p className="mt-0.5 text-xs text-slate-500">{question.why}</p>
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => onAnswer("yes")}
          className="min-h-[40px] rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white"
        >
          {questionAction(question)}
        </button>
        <button
          type="button"
          onClick={() => onAnswer("not_now")}
          className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={() => onAnswer("no")}
          className="min-h-[40px] rounded-xl px-3 text-sm font-semibold text-slate-500"
        >
          No thanks
        </button>
      </div>
      <PauseQuestionsLink onPaused={onPaused} />
    </div>
  );
}
