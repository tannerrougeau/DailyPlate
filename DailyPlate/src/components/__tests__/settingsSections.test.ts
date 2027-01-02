import "@/test/pinnedClock";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AvoidList, FoodListBox, FoodMatches } from "@/components/FoodListBox";
import { SettingsSheet } from "@/components/SettingsSheet";
import { baseProfile } from "@/store/__tests__/storeHelpers";
import { useAppStore } from "@/store/useAppStore";
import type { UserProfile } from "@/types/profile";
import { APPLE, fruit, KIWI } from "@/utils/__tests__/snackFoodFixture";
import { avoidWord, matchFoodList, splitFoodList } from "@/utils/foodList";
import type { FoodItem } from "@/utils/foodTypes";
import * as S from "@/utils/settingsSummary";

const initial = () => useAppStore.getInitialState();
const withProfile = (over: Partial<UserProfile>) => Object.assign(initial(), { userProfile: { ...baseProfile, ...over } });
const settings = () => renderToStaticMarkup(createElement(SettingsSheet, { onClose: () => {} })).replace(/&amp;/g, "&");
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
beforeEach(() => withProfile({}));

describe("Q8: Settings in sections", () => {
  it("opens with Goal and Current weight, and every other section closed to one line", () => {
    const html = settings();
    const shown = text(html);
    expect(shown).toContain("Your goal");
    expect(shown).toContain("Current weight");
    const titles = ["Calories and protein", "Meals", "Snacks", "How I eat", "Cooking and shopping", "Pantry", "Foods I like", "Foods to avoid", "Household", "Display", "Personalization", "Scanning", "Check-in", "Account and sync"];
    for (const t of titles) expect(shown).toMatch(new RegExp(`\\|${t}\\| · [^|]+\\|`));
    // The sections, and the two Change buttons for goal and weight: all closed.
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(titles.length + 2);
    expect(html).not.toContain('aria-expanded="true"');
    for (const inside of ["Plan snacks from", "Shopping trips a week", "Describe it", "Set", "Sync now", "Simplest view"]) expect(shown).not.toContain(`|${inside}|`);
    expect(html).not.toContain("<input");
  });

  it("shows the current values: Snacks · kiwi, apple, strawberries", () => {
    withProfile({ snackFrom: "picked", snackFoods: fruit, dislikedFoodCustom: "olives, pork" });
    const shown = text(settings());
    expect(shown).toContain("|Snacks| · kiwi, apple, strawberries|");
    expect(shown).toContain("|Foods to avoid| · mushrooms, olives, pork|");
  });

  it("each summary matches its values", () => {
    const p = (over: Partial<UserProfile>) => ({ ...baseProfile, ...over }) as UserProfile;
    expect(S.targetsSummary({ calories: 2200, protein: 110, carbs: 264, fat: 78 })).toBe("2,200 kcal, 110 g protein");
    expect(S.mealsSummary(p({}))).toBe("Breakfast, lunch, dinner, 1 snack · standard split");
    expect(S.mealsSummary(p({ eatenMeals: ["lunch", "dinner"], snacksPerDay: 2, dayPattern: "bigger_lunch" }))).toBe("Lunch, dinner, 2 snacks · bigger lunch split");
    expect(S.snacksSummary(p({ snackFrom: "any", snackFoods: fruit }))).toBe("any snack");
    expect(S.snacksSummary(p({ snackStyle: "packaged" }))).toBe("any packaged snack");
    expect(S.howIEatSummary(p({}))).toBe("not set");
    expect(S.howIEatSummary(p({ mealSources: { breakfast: "prep", lunch: "buy" }, cookingAmount: "little", budget: "tight", cookingLimits: ["no_oven"] }))).toBe("prep breakfast, buy lunch · cooking: very little · tight budget · no oven");
    expect(S.cookingSummary(p({ cookingEventsPerWeek: 3, shoppingTripsPerWeek: 2, maxPrepMinutes: null }))).toBe("cook 3 times a week · 2 shopping trips · no time limit");
    expect(S.likesSummary(p({ preferredProteinSources: ["chicken", "egg"] }))).toBe("Chicken, Eggs");
    expect(S.avoidSummary(p({ dislikedFoodChips: ["none"] }))).toBe("none");
    expect(S.avoidSummary(p({ dislikedFoodChips: ["gluten"], dislikedFoodCustom: "liver", avoidedProteinSources: ["beef"] }))).toBe("gluten / wheat, liver, beef");
    expect(S.householdSummary(p({ householdAdults: 2, householdChildren: 1, householdFoodAvoidCustom: "peanuts" }))).toBe("2 adults · 1 child · avoids peanuts");
    expect(S.householdSummary(p({ householdAdults: 1, householdChildren: 0 }))).toBe("1 adult");
    expect(S.personalizationSummary(p({ basicMode: true }))).toBe("Basic");
    expect(S.checkInSummary(null)).toBe("none yet");
    expect(S.accountSummary(false, "")).toBe("not signed in");
    expect(S.accountSummary(true, "Last synced just now")).toBe("signed in · last synced just now");
  });
});

