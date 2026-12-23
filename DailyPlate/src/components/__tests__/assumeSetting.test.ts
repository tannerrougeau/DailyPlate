import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { baseProfile } from "@/store/__tests__/storeHelpers";
import { withPlanningDefaults } from "@/utils/planningPrefs";
import type { UserProfile } from "@/types/profile";

const { AssumeMealsRowView } = await import("@/components/HowIEatSettings");
const profile = withPlanningDefaults({ ...baseProfile } as UserProfile);
const render = (p: UserProfile) => renderToStaticMarkup(createElement(AssumeMealsRowView, { profile: p, setProfileFields: () => undefined }));

describe("D11: Settings → How I eat has the time-of-day switch", () => {
  it('one row, "Count meals as eaten after set times", on by default, with breakfast 11:00 and lunch 16:00 under it', () => {
    const html = render(profile);
    expect(html).toContain("Count meals as eaten after set times");
    expect(html).toMatch(/role="switch"[^>]*checked=""/);
    expect(html).toContain('value="11:00"');
    expect(html).toContain('value="16:00"');
  });

  it("a time the user changed is kept; off keeps the switch and hides the times", () => {
    expect(render({ ...profile, assumeTimes: { lunch: "15:00" } })).toContain('value="15:00"');
    const off = render({ ...profile, assumeMeals: false });
    expect(off).toContain("Count meals as eaten after set times");
    expect(off).not.toMatch(/role="switch"[^>]*checked=""/);
    expect(off).not.toContain('type="time"');
  });

  it("How I eat shows the row first, and Settings shows How I eat for every profile (no detail level hides it)", () => {
    const howIEat = readFileSync(new URL("../HowIEatSettings.tsx", import.meta.url), "utf8");
    const section = howIEat.slice(howIEat.indexOf(">How I eat<"));
    expect(section.indexOf("<AssumeMealsRow />")).toBeGreaterThan(0);
    expect(section.indexOf("<AssumeMealsRow />")).toBeLessThan(section.indexOf("MEAL_SOURCE_SLOTS.map"));
    const sheet = readFileSync(new URL("../SettingsSheet.tsx", import.meta.url), "utf8");
    const at = sheet.indexOf("<HowIEatSettings");
    expect(at).toBeGreaterThan(0);
    expect(sheet.slice(Math.max(0, at - 80), at)).not.toMatch(/&&\s*\(\s*$/);
  });
});
