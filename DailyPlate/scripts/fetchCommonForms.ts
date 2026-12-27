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
  // red, then white: within 5 kcal a glass (FNDDS)
  wine: [2710688, 2710689],
  // plain nonfat (Foundation), plain lowfat (SR Legacy)
  "greek yogurt": [330137, 170903],
  // Plain ingredients, not dishes that contain them (L10): cheese, no kind named (FNDDS); table salt (SR Legacy)
  cheese: [2705704],
  salt: [173468],
};

/**
 * Plain cooked grains: names, the entries cooked without salt, and the ones for "salted" (SR Legacy; FNDDS where it
 * has no salted entry). Names are query keys, matched without "cooked", "plain" or "steamed".
 */
const GRAINS: { names: string[]; plain: number[]; salted: number[] }[] = [
  { names: ["rice"], plain: [168878, 169704], salted: [169753, 2708414] },
  // USDA has no jasmine or basmati entry; both are long-grain white rice.
  { names: ["white rice", "long grain rice", "long grain white rice", "jasmine rice", "basmati rice", "white jasmine rice", "white basmati rice"], plain: [168878], salted: [169753] },
  { names: ["brown rice", "long grain brown rice", "brown basmati rice", "brown jasmine rice"], plain: [169704], salted: [2708414] },
  { names: ["sushi rice", "short grain rice", "short grain white rice"], plain: [168882], salted: [169753] },
  { names: ["sticky rice", "glutinous rice"], plain: [169711], salted: [2708422] },
  { names: ["wild rice"], plain: [168897], salted: [2708424] },
  {
    names: ["pasta", "spaghetti", "macaroni", "elbow macaroni", "penne", "penne pasta", "rotini", "fusilli", "rigatoni", "linguine", "fettuccine", "angel hair", "angel hair pasta", "farfalle", "bow tie pasta", "white pasta", "spaghetti noodle", "pasta noodle"],
    plain: [169737],
    salted: [169751],
  },
  { names: ["whole wheat pasta", "whole wheat spaghetti", "whole wheat penne"], plain: [168910], salted: [2708358] },
  { names: ["whole grain pasta", "whole grain spaghetti"], plain: [168916], salted: [2708358] },
  { names: ["noodle", "egg noodle"], plain: [169732], salted: [168919] },
  { names: ["rice noodle"], plain: [168914], salted: [2708356] },
  { names: ["oatmeal", "cooked oat", "cooked rolled oat", "porridge"], plain: [173905], salted: [171675] },
  { names: ["quinoa"], plain: [168917], salted: [2708400] },
  { names: ["couscous"], plain: [169700], salted: [2708441] },
  { names: ["bulgur", "bulgur wheat"], plain: [170287], salted: [2708438] },
  { names: ["barley", "pearl barley", "pearled barley"], plain: [170285], salted: [2708361] },
  { names: ["millet"], plain: [168871], salted: [2708377] },
  { names: ["buckwheat", "buckwheat groat", "kasha"], plain: [170686], salted: [2708362] },
  // Polenta is corn grits; USDA's own cornmeal mush has no entry without salt.
  { names: ["grit", "corn grit"], plain: [171655], salted: [171671] },
  { names: ["polenta", "yellow grit"], plain: [171672], salted: [171673] },
  { names: ["cream of wheat"], plain: [171657], salted: [173915] },
];
for (const g of GRAINS) {
  for (const name of g.names) {
    COMMON_FORM_IDS[name] = g.plain;
    COMMON_FORM_IDS[`salted ${name}`] = g.salted;
  }
}
/** Other plain entries cooked with salt: FNDDS without added fat or not specified, and unenriched SR Legacy ones. */
const OTHER_SALTED = [2708402, 2708403, 2708408, 2708409, 2708423, 2708357, 2708352, 2708353, 2708380, 2708399, 2708440, 2708363, 2708364, 2708365, 2708373, 2708374, 2708433, 2708434, 168935, 172014, 169762];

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
  const grains = GRAINS.flatMap((g) => g.names);
  const saltedGrainIds = [...new Set([...GRAINS.flatMap((g) => g.salted), ...OTHER_SALTED])];
  fs.writeFileSync(dataPath, `${JSON.stringify({ queries: COMMON_FORM_IDS, grains, saltedGrainIds, foods }, null, 2)}\n`);
  console.log(`Saved ${ids.length} foods to ${path.relative(root, dataPath)}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