describe("Q8: Describe it for lists of foods", () => {
  const usda: Record<string, FoodItem[]> = { kiwi: [KIWI.food], apples: [APPLE.food] };
  const search = vi.fn(async (q: string) => ({ local: [], remote: usda[q] ?? [], offline: false }));

  it("splits a plain list on commas, and, or", () => {
    expect(splitFoodList("kiwi, apples and berries")).toEqual(["kiwi", "apples", "berries"]);
    expect(splitFoodList("Mushrooms or olives, and some pork.")).toEqual(["Mushrooms", "olives", "pork"]);
    expect(splitFoodList("half and half, mac and cheese and sandwiches")).toEqual(["half and half", "mac and cheese", "sandwiches"]);
    expect(splitFoodList("no cilantro; no cilantro\n")).toEqual(["cilantro"]);
    expect(splitFoodList(" , and ")).toEqual([]);
  });

  it("\"kiwi, apples and berries\" gives three chips to confirm, and berries offers its kinds", async () => {
    const matches = await matchFoodList("kiwi, apples and berries", search, { askBerries: true });
    expect(search.mock.calls.map((c) => c[0])).toEqual(["kiwi", "apples"]);
    const none = () => {};
    const html = renderToStaticMarkup(createElement(FoodMatches, { kind: "snack", matches, onRemove: none, onChange: none, onBerry: none, onAdd: none }));
    expect(html.match(/<li/g)).toHaveLength(3);
    const shown = text(html);
    for (const t of ["|Kiwi|", "|Apple|", "|berries| · pick one|", "|Strawberries|Blueberries|Raspberries|Mixed berries|", "|Add 2 foods|"]) expect(shown).toContain(t);
  });

  it("a food to avoid keeps the user's word, so recipes are found by it, unless another food is picked", async () => {
    const [m] = await matchFoodList("apples", search);
    expect(avoidWord(m!)).toBe("apples");
    expect(avoidWord({ ...m!, food: KIWI.food, changed: true })).toBe("kiwi fruit");
    const [unknown] = await matchFoodList("Gochujang", search);
    expect(unknown!.food).toBeNull();
    expect(avoidWord(unknown!)).toBe("gochujang");
  });

  it("each list has the box, with what's in it", () => {
    expect(renderToStaticMarkup(createElement(FoodListBox, { kind: "snack", placeholder: "kiwi", onAdd: async () => [] }))).toContain("Describe it");
    const html = text(renderToStaticMarkup(createElement(AvoidList, { items: S.avoidItems(["gluten"], "olives"), onRemove: () => {}, onAdd: () => {} })));
    expect(html).toContain("|Gluten / wheat|");
    expect(html).toContain("|Olives|");
    expect(html).toContain("Describe it");
  });
});
