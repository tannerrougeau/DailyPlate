/** Q8: what each closed section of Settings says: its current values in one line, from the saved profile. */
import type { DailyTargets } from "@/types";
import type { UserProfile } from "@/types/profile";
import { customTokens, DISLIKED_FOOD_CHIPS } from "@/utils/chipMatching";
import { DISPLAY_ELEMENTS, type DisplayPrefs } from "@/utils/displayPrefs";
import { BUDGET_OPTIONS, COOKING_AMOUNT_OPTIONS, COOKING_LIMIT_OPTIONS, MEAL_SOURCE_SLOTS } from "@/utils/fitYourLife";
import { slotsForMealsPerDay } from "@/utils/generateDayPlan";
import { resolveHouseholdCounts } from "@/utils/household";
import { customSharesFor, dayPatternOf, effectiveMealSizes, splitInWords } from "@/utils/mealTargets";
import { CUISINE_OPTIONS } from "@/utils/personalizationEngine";
import {
  DEFAULT_COOKING_EVENTS,
  DEFAULT_MAX_PREP_MINUTES,
  DEFAULT_SHOPPING_TRIPS,
  PROTEIN_SOURCE_PREF_OPTIONS,
  resolveEatenMeals,
  resolveSnacksPerDay,
} from "@/utils/planningPrefs";
import { isPaused } from "@/utils/questionQueue";
import { pickedSnackFoods } from "@/utils/snackFoods";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dot = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const labels = (options: readonly { id: string; label: string }[], ids: readonly string[] | null | undefined) =>
  (ids ?? []).flatMap((id) => options.find((o) => o.id === id)?.label ?? []);

export const targetsSummary = (t: DailyTargets) => `${Math.round(t.calories).toLocaleString("en-US")} kcal, ${Math.round(t.protein)} g protein`;

export function mealsSummary(p: UserProfile): string {
  const snacks = resolveSnacksPerDay(p);
  const meals = [...resolveEatenMeals(p), ...(snacks > 0 ? [count(snacks, "snack")] : [])];
  const split = customSharesFor(p, slotsForMealsPerDay(p)) != null ? "custom split" : `${splitInWords(dayPatternOf(p), effectiveMealSizes(p)).toLowerCase()} split`;
  return dot([capital(meals.join(", ")), split]);
}

export function snacksSummary(p: UserProfile): string {
  const foods = pickedSnackFoods(p);
  // A brand keeps its capitals: "kiwi, Oat bar (Acme)".
  if (foods) return foods.map((f) => (f.food.brand ? f.name : f.name.toLowerCase())).join(", ");
  const style = p.snackStyle === "whole_food" ? "whole-food" : p.snackStyle === "packaged" ? "packaged" : null;
  return style ? `any ${style} snack` : "any snack";
}

export function howIEatSummary(p: UserProfile): string {
  const verbs = { cook: "cook", prep: "prep", buy: "buy" } as const;
  const sources = MEAL_SOURCE_SLOTS.flatMap((s) => (p.mealSources?.[s] ? `${verbs[p.mealSources[s]!]} ${s}` : []));
  const cooking = labels(COOKING_AMOUNT_OPTIONS, p.cookingAmount ? [p.cookingAmount] : [])[0];
  const budget = labels(BUDGET_OPTIONS, p.budget ? [p.budget] : [])[0];
  return (
    dot([
      sources.join(", "),
      cooking && `cooking: ${cooking.toLowerCase()}`,
      budget && `${budget.toLowerCase()} budget`,
      p.autoAddSides === true && "sides added",
      labels(COOKING_LIMIT_OPTIONS, p.cookingLimits).join(", ").toLowerCase(),
    ]) || "not set"
  );
}

export function cookingSummary(p: UserProfile): string {
  const max = p.maxPrepMinutes === undefined ? DEFAULT_MAX_PREP_MINUTES : p.maxPrepMinutes;
  return dot([
    `cook ${p.cookingEventsPerWeek ?? DEFAULT_COOKING_EVENTS} times a week`,
    count(p.shoppingTripsPerWeek ?? DEFAULT_SHOPPING_TRIPS, "shopping trip"),
    max == null ? "no time limit" : `up to ${max} min`,
  ]);
}

export function likesSummary(p: UserProfile): string {
  const all = [...labels(PROTEIN_SOURCE_PREF_OPTIONS, p.preferredProteinSources), ...labels(CUISINE_OPTIONS, p.preferredCuisines)];
  return all.length > 0 ? all.join(", ") : "no preference";
}

/** The foods in a list to avoid: the ready-made choices and the user's own words. */
export function avoidItems(chips: string[] | null | undefined, custom: string | null | undefined): { key: string; label: string; chip?: string; word?: string }[] {
  const out: { key: string; label: string; chip?: string; word?: string }[] = [];
  for (const id of chips ?? []) if (id !== "none") out.push({ key: `chip:${id}`, chip: id, label: DISLIKED_FOOD_CHIPS.find((c) => c.id === id)?.label ?? capital(id) });
  for (const word of customTokens(custom ?? "")) if (!out.some((o) => o.word === word)) out.push({ key: `word:${word}`, word, label: capital(word) });
  return out;
}

export function avoidSummary(p: UserProfile): string {
  const all = [...avoidItems(p.dislikedFoodChips, p.dislikedFoodCustom).map((i) => i.label), ...labels(PROTEIN_SOURCE_PREF_OPTIONS, p.avoidedProteinSources)];
  const unique = [...new Set(all.map((s) => s.toLowerCase()))];
  return unique.length > 0 ? unique.join(", ") : "none";
}

export function householdSummary(p: UserProfile): string {
  const { adults, children } = resolveHouseholdCounts(p);
  const avoids = adults + children > 1 ? avoidItems(p.householdFoodAvoidChips, p.householdFoodAvoidCustom).map((i) => i.label.toLowerCase()) : [];
  return dot([count(adults, "adult"), children > 0 && count(children, "child", "children"), avoids.length > 0 && `avoids ${avoids.join(", ")}`]);
}

export const displaySummary = (d: DisplayPrefs) => `${DISPLAY_ELEMENTS.filter((e) => d[e.id]).length} of ${DISPLAY_ELEMENTS.length} extras on`;

export function personalizationSummary(p: UserProfile, now = new Date()): string {
  return p.basicMode ? "Basic" : dot(["Personalized", isPaused(p.questionsPausedUntil, now) && "questions paused"]);
}

export const scanSummary = (saves: boolean) => (saves ? "saves scans on this device" : "doesn't save scans");

export const checkInSummary = (last: string | null | undefined) =>
  last ? `last one ${new Date(last).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : "none yet";

export const accountSummary = (signedIn: boolean, syncText: string) => (signedIn ? dot(["signed in", syncText.toLowerCase()]) : "not signed in");
