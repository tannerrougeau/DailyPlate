/**
 * Fill or refresh src/data/ingredients.json from USDA FoodData Central.
 * Reads USDA_API_KEY from DailyPlate/.env (never commit that file).
 *
 * Usage: npm run usda:fetch
 * The app ships the saved JSON. This script does not run at runtime.
 */
import fs from "node:fs";
import path from "node:path";
import { energyAmount, fetchFood, NUTRIENT, nutrientAmount, portionGrams, readKey, root, sleep } from "./usdaClient";

const dataPath = path.join(root, "src", "data", "ingredients.json");

type Grams = Record<string, number | null>;
type Food = {
  id: string;
  name: string;
  fdcId: number | null;
  query: string;
  per100g: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
  grams: Grams;
  aliases: string[];
  /** Portion role, measuring state, and yield — set by buildIngredients.mjs; kept as-is on refresh. */
  role?: string;
  state?: string;
  yield?: { cookedPerRaw: number; source: string; dryCupGrams?: number } | null;
  edible?: { fraction: number; source: string } | null;
  usda?: { description: string; dataType?: string } | null;
  /** Reason this food keeps typed values (wrong or no USDA match). */
  skipUsda?: string;
};

async function searchId(apiKey: string, query: string): Promise<number | null> {
  const url = new URL("https://api.nal.usda.gov/fdc/v1/foods/search");
  url.searchParams.set("api_key", apiKey);
  // The search endpoint rejects some characters (e.g. "1/8"); search on plain words.
  url.searchParams.set("query", query.replace(/[^\p{L}\p{N}\s,%-]/gu, " ").replace(/\s+/g, " ").trim());
  url.searchParams.set("dataType", "Foundation,SR Legacy");
  url.searchParams.set("pageSize", "1");
  const response = await fetch(url);
  if (response.status === 429) throw new Error("USDA rate limit");
  if (!response.ok) throw new Error(`USDA search failed (${response.status}) for ${query}`);
  const body = (await response.json()) as { foods?: Array<{ fdcId: number }> };
  return body.foods?.[0]?.fdcId ?? null;
}

async function main() {
  const apiKey = readKey();
  const foods = JSON.parse(fs.readFileSync(dataPath, "utf8")) as Food[];
  let updated = 0;
  for (const food of foods) {
    if (food.skipUsda) {
      console.log(`skip ${food.name}: ${food.skipUsda}`);
      continue;
    }
    let fdcId = food.fdcId;
    let detail: Awaited<ReturnType<typeof fetchFood>>;
    try {
      if (fdcId == null) fdcId = await searchId(apiKey, food.query);
      if (fdcId == null) {
        console.log(`skip ${food.name}: no FDC match`);
        continue;
      }
      detail = await fetchFood(apiKey, fdcId);
    } catch (error) {
      if (error instanceof Error && error.message === "USDA rate limit") throw error;
      console.log(`skip ${food.name}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    food.fdcId = fdcId;
    const typed = food.per100g;
    food.per100g = {
      calories: energyAmount(detail) ?? typed.calories,
      protein: nutrientAmount(detail, NUTRIENT.protein) ?? typed.protein,
      carbs: nutrientAmount(detail, NUTRIENT.carbs) ?? typed.carbs,
      fat: nutrientAmount(detail, NUTRIENT.fat) ?? typed.fat,
      fiber: nutrientAmount(detail, NUTRIENT.fiber) ?? typed.fiber,
    };
    food.usda = { description: detail.description ?? "", dataType: detail.dataType };
    const cup = portionGrams(detail.foodPortions, /\b1\s+cup\b|\bcup\b/);
    const tbsp = portionGrams(detail.foodPortions, /\b1\s+tbsp\b|\btablespoon\b/);
    const tsp = portionGrams(detail.foodPortions, /\b1\s+tsp\b|\bteaspoon\b/);
    if (food.grams.cup == null && cup != null) food.grams.cup = Math.round(cup * 10) / 10;
    if (food.grams.tbsp == null && tbsp != null) food.grams.tbsp = Math.round(tbsp * 10) / 10;
    if (food.grams.tsp == null && tsp != null) food.grams.tsp = Math.round(tsp * 10) / 10;
    updated += 1;
    console.log(`${fdcId} ${detail.description ?? food.name}`);
    fs.writeFileSync(dataPath, JSON.stringify(foods, null, 2) + "\n");
    await sleep(250);
  }
  console.log(`updated ${updated} / ${foods.length}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
