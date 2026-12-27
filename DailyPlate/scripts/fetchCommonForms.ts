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
import { usdaMicros } from "../src/utils/usdaNutrients";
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
  // Cooked meat and fish: SR Legacy entries cooked without added fat (roasted, broiled, grilled, dry heat).
  // USDA's survey entries for these include cooking fat, so they aren't used (L10).
  // breast meat only roasted, grilled (SR Legacy), boneless skinless raw (Foundation)
  chicken: [171477, 171534, 2646170],
  "chicken breast": [171477, 171534, 2646170],
  "cooked chicken": [171477, 171534],
  "grilled chicken": [171534, 171477],
  "grilled chicken breast": [171534, 171477],
  "baked chicken": [171477, 171534],
  "roasted chicken": [171477, 171534],
  "chicken thigh": [172388],
  // top sirloin, lean and fat, all grades, broiled
  steak: [169457],
  "grilled steak": [169457],
  "sirloin steak": [169457],
  "ground beef": [172161],
  // center loin chop, bone-in, lean and fat, broiled
  "pork chop": [167827],
  "turkey breast": [171496],
  shrimp: [175180],
  "grilled shrimp": [175180],
  cod: [171956],
  // Beans as eaten in a bowl or burrito: black, then pinto, from canned, no added fat (FNDDS)
  bean: [2707363, 2707375],
  "black bean": [2707363, 2707361],
  "pinto bean": [2707375, 2707373],
  // FNDDS, no fat added
  pasta: [2708357],
  spaghetti: [2708357],
  "cooked pasta": [2708357],
  // Obvious defaults: plain brewed coffee; regular (medium) crust pepperoni pizza, restaurant then frozen (FNDDS)
  coffee: [2710375],
  "black coffee": [2710375],
  "brewed coffee": [2710375],
  "pepperoni pizza": [2708640, 2708636],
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
  // red, then white: within 5 kcal a glass (FNDDS)
  wine: [2710688, 2710689],
  // plain nonfat (Foundation), plain lowfat (SR Legacy)
  "greek yogurt": [330137, 170903],
  // Plain ingredients, not dishes that contain them (L10): cheese, no kind named (FNDDS); table salt (SR Legacy)
  cheese: [2705704],
  salt: [173468],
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
    const { fiber, micros } = usdaMicros(d.foodNutrients);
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
        fiber: r1(fiber ?? null),
        micros,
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
