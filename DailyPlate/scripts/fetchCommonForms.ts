/**
 * Build src/data/commonForms.json: the common prepared forms shown first when searching a plain
 * food name (L3, Item 56), e.g. "eggs" → scrambled, fried, hard-boiled, raw.
 * Names and nutrition come from USDA FoodData Central (P1). Reads USDA_API_KEY from DailyPlate/.env.
 *
 * Usage: npm run commonForms:fetch
 * To add a food, add its query key (singular, lower case) and USDA IDs below, then run the script.
 */
import fs from "node:fs";
import path from "node:path";
import { energyAmount, fetchFood, NUTRIENT, nutrientAmount, readKey, root, sleep } from "./usdaClient";

/** Query key → USDA IDs, in the order shown. */
export const COMMON_FORM_IDS: Record<string, number[]> = {
  // Cooked foods use entries without added fat; the fat is the oil the user lists or picks (L10).
  // scrambled, fried (FNDDS, no added fat), hard-boiled (SR Legacy), raw (FNDDS)
  egg: [2707205, 2707156, 173424, 2707152],
  "scrambled egg": [2707205],
  "fried egg": [2707156],
  "hard boiled egg": [173424],
  // bread, white / whole wheat, toasted (FNDDS)
  toast: [2707599, 2707710],
  bread: [2707599, 2707710],
  // grilled, baked/broiled/roasted (FNDDS), boneless skinless raw (Foundation)
  "chicken breast": [2705968, 2705956, 2646170],
  // raw (FNDDS)
  banana: [2709224],
  // cooked dry heat, farmed then wild (SR Legacy: no fat added), raw (FNDDS)
  salmon: [175168, 171998, 2706284],
  "cooked salmon": [175168, 171998, 2706284],
  "baked salmon": [175168, 171998],
  "grilled salmon": [175168, 171998],
  "broiled salmon": [175168, 171998],
  "roasted salmon": [175168, 171998],
  // white, then brown, cooked without added fat (FNDDS)
  rice: [2708408, 2708414],
  "cooked rice": [2708408, 2708414],
  "white rice": [2708408],
  "brown rice": [2708414],
  // plain nonfat (Foundation), plain lowfat (SR Legacy)
  "greek yogurt": [330137, 170903],
};

const dataPath = path.join(root, "src", "data", "commonForms.json");

async function main() {
  const apiKey = readKey();
  const ids = [...new Set(Object.values(COMMON_FORM_IDS).flat())];
  const foods: Record<string, unknown> = {};
  for (const id of ids) {
    const d = await fetchFood(apiKey, id);
    const r1 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
    const calories = energyAmount(d);
    const protein = nutrientAmount(d, NUTRIENT.protein);
    if (calories == null || protein == null || !d.description) throw new Error(`USDA food ${id} has no calories or protein`);
    foods[String(id)] = {
      fdcId: id,
      description: d.description,
      dataType: d.dataType,
      per100g: {
        calories: r1(calories),
        protein: r1(protein),
        carbs: r1(nutrientAmount(d, NUTRIENT.carbs)),
        fat: r1(nutrientAmount(d, NUTRIENT.fat)),
      },
    };
    console.log(`${id} ${d.description}`);
    await sleep(250);
  }
  fs.writeFileSync(dataPath, `${JSON.stringify({ queries: COMMON_FORM_IDS, foods }, null, 2)}\n`);
  console.log(`Saved ${ids.length} foods to ${path.relative(root, dataPath)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
