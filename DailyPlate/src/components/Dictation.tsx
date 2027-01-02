import { useEffect, useRef, useState, type RefObject } from "react";
import { Mic, Square } from "lucide-react";
import { KEYBOARD_MIC_HINT, listen, speechRecognizer, withSpoken, type Listening } from "@/utils/speech";

/** Speech-to-text into a text box (L10, Q8), after anything already typed. Nothing is added until the user says so. */
export function useDictation({ text, setText, max, busy, onMessage }: { text: string; setText: (text: string) => void; max: number; busy: boolean; onMessage: (message: string | null) => void }) {
  const [listening, setListening] = useState(false);
  const session = useRef<Listening | null>(null);
  useEffect(() => () => session.current?.cancel(), []);

  /** Typing wins over speech still arriving. */
  function cancel() {
    session.current?.cancel();
    session.current = null;
    setListening(false);
  }

  function toggle(box: HTMLElement | null) {
    if (listening) {
      session.current?.stop();
      return;
    }
    const Recognition = speechRecognizer();
    if (!Recognition || busy) return;
    session.current?.cancel();
    // The keyboard isn't needed while talking.
    box?.blur();
    onMessage(null);
    setListening(true);
    session.current = listen(Recognition, {
      text: (spoken) => setText(withSpoken(text, spoken, max)),
      end: (problem) => {
        setListening(false);
        onMessage(problem);
      },
    });
  }

  return { listening, busy, canTalk: speechRecognizer() != null, toggle, cancel };
}
export type Dictation = ReturnType<typeof useDictation>;

/** Talk instead of typing. Not shown where the browser has no speech-to-text; MicHint is. */
export function MicButton({ mic, box }: { mic: Dictation; box: RefObject<HTMLElement | null> }) {
  if (!mic.canTalk) return null;
  const Icon = mic.listening ? Square : Mic;
  return (
    <button
      type="button"
      onClick={() => mic.toggle(box.current)}
      disabled={mic.busy}
      aria-label={mic.listening ? "Stop listening" : "Speak"}
      aria-pressed={mic.listening}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border disabled:opacity-40 ${
        mic.listening ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-600"
      }`}
    >
      <Icon className="h-5 w-5" aria-hidden />
    </button>
  );
}

export function MicHint({ mic }: { mic: Dictation }) {
  if (mic.canTalk) return null;
  return <p className="mt-1 text-xs text-slate-500">{KEYBOARD_MIC_HINT}</p>;
}
