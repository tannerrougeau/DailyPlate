/**
 * Speaking in "Describe it" (L10): the browser's own speech-to-text fills the box. DailyPlate never gets or
 * sends the sound, only the text, which the user checks before adding.
 */
export const KEYBOARD_MIC_HINT = "Tap the mic on your keyboard to talk";
export const NO_SPEECH_MESSAGE = "Didn't hear anything. Tap the mic and try again.";

type SpeechResults = ArrayLike<ArrayLike<{ transcript: string }>>;
/** The part of the browser's SpeechRecognition used here (TypeScript has no types for it). */
export type Recognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: SpeechResults }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognizerClass = new () => Recognizer;

/** The browser's speech-to-text, or null where there is none. */
export function speechRecognizer(from: unknown = globalThis): RecognizerClass | null {
  const w = from as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** What was already in the box, then what was said, within the box's limit. */
export function withSpoken(before: string, spoken: string, max: number): string {
  const said = spoken.replace(/\s+/g, " ").trim();
  const kept = before.trimEnd();
  if (!said) return before;
  return `${kept}${kept ? (/[,.;]$/.test(kept) ? " " : ", ") : ""}${said}`.slice(0, max);
}

export type Listening = {
  /** Finish: the last words still arrive. */
  stop: () => void;
  /** Stop now and ignore anything still to come, so it can't undo the user's edits. */
  cancel: () => void;
};

/** Listen once, until a pause. onEnd comes exactly once, with a message when it didn't work, unless cancelled. */
export function listen(
  Recognition: RecognizerClass,
  on: { text: (spoken: string) => void; end: (message: string | null) => void },
): Listening {
  const r = new Recognition();
  let open = true;
  const end = (message: string | null) => {
    if (!open) return;
    open = false;
    on.end(message);
  };
  r.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US";
  r.continuous = false;
  r.interimResults = true;
  r.onresult = (e) => {
    if (open) on.text(Array.from(e.results, (x) => x[0]?.transcript ?? "").join(" "));
  };
  // Blocked, or not available in this app (as in some home-screen apps): the keyboard's mic still works.
  r.onerror = (e) => end(e.error === "aborted" ? null : e.error === "no-speech" ? NO_SPEECH_MESSAGE : `${KEYBOARD_MIC_HINT}.`);
  r.onend = () => end(null);
  try {
    r.start();
  } catch {
    end(`${KEYBOARD_MIC_HINT}.`);
  }
  return {
    stop: () => r.stop(),
    cancel: () => {
      open = false;
      r.abort();
    },
  };
}
