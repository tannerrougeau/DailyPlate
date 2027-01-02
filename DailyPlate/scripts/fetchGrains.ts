/**
 * Refresh src/data/grains.json from USDA FoodData Central (G7): calories and cup weights of each grain, dry and cooked.
 * Usage: npx tsx scripts/fetchGrains.ts. Needs USDA_API_KEY in DailyPlate/.env. Never runs in the app.
 */
import fs from "node:fs";
import path from "node:path";
import { energyAmount, fetchFood, portionGrams, readKey, root } from "./usdaClient";

/** USDA's dry and cooked entry of each grain. Farro has no cooked entry of its own, so it uses spelt's, a close relative. */
const GRAINS: Record<string, [dry: number, cooked: number]> = {
  rice: [168877, 168878],
  "brown rice": [169703, 169704],
  "wild rice": [169726, 168897],
  pasta: [169736, 169737],
  "whole wheat pasta": [169738, 168910],
  "egg noodles": [169731, 169732],
  "rice noodles": [169742, 168914],
  soba: [168906, 168907],
  oats: [173904, 173905],
  quinoa: [168874, 168917],
  couscous: [169699, 169700],
  bulgur: [170688, 170287],
  barley: [170284, 170285],
  millet: [169702, 168871],
  farro: [169745, 169746],
  buckwheat: [170685, 170686],
  amaranth: [170682, 170683],
  teff: [169747, 168918],
  grits: [171654, 171655],
  farina: [171658, 171659],
};

const key = readKey();
const side = async (fdcId: number) => {
  const food = await fetchFood(key, fdcId);
  // Pasta has a cup weight per shape: penne is a middle one. "1 cup, dry, yields" isn't a cup.
  const cup = portionGrams(food.foodPortions, /cup penne/) ?? portionGrams(food.foodPortions, /\bcup\b(?!.*yields)/);
  return { fdcId, description: food.description, kcal: energyAmount(food), cupGrams: cup == null ? null : Math.round(cup) };
};
const entries = await Promise.all(Object.entries(GRAINS).map(async ([id, [dry, cooked]]) => [id, { dry: await side(dry), cooked: await side(cooked) }] as const));
fs.writeFileSync(path.join(root, "src", "data", "grains.json"), `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`);
for (const [id, g] of entries) console.log(id, g.dry.kcal, g.dry.cupGrams, g.cooked.kcal, g.cooked.cupGrams, (g.dry.kcal! / g.cooked.kcal!).toFixed(2), "|", g.dry.description, "|", g.cooked.description);
