import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { homeScreenTip } from "@/components/AddToHomeScreenBanner";
import { calorieFloorText, MealCeilingNotice, mealCeilingText } from "@/components/DayBalanceNotes";
import { QuestionCard } from "@/components/QuestionCard";
import { TodayMessage } from "@/components/TodayMessage";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { baseProfile } from "@/store/__tests__/storeHelpers";
import { closeMessageIn, isMessageClosed } from "@/utils/closedMessages";
import { freedShareNote, mealShareNote } from "@/utils/mealTargets";
import { buildPersonalizationInsights, type PersonalizationSignals } from "@/utils/personalizationEngine";
import { buildRecipePreferenceInsight } from "@/utils/recipePreferenceSync";
import type { MealSlotId } from "@/types";
import type { Question } from "@/utils/questionQueue";

const NOW = new Date("2026-12-24T12:00:00Z");
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

describe("Q7: a message closed with ✕ stays away for about a week", () => {
  it("only that message, for 7 days", () => {
    const closed = closeMessageIn({}, "insight", NOW);
    expect(isMessageClosed(closed, "insight", NOW)).toBe(true);
    expect(isMessageClosed(closed, "insight", later(6.9))).toBe(true);
    expect(isMessageClosed(closed, "insight", later(7))).toBe(false);
    expect(isMessageClosed(closed, "checkInUpdate", NOW)).toBe(false);
  });

  it("copes with old saves and bad dates, and drops entries that ran out", () => {
    expect(isMessageClosed(undefined, "insight", NOW)).toBe(false);
    expect(isMessageClosed({ insight: "nonsense" }, "insight", NOW)).toBe(false);
    expect(Object.keys(closeMessageIn(closeMessageIn({}, "a", NOW), "b", later(8)))).toEqual(["b"]);
  });
});

describe("Item 73: Today no longer says check-ins are optional", () => {
  it("the Check-in button stays, without the note", () => {
    const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    const today = read("screens/TodayScreen.tsx");
    expect(today).toContain("<FeedbackCheckInButton");
    expect(today + read("components/FeedbackCheckIn.tsx")).not.toMatch(/check-?ins? (are|is) optional|checkInNote/i);
  });
});

describe("every message has a ✕", () => {
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
  const noop = () => {};
  const question = { id: "x", text: "Want quicker meals?", why: "Why.", source: "usage", change: { kind: "variety" }, addedAt: "" } as Question;

  it("notes, the large-meal note and questions", () => {
    expect(html(createElement(TodayMessage, { onClose: noop, children: "Hi", action: { label: "Undo", onClick: noop } }))).toMatch(/Hi.*Undo.*aria-label="Close message"/);
    expect(html(createElement(MealCeilingNotice, { slot: "dinner", share: 0.65, dailyKcal: 2000, onKeep: noop, onSpread: noop, onClose: noop }))).toContain('aria-label="Close message"');
    expect(html(createElement(QuestionCard, { question, onAnswer: noop, onClose: noop }))).toContain('aria-label="Close question"');
    // The end of a check-in isn't Today: no ✕ there.
    expect(html(createElement(QuestionCard, { question, onAnswer: noop }))).not.toContain("Close question");
  });
});

describe("P8: one short, plain line each", () => {
  const signals = { loggedMealCount: 5, skipRate: 0, enjoyedBatchCount: 0 } as unknown as PersonalizationSignals;
  const insights = (over: object) => buildPersonalizationInsights({ profile: baseProfile, signals, favoriteIds: ["a"], ...over } as never).map((i) => i.message);

  it("no message is longer than about a line and a half on a phone, or uses a dash", () => {
    const mains: MealSlotId[] = ["breakfast", "lunch", "dinner"];
    const low = { responses: {}, mealVarietySatisfaction: 1, recipeEnjoyment: 5 };
    const all = [
      calorieFloorText(1200, "female"),
      calorieFloorText(1500, "male"),
      mealCeilingText("breakfast", 0.65, 2400),
      ...["iPhone", "Android", "Windows"].map(homeScreenTip),
      ...(["breakfast", "lunch", "dinner"] as const).flatMap((m) => [
        freedShareNote([...mains, "snack"], { [m]: "light" }, 2200, false),
        freedShareNote([...mains, "snack"], { [m]: "light" }, 2200, true),
        mealShareNote(mains, { [m]: "large" }),
      ]),
      ...["higher_carb", "lower_carb", "balanced"].flatMap((macroSplitPreference) =>
        insights({ source: "profile", profile: { ...baseProfile, macroSplitPreference, preferredCuisines: ["asian"] } })),
      ...insights({ source: "tracking" }),
      ...insights({ source: "tracking", signals: { ...signals, skipRate: 0.5 } }),
      ...insights({ source: "tracking", profile: { ...baseProfile, weeklyMealPrepEnabled: true }, signals: { ...signals, enjoyedBatchCount: 3 } }),
      ...insights({ source: "check_in", checkInEntry: low }),
    ];
    for (const text of all) {
      expect(text).toBeTruthy();
      expect(text!.length, text!).toBeLessThanOrEqual(65);
      expect(text).not.toContain("—");
    }
  });

  it("a dislike says it's about that recipe only (Q3)", () => {
    const recipe = recipeLibrary[0]!;
    expect(buildRecipePreferenceInsight(recipe, "dislike")).toMatchObject({ message: `We won't plan ${recipe.name} again.`, plain: true });
  });
});
