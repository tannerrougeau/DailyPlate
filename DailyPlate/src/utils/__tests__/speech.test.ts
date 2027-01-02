import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MealBuilder } from "@/components/MealBuilder";
import { KEYBOARD_MIC_HINT, listen, NO_SPEECH_MESSAGE, speechRecognizer, withSpoken, type Recognizer } from "@/utils/speech";

let last: FakeRecognizer;
class FakeRecognizer implements Recognizer {
  lang = "";
  continuous = true;
  interimResults = false;
  onresult: Recognizer["onresult"] = null;
  onerror: Recognizer["onerror"] = null;
  onend: Recognizer["onend"] = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  constructor() {
    last = this;
  }
  say(...parts: string[]) {
    this.onresult?.({ results: parts.map((transcript) => [{ transcript }]) });
  }
}
const start = () => {
  const on = { text: vi.fn(), end: vi.fn() };
  return { on, session: listen(FakeRecognizer, on) };
};
const box = (snack: boolean) =>
  renderToStaticMarkup(createElement(MealBuilder, { dateKey: "2026-12-24", slot: undefined, snack, onLog: () => {} }));

afterEach(() => vi.unstubAllGlobals());

describe("Item 72: speaking Describe it (L10)", () => {
  it("finds the browser's speech-to-text under either name", () => {
    expect(speechRecognizer({})).toBeNull();
    expect(speechRecognizer({ webkitSpeechRecognition: FakeRecognizer })).toBe(FakeRecognizer);
    expect(speechRecognizer({ SpeechRecognition: FakeRecognizer })).toBe(FakeRecognizer);
  });

  it("passes on the words as they come, and ends once", () => {
    const { on, session } = start();
    expect(last.start).toHaveBeenCalledOnce();
    last.say("two eggs");
    last.say("two eggs", "and toast");
    expect(on.text.mock.calls).toEqual([["two eggs"], ["two eggs and toast"]]);
    session.stop();
    last.say("two eggs and toast with butter");
    expect(on.text).toHaveBeenLastCalledWith("two eggs and toast with butter");
    last.onend?.();
    last.onend?.();
    expect(on.end.mock.calls).toEqual([[null]]);
  });

  it("after an edit, late words are ignored", () => {
    const { on, session } = start();
    session.cancel();
    last.say("two eggs");
    last.onend?.();
    expect(last.abort).toHaveBeenCalled();
    expect(on.text).not.toHaveBeenCalled();
    expect(on.end).not.toHaveBeenCalled();
  });

  it("says what to do when it doesn't work", () => {
    for (const [error, message] of [["no-speech", NO_SPEECH_MESSAGE], ["not-allowed", `${KEYBOARD_MIC_HINT}.`], ["service-not-allowed", `${KEYBOARD_MIC_HINT}.`], ["aborted", null]] as const) {
      const { on } = start();
      last.onerror?.({ error });
      last.onend?.();
      expect(on.end.mock.calls, error).toEqual([[message]]);
    }
  });

  it("adds to what's in the box, within its limit", () => {
    expect(withSpoken("", " two  eggs ", 300)).toBe("two eggs");
    expect(withSpoken("1 banana", "two eggs", 300)).toBe("1 banana, two eggs");
    expect(withSpoken("1 banana, ", "two eggs", 300)).toBe("1 banana, two eggs");
    expect(withSpoken("1 banana", "", 300)).toBe("1 banana");
    expect(withSpoken("", "x".repeat(400), 300)).toHaveLength(300);
  });

  it("meals and snacks: a mic button where it's supported, the keyboard hint where it isn't", () => {
    for (const snack of [false, true]) {
      expect(box(snack)).toContain(KEYBOARD_MIC_HINT);
      expect(box(snack)).not.toContain('aria-label="Speak"');
      expect(box(snack)).toContain("Speech is turned into text by your phone or browser. DailyPlate never receives the audio.");
    }
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognizer);
    for (const snack of [false, true]) {
      expect(box(snack)).toMatch(/<button type="button"[^>]*aria-label="Speak"/);
      expect(box(snack)).not.toContain(KEYBOARD_MIC_HINT);
    }
  });

  it("every Describe it box has it: Swap, Add meal, Add snack, Anything else?, and the lists in Settings (Q8)", () => {
    const read = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
    for (const f of ["SwapMealSheet.tsx", "AddMealSheet.tsx", "AddSnackSheet.tsx"]) expect(read(f), f).toContain("<MealBuilder");
    expect(read("MealBuilder.tsx").split("<MicButton mic={describe.mic}")).toHaveLength(3);
    expect(read("FoodListBox.tsx")).toContain("<MicButton mic={mic}");
  });
});
