import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const css = readFileSync(path.join(root, "src/index.css"), "utf8");
// Rules outside @layer win over Tailwind utilities such as text-sm.
const unlayered = css.replace(/@layer[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g, "");

describe("sheets scroll up and down only (no sideways shift on a phone)", () => {
  it("form fields are at least 16 px on touch screens, so tapping one never zooms the page", () => {
    expect(unlayered).toMatch(/@media \(pointer: coarse\)\s*\{[^}]*input[^}]*textarea[^}]*select\s*\{\s*font-size: max\(16px, 1em\);/s);
  });
  it("the page and every sheet clip sideways overflow", () => {
    expect(unlayered).toMatch(/html,\s*body,\s*\[role="dialog"\]\s*\{\s*overflow-x: clip;/);
  });
  it("Add recipe's ingredient row can shrink to the screen", () => {
    const sheet = readFileSync(path.join(root, "src/components/AddRecipeSheet.tsx"), "utf8");
    expect(sheet).toContain("grid-cols-[4.5rem_4.5rem_minmax(0,1fr)]");
  });
});
