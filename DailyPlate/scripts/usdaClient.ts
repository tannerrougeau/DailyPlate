/**
 * Shared USDA FoodData Central helpers for the data scripts (never used at runtime).
 * Reads USDA_API_KEY from DailyPlate/.env (never commit that file).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");

export const NUTRIENT = { calories: 1008, protein: 1003, carbs: 1005, fat: 1004, fiber: 1079 } as const;
/** Foundation foods often report energy only as Atwater general (2047) or specific (2048) factors. */
export const ENERGY_FALLBACKS = [2047, 2048] as const;

export function readKey(): string {
  if (!fs.existsSync(envPath)) {
    throw new Error("Missing .env. Add USDA_API_KEY=your_key (this file is gitignored).");
  }
  const text = fs.readFileSync(envPath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key === "USDA_API_KEY" && value) return value;
  }
  throw new Error("USDA_API_KEY is not set in .env.");
}

/** Amount per 100 g, or null when USDA does not report the nutrient (keep the typed value then). */
export function nutrientAmount(food: { foodNutrients?: Array<Record<string, unknown>> }, id: number): number | null {
  for (const row of food.foodNutrients ?? []) {
    const nutrient = row.nutrient as { id?: number; number?: string } | undefined;
    const nid = nutrient?.id ?? (row.nutrientId as number | undefined);
    if (nid !== id) continue;
    const amount = row.amount ?? row.value;
    return typeof amount === "number" && Number.isFinite(amount) ? amount : null;
  }
  return null;
}

export function energyAmount(food: { foodNutrients?: Array<Record<string, unknown>> }): number | null {
  for (const id of [NUTRIENT.calories, ...ENERGY_FALLBACKS]) {
    const v = nutrientAmount(food, id);
    if (v != null) return v;
  }
  return null;
}

export function portionGrams(portions: Array<Record<string, unknown>> | undefined, label: RegExp): number | null {
  for (const portion of portions ?? []) {
    const text = `${portion.portionDescription ?? ""} ${portion.modifier ?? ""}`.toLowerCase();
    const amount = typeof portion.amount === "number" ? portion.amount : 1;
    const grams = portion.gramWeight;
    if (label.test(text) && typeof grams === "number" && amount > 0) {
      return grams / amount;
    }
  }
  return null;
}

export async function fetchFood(apiKey: string, fdcId: number) {
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/food/${fdcId}?api_key=${apiKey}`);
  if (response.status === 429) throw new Error("USDA rate limit");
  if (!response.ok) throw new Error(`USDA food ${fdcId} failed (${response.status})`);
  return response.json() as Promise<{
    description?: string;
    dataType?: string;
    foodNutrients?: Array<Record<string, unknown>>;
    foodPortions?: Array<Record<string, unknown>>;
  }>;
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


export type SearchHit = { fdcId: number; description: string; dataType?: string };

/** Search results, best first. POST, because the GET form rejects "Survey (FNDDS)" as a data type. */
export async function searchFoods(apiKey: string, query: string, dataTypes: string[], pageSize = 25): Promise<SearchHit[]> {
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: query.replace(/[^\p{L}\p{N}\s,%-]/gu, " ").replace(/\s+/g, " ").trim(),
      dataType: dataTypes,
      pageSize,
    }),
  });
  if (response.status === 429) throw new Error("USDA rate limit");
  if (!response.ok) throw new Error(`USDA search failed (${response.status}) for ${query}`);
  const body = (await response.json()) as { foods?: SearchHit[] };
  return body.foods ?? [];
}
