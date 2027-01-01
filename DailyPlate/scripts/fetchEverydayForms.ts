/**
 * Build src/data/everydayForms.json: the choices shown for a described food (B1, B4), best match first, in different
 * forms or preparations. Labels are ours; names and nutrition come from USDA FoodData Central (P1).
 *
 * Usage: npm run everydayForms:fetch (reads USDA_API_KEY from DailyPlate/.env). Portions are kept too, so
 * showing the choices needs no lookups.
 */
import fs from "node:fs";
import path from "node:path";
import { normalizeUsda, usdaPortions } from "../src/server/foodSources";
import { usdaMicros } from "../src/utils/usdaNutrients";
import { energyAmount, fetchFood, NUTRIENT, nutrientAmount, readKey, root, sleep } from "./usdaClient";

type Form = [id: number, label: string];
/** Breast meat cooked without added fat (SR Legacy), and rotisserie breast without skin (FNDDS). */
const GRILLED: Form = [171534, "Grilled chicken breast"];
const PULLED: Form = [171478, "Pulled chicken breast"];
const ROTISSERIE: Form = [2705964, "Rotisserie chicken breast"];
const BREADED: Form = [2706089, "Breaded chicken fillet"];

const SOURDOUGH = 172675;
/** USDA weighs only one 139 g slice of its bread that "includes sourdough"; its survey entry for the same bread has small, medium and large ones. */
const PORTIONS_OF: Record<number, number> = { [SOURDOUGH]: 2707610 };

/** Query key (singular, lower case) → choices. */
const FORMS: Record<string, Form[]> = {
  // USDA's "Barbecue chicken" is 70% chicken and 30% barbecue sauce, the teriyaki one 90% and 10%: both have their sauce.
  "barbecue chicken": [[2706434, "BBQ chicken"], PULLED, GRILLED, ROTISSERIE, BREADED],
  "teriyaki chicken": [[2706433, "Teriyaki chicken"], GRILLED, PULLED, ROTISSERIE, BREADED],
  // USDA has buffalo wings but no buffalo chicken.
  "buffalo chicken": [GRILLED, PULLED, BREADED, ROTISSERIE],
  "sandwich bread": [[2707598, "White bread"], [2707709, "Whole wheat bread"], [2707777, "Multigrain bread"], [SOURDOUGH, "Sourdough or French bread"]],
  // Named breads (B1): only that form, in USDA's slice sizes. USDA's ciabatta is its Italian bread.
  "sourdough bread": [[SOURDOUGH, "Sourdough"]],
  "french bread": [[SOURDOUGH, "French bread"]],
  "ciabatta bread": [[2707614, "Ciabatta"]],
  "italian bread": [[2707614, "Italian bread"]],
  "rye bread": [[2707755, "Rye bread"]],
  "pumpernickel bread": [[2707760, "Pumpernickel"]],
  "white bread": [[2707598, "White bread"]],
  "whole wheat bread": [[2707709, "Whole wheat bread"]],
  "multigrain bread": [[2707777, "Multigrain bread"]],
  avocado: [[2709223, "Avocado"], [2709307, "Guacamole"], [171706, "California avocado"], [171707, "Florida avocado"]],
  lettuce: [[2709789, "Lettuce"], [2709590, "Romaine"], [2709614, "Spinach"], [2709792, "Mixed greens"], [2709791, "Arugula"]],
  tomato: [[2709719, "Tomato"], [1999634, "Roma tomato"], [2709721, "Cooked tomato"], [2709722, "Canned tomato"]],
  onion: [[2709795, "Onion"], [790577, "Red onion"], [2709950, "Cooked onion"], [2709794, "Green onion"]],
  "cheddar cheese": [[2705709, "Cheddar"], [2705764, "American"], [746767, "Swiss"], [2705733, "Provolone"]],
  butter: [[2710154, "Butter"], [2710157, "Light butter"], [2710156, "Tub butter"], [2710158, "Margarine"]],
  // The sauces themselves (B5).
  "barbecue sauce": [[2709750, "BBQ sauce"]],
  "teriyaki sauce": [[2707445, "Teriyaki sauce"]],
  "buffalo sauce": [[2709751, "Buffalo sauce"]],
};

async function main() {
  const key = readKey();
  const foods: Record<string, unknown> = {};
  const portions: Record<string, unknown> = {};
  for (const id of new Set(Object.values(FORMS).flatMap((f) => f.map(([id]) => id)))) {
    const raw = await fetchFood(key, id);
    // The details list nutrients differently from the search that normalizeUsda reads.
    const values = [[1008, energyAmount(raw)], ...[NUTRIENT.protein, NUTRIENT.carbs, NUTRIENT.fat].map((n, i) => [[1003, 1005, 1004][i], nutrientAmount(raw, n)])];
    const food = normalizeUsda({
      fdcId: id,
      description: raw.description!,
      dataType: raw.dataType,
      foodNutrients: values.flatMap(([nutrientId, value]) => (value == null ? [] : [{ nutrientId: nutrientId!, value }])),
    });
    if (!food) throw new Error(`USDA food ${id} has no calories or protein`);
    const { fiber, micros } = usdaMicros(raw.foodNutrients);
    foods[String(id)] = { ...food, fiber: food.fiber ?? fiber ?? undefined, micros: { ...food.micros, ...micros } };
    portions[String(id)] = await usdaPortions(String(PORTIONS_OF[id] ?? id), key);
    console.log(`${id} ${food.name} ${food.calories}`);
    await sleep(150);
  }
  const forms = Object.fromEntries(Object.entries(FORMS).map(([k, list]) => [k, list.map(([id, label]) => ({ id: String(id), label }))]));
  fs.writeFileSync(path.join(root, "src", "data", "everydayForms.json"), `${JSON.stringify({ forms, foods, portions }, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
