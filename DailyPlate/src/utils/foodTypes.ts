import type { LoggedFood } from "../types";
import type { Micros } from "./usdaNutrients";

/** A food found by name (USDA, Open Food Facts) or typed from a label, per one serving. */
export type FoodItem = {
  /** Stable key: `${source}:${sourceId}`. */
  id: string;
  name: string;
  brand?: string;
  /** e.g. "1 container (150 g)" */
  servingLabel: string;
  servingGrams?: number | null;
  calories: number;
  protein: number;
  carbs?: number;
  fat?: number;
  /** Missing when the source doesn't report it. */
  fiber?: number;
  /** N1: nutrients per serving. Not set on foods saved before Dec 2026; a missing nutrient isn't reported. */
  micros?: Micros;
  /** Only when this stands for several foods logged together (see micros.ts). */
  microGaps?: Partial<Record<keyof Micros | "fiber", number>>;
  /** The foods one serving stands for: a snack's or recipe's parts, saved separately in the log. */
  foods?: LoggedFood[];
  /** Scanned labels saved before Dec 2026; now in micros. */
  sodiumMg?: number;
  source: "usda" | "off" | "manual";
  sourceId: string;
  /** Shown with Open Food Facts results. */
  credit?: string;
  /** Generic USDA food (Survey, SR Legacy, Foundation): values are per 100 g until a portion is chosen. */
  generic?: boolean;
  /** Original name from the source (e.g. "Candies, MARS SNACKFOOD US, SNICKERS Bar"), shown in details. */
  sourceName?: string;
  /** Calories per 100 g, used to spot the same food in two datasets. */
  kcalPer100g?: number;
  /** Generic USDA food after sizing: its values per 100 g, so it can be re-sized without rounding drift. */
  per100g?: { protein: number; carbs?: number; fat?: number; fiber?: number; micros?: Micros };
  /** The amount last used in an ingredient list, e.g. { amount: 2, unit: "large" }. */
  last?: { amount: number; unit: string };
  /** USDA dataset ("Branded", "SR Legacy", "Survey (FNDDS)", "Foundation"). */
  dataset?: string;
};

/** A household portion from USDA details, e.g. "1 sandwich" = 230 g. */
export type FoodPortion = { label: string; grams: number };
