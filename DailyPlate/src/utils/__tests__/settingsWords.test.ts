import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SAVE_SCOPE_NOTE, targetChangeLine } from "@/utils/settingsWords";

describe("Settings confirm screens in plain words (calories, goal, weight)", () => {
  it("one line with the new target and what it was", () => {
    expect(targetChangeLine({ calories: 2100, protein: 150 }, { calories: 2400, protein: 160 })).toBe(
      "New daily target: 2,400 kcal, 160 g protein (was 2,100 kcal, 150 g)",
    );
  });
  it("says so when nothing moves", () => {
    expect(targetChangeLine({ calories: 2100.4, protein: 150 }, { calories: 2100, protein: 150.2 })).toBe(
      "Your daily target stays 2,100 kcal, 150 g protein.",
    );
  });
  it("a short note on what a Save changes", () => {
    expect(SAVE_SCOPE_NOTE).toBe("Today and later days change to fit. Past days stay as they are.");
  });
  it("goal, weight and calories use Save and Cancel, not 'Yes, use these' / 'Not now'", () => {
    const dir = path.resolve(__dirname, "../../components");
    const goal = readFileSync(path.join(dir, "GoalWeightSettings.tsx"), "utf8");
    const cal = readFileSync(path.join(dir, "CustomCaloriesField.tsx"), "utf8");
    for (const src of [goal, cal]) {
      expect(src).not.toMatch(/Yes, use these|Not now|Yes, keep/);
    }
    expect(goal).toMatch(/>\s*Save\s*</);
    expect(goal).toMatch(/>\s*Cancel\s*</);
    expect(cal).toMatch(/<SaveCancel/);
    expect(cal).toMatch(/targetChangeLine\(/);
  });
});
