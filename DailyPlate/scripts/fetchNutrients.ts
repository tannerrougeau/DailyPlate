/**
 * One-time USDA fetch for Day details (N1): vitamins, minerals, sodium, saturated fat and added sugar per
 * 100 g, by USDA number, for every stored ingredient and quick estimate. Writes src/data/nutrients.json.
 * A nutrient USDA doesn't report is left out, never written as 0. ingredients.json isn't touched.
 *
 * Usage: npm run nutrients:fetch
 */
import fs from "node:fs";
import path from "node:path";
import { nutrientAmount, readKey, root } from "./usdaClient";

type Food = { fdcId: number; description?: string; dataType?: string; foodNutrients?: Array<Record<string, unknown>> };
type Source = { id: string; fdcId?: number | null; parts?: { fdcId: number }[] };

const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, "src/data", file), "utf8")) as Source[];

/** USDA nutrient ids, best first. */
const IDS: Record<string, number[]> = {
  calcium: [1087],
  iron: [1089],
  potassium: [1092],
  magnesium: [1090],
  zinc: [1095],
  vitaminA: [1106], // mcg RAE
  vitaminC: [1162],
  vitaminD: [1114], // mcg (D2 + D3)
  vitaminE: [1109], // alpha-tocopherol
  vitaminK: [1185], // phylloquinone
  vitaminB12: [1178],
  folate: [1190, 1177], // DFE; total folate is the same number when no folic acid was added
  sodium: [1093],
  saturatedFat: [1258],
};
const TOTAL_SUGAR = [2000, 1063];

/** Newer "Foundation" entries test fewer nutrients; gaps come from the older SR Legacy entry for the same food. */
const FULLER_ENTRY: Record<number, number> = {
  334194: 171986, // tuna, light, canned in water
  330137: 170894, // Greek yogurt, plain, nonfat
  328841: 172182, // cottage cheese, 2%
  1750340: 171688, // apple, with skin
  2346411: 171711, // blueberries
  2685575: 170383, // Brussels sprouts
  2346405: 169988, // celery
  2346406: 168409, // cucumber, with peel
  1104647: 169230, // garlic
  2685573: 169986, // cauliflower
  328637: 173414, // cheddar
  746767: 171251, // Swiss
  326698: 172234, // yellow mustard
  746777: 174524, // salsa
};

/**
 * USDA doesn't report added sugar for generic foods. Added sugar is sugar put in while processing or
 * preparing a food (21 CFR 101.9(c)(6)(iii)), so a plain food has none...
 */
const NO_ADDED_SUGAR = new Set(
  `turkey-ground-93-raw beef-ground-93-raw chicken-breast-raw chicken-ground-raw chicken-breast-roasted
  chicken-thigh-raw-skin sirloin-raw salmon-raw salmon-cooked tuna-canned-water egg-whole-raw egg-white-raw
  turkey-patty-raw rice-white-cooked oats-dry pasta-dry broccoli-cooked green-beans-cooked sesame olive-oil butter chia
  greek-nonfat greek-cup cottage-lowfat cottage-cup milk-2 milk-fat-free water salt chili-powder cinnamon cumin
  garlic-powder italian-herbs oregano paprika ginger almonds peanuts cashews pecans walnuts apple-raw banana-raw
  asparagus-raw avocado-raw potato-raw hash-brown sweet-potato-raw spinach-raw lettuce-raw pepper-raw berries
  strawberries black-beans chickpeas edamame brussels carrot-raw celery-raw tomato-raw cucumber-raw onion-raw
  garlic-raw corn frozen-veg zucchini-raw mushroom-raw pineapple mango cauliflower-raw broccoli-raw cheddar
  pepper-jack gruyere swiss mozzarella babybel feta parmesan cocoa coconut cornstarch lemon-juice lemon-zest
  herbs-fresh chives capers olives jalapeno seaweed black-pepper`.split(/\s+/),
);
/** ...and in sugar, syrup, honey and cola all of the sugar counts as added. */
const ALL_SUGAR_ADDED = new Set(["sugar", "honey", "maple", "soda"]);

async function fetchFoods(key: string, ids: number[]): Promise<Food[]> {
  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods?api_key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fdcIds: ids, format: "full" }),
  });
  if (!res.ok) throw new Error(`USDA foods failed (${res.status})`);
  return (await res.json()) as Food[];
}

const round = (n: number) => Number(n.toPrecision(4));

const ingredients = read("ingredients.json");
const foods = [...ingredients, ...read("quickEstimates.json")];
/** Used by name in dayNutrients.ts: "Soy sauce (low-sodium)" shares its calories with regular soy sauce. */
const LOW_SODIUM_SOY = 172473;
const wanted = [...new Set([LOW_SODIUM_SOY, ...foods.flatMap((f) => [f.fdcId, ...(f.parts ?? []).map((p) => p.fdcId)])])].filter(
  (id): id is number => id != null,
);
const all = [...new Set([...wanted, ...Object.values(FULLER_ENTRY)])];
const key = readKey();
const batches = Array.from({ length: Math.ceil(all.length / 20) }, (_, i) => all.slice(i * 20, i * 20 + 20));
const byId = new Map((await Promise.all(batches.map((b) => fetchFoods(key, b)))).flat().map((f) => [f.fdcId, f]));

const missing = all.filter((id) => !byId.has(id));
if (missing.length) throw new Error(`USDA returned nothing for ${missing.join(", ")}`);

const amount = (id: number, ids: number[]) => {
  for (const n of ids) {
    const v = nutrientAmount(byId.get(id)!, n);
    if (v != null) return v;
  }
  return null;
};
const out: Record<string, Record<string, number>> = {};
for (const id of wanted.sort((a, b) => a - b)) {
  const row: Record<string, number> = {};
  const fuller = FULLER_ENTRY[id];
  for (const [name, ids] of Object.entries(IDS)) {
    const v = amount(id, ids) ?? (fuller ? amount(fuller, ids) : null);
    if (v != null) row[name] = round(Math.max(0, v));
  }
  const names = ingredients.filter((f) => f.fdcId === id).map((f) => f.id);
  if (names.some((n) => NO_ADDED_SUGAR.has(n))) row.addedSugar = 0;
  if (names.some((n) => ALL_SUGAR_ADDED.has(n))) {
    const sugar = amount(id, TOTAL_SUGAR);
    if (sugar != null) row.addedSugar = round(sugar);
  }
  out[id] = row;
}
const lines = Object.entries(out).map(([id, row]) => `  "${id}": ${JSON.stringify(row)}`);
fs.writeFileSync(path.join(root, "src/data/nutrients.json"), `{\n${lines.join(",\n")}\n}\n`);

console.log(`${wanted.length} foods written.`);
for (const [a, b] of Object.entries(FULLER_ENTRY)) {
  console.log(`  ${byId.get(Number(a))?.description}  <-  ${byId.get(b)?.description} (${byId.get(b)?.dataType})`);
}
for (const name of [...Object.keys(IDS), "addedSugar"]) {
  const gaps = ingredients.filter((f) => f.fdcId != null && out[f.fdcId]![name] == null).map((f) => f.id);
  console.log(`${name}: ${gaps.length} ingredients not reported ${gaps.join(" ")}`);
}
