import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  clearDayConfirm,
  planDaysConfirm,
  planDaysNotice,
  questionAction,
  REGENERATE_TODAY,
  replaceDayConfirm,
  scanNoticeButton,
} from "@/utils/confirmWords";
import type { Question } from "@/utils/questionQueue";

const q = (id: string, change: Question["change"]): Question => ({
  id,
  text: "?",
  why: "",
  source: "usage",
  change,
  addedAt: "2026-12-22T12:00:00.000Z",
});

describe("P8: plain confirmations", () => {
  it("Plan → select days: one line, Replace / Keep", () => {
    expect(planDaysConfirm(3, 0)).toEqual({ line: "New meals replace the ones on 3 days.", confirm: "Replace", cancel: "Keep" });
    expect(planDaysConfirm(1, 2)?.line).toBe("New meals replace the ones on 1 day. 2 locked days stay as they are.");
    expect(planDaysConfirm(0, 1)).toEqual({ line: "1 locked day stays as it is.", confirm: "Plan the rest", cancel: "Cancel" });
    expect(planDaysConfirm(0, 0)).toBeNull();
    expect(planDaysNotice(0).line).toBe("Pick the days to plan first.");
    expect(planDaysNotice(2).line).toBe("Those days are locked, so nothing changes.");
  });

  it("day details: Replace / Keep and Remove / Keep", () => {
    expect(replaceDayConfirm("Wed, Dec 23")).toEqual({ line: "New meals replace the ones on Wed, Dec 23.", confirm: "Replace", cancel: "Keep" });
    expect(clearDayConfirm("Wed, Dec 23")).toMatchObject({ line: "All meals come off Wed, Dec 23.", confirm: "Remove", cancel: "Keep", destructive: true });
  });

  it("Today → regenerate and the scan note name the action", () => {
    expect(REGENERATE_TODAY).toMatchObject({ confirm: "Replace", cancel: "Keep" });
    expect(scanNoticeButton("camera")).toBe("Open camera");
    expect(scanNoticeButton("upload")).toBe("Choose a photo");
  });

  it("every confirm line is one short line, without a question mark", () => {
    const lines = [
      planDaysConfirm(7, 7)!.line,
      planDaysNotice(3).line,
      replaceDayConfirm("Wednesday, December 23").line,
      clearDayConfirm("Wednesday, December 23").line,
      REGENERATE_TODAY.line,
    ];
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(90);
      expect(l).not.toContain("?");
    }
  });

  it("question cards: the first button names the action", () => {
    expect(questionAction(q("plan:protein-first", { kind: "planSettings", set: { prioritizeMinProtein: true }, what: "" }))).toBe("Put protein first");
    expect(questionAction(q("plan:weekly-meal-prep", { kind: "planSettings", set: { weeklyMealPrepEnabled: true }, what: "" }))).toBe("Batch-cook a meal");
    expect(questionAction(q("plan:minimal-prep", { kind: "planSettings", set: { prioritizeMinimalPrep: true }, what: "" }))).toBe("Use quicker meals");
    expect(questionAction(q("show-macros", { kind: "display", set: { cardMacros: true } }))).toBe("Show them");
    expect(questionAction(q("simpler-card", { kind: "display", set: { cardMacros: false } }))).toBe("Simplify cards");
    expect(questionAction(q("avoid:olive", { kind: "avoid", ingredient: "olive" }))).toBe("Leave them out");
    expect(questionAction(q("unavoid:pork", { kind: "unavoid", token: "pork", label: "pork" }))).toBe("Take pork off");
    expect(questionAction(q("like:food:salmon", { kind: "favoriteFood", food: "salmon" }))).toBe("Show more like these");
    expect(questionAction(q("next:protein:breakfast", { kind: "profile", set: {}, what: "Added Greek yogurt to your breakfasts" }))).toBe("Add Greek yogurt");
    expect(questionAction(q("next:skip:lunch", { kind: "profile", set: { eatenMeals: ["breakfast", "dinner"] }, what: "" }))).toBe("Plan without lunch");
    expect(questionAction(q("checkin", { kind: "openCheckIn" }))).toBe("Open a check-in");
  });

  it("no browser OK / Cancel boxes are left outside the account screens", () => {
    const root = path.resolve(__dirname, "../..");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = path.join(d, n);
        if (statSync(p).isDirectory()) {
          if (n !== "__tests__") walk(p);
        } else if (/\.tsx?$/.test(n)) files.push(p);
      }
    };
    walk(root);
    const offenders = files
      .filter((f) => /window\.(confirm|alert)\(/.test(readFileSync(f, "utf8")))
      .map((f) => path.basename(f));
    // Account screens wait for Tanner's OK on their wording (accounts and sync).
    expect(offenders.filter((f) => f !== "AccountSection.tsx")).toEqual([]);
  });
});
