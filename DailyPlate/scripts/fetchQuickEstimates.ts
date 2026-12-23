/**
 * F6: fill src/data/quickEstimates.json with USDA generic entries for bought-meal quick estimates
 * (restaurant mains, sides and sauces). Each item names the words its USDA description must contain
 * and the USDA portion to use; nothing is typed by hand. Items with no confident match are left out
 * and listed at the end.
 *
 * Usage: npm run usda:estimates   (reads USDA_API_KEY from .env; run once, then commit the JSON)
 */
import fs from "node:fs";
import path from "node:path";
import { energyAmount, fetchFood, NUTRIENT, nutrientAmount, readKey, root, searchFoods, sleep } from "./usdaClient";

/** "part": a USDA entry used only inside a combo (e.g. the tortilla of a burrito); not offered alone. */
type Kind = "main" | "side" | "sauce" | "part";
type Place = "fast_food" | "mexican" | "pizza" | "deli" | "asian" | "sit_down";

type Item = {
  id: string;
  label: string;
  kind: Kind;
  /** Where it's offered (mains); sides and sauces are offered everywhere. */
  places?: Place[];
  query: string;
  /** Every word must appear in the USDA description (case-insensitive). */
  must: string[];
  /** At least one of these must appear. */
  mustAny?: string[];
  /** Words that rule a description out. */
  not?: string[];
  /** The USDA portion to use, matched against its description. */
  portion: RegExp;
  /** What one portion is called in the app; defaults to USDA's own portion name. */
  unitLabel?: string;
  /** A fixed USDA entry, when search can't tell the right one apart. */
  fdcId?: number;
  /** Shown name for the USDA portion when USDA's own name has a brand in it. */
  portionName?: string;
  /** Use this many of the USDA portion (e.g. 6 sushi pieces). */
  count?: number;
};

const SR = ["SR Legacy"];
const ALL = ["SR Legacy", "Survey (FNDDS)"];

const ITEMS: Item[] = [
  // Fast food
  { id: "hamburger", label: "Hamburger", kind: "main", places: ["fast_food"], query: "Fast foods hamburger single regular patty plain", must: ["hamburger", "single", "plain"], not: ["double", "large", "condiments"], portion: /sandwich|item/, unitLabel: "1 burger" },
  { id: "cheeseburger", label: "Cheeseburger", kind: "main", places: ["fast_food"], query: "Fast foods cheeseburger single regular patty plain", must: ["cheeseburger", "single", "plain"], not: ["double", "large", "bacon"], portion: /sandwich|item/, unitLabel: "1 burger" },
  { id: "double-cheeseburger", label: "Double cheeseburger", kind: "main", places: ["fast_food"], query: "Fast foods cheeseburger double regular patty plain", must: ["cheeseburger", "double"], not: ["triple", "bacon"], portion: /sandwich|item/, unitLabel: "1 burger" },
  { id: "chicken-sandwich-fried", label: "Fried chicken sandwich", kind: "main", places: ["fast_food"], query: "Fast foods chicken fillet sandwich plain", must: ["chicken", "sandwich"], not: ["grilled", "salad"], portion: /sandwich|item/, unitLabel: "1 sandwich" },
  { id: "chicken-sandwich-grilled", label: "Grilled chicken sandwich", kind: "main", places: ["fast_food", "deli"], query: "Fast foods grilled chicken filet sandwich", must: ["grilled", "chicken", "sandwich"], portion: /sandwich|item/, unitLabel: "1 sandwich" },
  { id: "nuggets", label: "Chicken nuggets (6)", kind: "main", places: ["fast_food"], query: "Fast foods chicken breaded and fried boneless pieces plain", must: ["chicken", "boneless", "pieces"], portion: /6 pieces|serving/, unitLabel: "6 pieces" },
  { id: "fried-chicken-breast", label: "Fried chicken breast", kind: "main", places: ["fast_food"], query: "Fast Foods Fried Chicken Breast meat and skin and breading", must: ["fried chicken", "breast", "skin"], not: ["skinless"], portion: /breast|piece/, unitLabel: "1 breast" },
  { id: "fried-chicken-drumstick", label: "Fried chicken drumstick", kind: "main", places: ["fast_food"], query: "Fast Foods Fried Chicken Drumstick meat and skin with breading", must: ["fried chicken", "drumstick", "skin"], not: ["skinless"], portion: /drumstick|piece/, unitLabel: "1 drumstick" },
  { id: "hot-dog", label: "Hot dog", kind: "main", places: ["fast_food"], query: "Frankfurter or hot dog sandwich plain on white bun", must: ["hot dog", "sandwich"], not: ["chili", "cheese", "corn dog"], portion: /sandwich|item|hot dog/ },
  { id: "breakfast-sandwich", label: "Egg, cheese and sausage muffin", kind: "main", places: ["fast_food"], query: "Fast foods english muffin with egg cheese and sausage", must: ["english muffin", "egg", "cheese", "sausage"], portion: /sandwich|item/, unitLabel: "1 sandwich" },
  // Mexican
  { id: "burrito-beef", label: "Beef burrito", kind: "main", places: ["mexican"], query: "Fast foods burrito with beans cheese and beef", must: ["burrito", "beef"], portion: /burrito|item|piece/, unitLabel: "1 burrito" },
  { id: "burrito-bowl", label: "Chicken burrito bowl", kind: "main", places: ["mexican"], query: "Burrito bowl chicken", must: ["burrito bowl", "chicken"], portion: /item|bowl/ },
  { id: "burrito-bean", label: "Bean and cheese burrito", kind: "main", places: ["mexican"], query: "Fast foods burrito with beans and cheese", must: ["burrito", "beans", "cheese"], not: ["beef", "chicken", "chili"], portion: /burrito|item|piece/, unitLabel: "1 burrito" },
  { id: "taco-beef", label: "Beef taco", kind: "main", places: ["mexican"], query: "Fast foods taco with beef cheese and lettuce hard shell", must: ["taco", "beef"], not: ["salad"], portion: /taco|item|piece/, unitLabel: "1 taco" },
  { id: "taco-chicken", label: "Chicken taco", kind: "main", places: ["mexican"], query: "Fast foods taco with chicken lettuce and cheese soft", must: ["taco", "chicken"], not: ["salad"], portion: /taco|item|piece/, unitLabel: "1 taco" },
  { id: "quesadilla", label: "Chicken quesadilla", kind: "main", places: ["mexican"], query: "Fast foods quesadilla with chicken", must: ["quesadilla", "chicken"], portion: /quesadilla|item|piece/, unitLabel: "1 quesadilla" },
  { id: "nachos", label: "Nachos with cheese", kind: "main", places: ["mexican"], query: "Fast foods nachos with cheese", must: ["nachos", "cheese"], not: ["beef", "beans", "jalapeno"], portion: /portion|serving|order|cup/, unitLabel: "1 order" },
  // Pizza
  { id: "pizza-cheese", label: "Cheese pizza (1 slice)", kind: "main", places: ["pizza"], query: "Fast foods pizza chain 14 inch pizza cheese topping regular crust", must: ["pizza", "cheese topping", "regular crust"], portion: /slice/, unitLabel: "1 slice" },
  { id: "pizza-pepperoni", label: "Pepperoni pizza (1 slice)", kind: "main", places: ["pizza"], query: "Fast foods pizza chain 14 inch pizza pepperoni topping regular crust", must: ["pizza", "pepperoni", "regular crust"], portion: /slice/, unitLabel: "1 slice" },
  { id: "pizza-cheese-thin", label: "Thin-crust cheese pizza (1 slice)", kind: "main", places: ["pizza"], query: "Fast foods pizza chain 14 inch pizza cheese topping thin crust", must: ["pizza", "cheese topping", "thin crust"], portion: /slice/, unitLabel: "1 slice" },
  { id: "pizza-pepperoni-thin", label: "Thin-crust pepperoni pizza (1 slice)", kind: "main", places: ["pizza"], query: "Fast foods pizza chain 14 inch pizza pepperoni topping thin crust", must: ["pizza", "pepperoni", "thin crust"], portion: /slice/, unitLabel: "1 slice" },
  // Deli / sandwich
  { id: "sub-turkey", label: "Turkey sub (6\")", kind: "main", places: ["deli"], query: "Fast foods submarine sandwich turkey on white bread with lettuce and tomato", must: ["submarine", "turkey"], portion: /sandwich|item|6/, unitLabel: "1 six-inch sub" },
  { id: "sub-ham", label: "Ham sub (6\")", kind: "main", places: ["deli"], query: "Fast foods submarine sandwich ham on white bread with lettuce and tomato", must: ["submarine", "ham"], not: ["cold cut"], portion: /sandwich|item|6/, unitLabel: "1 six-inch sub" },
  { id: "sub-tuna", label: "Tuna sub (6\")", kind: "main", places: ["deli"], query: "Fast foods submarine sandwich tuna on white bread with lettuce and tomato", must: ["submarine", "tuna"], portion: /sandwich|item|6/, unitLabel: "1 six-inch sub" },
  { id: "blt", label: "BLT sandwich", kind: "main", places: ["deli"], query: "Bacon lettuce and tomato sandwich on white bread", must: ["bacon", "lettuce", "tomato", "sandwich"], not: ["cheese", "chicken"], portion: /sandwich|sub/, unitLabel: "1 sandwich" },
  // Asian takeout
  { id: "general-tso", label: "General Tso's chicken", kind: "main", places: ["asian"], query: "Restaurant Chinese General tsos chicken", must: ["general tso"], portion: /cup|order|serving/, unitLabel: "1 cup" },
  { id: "orange-chicken", label: "Orange chicken", kind: "main", places: ["asian"], query: "Restaurant Chinese orange chicken", must: ["orange chicken"], portion: /cup|order|serving/, unitLabel: "1 cup" },
  { id: "fried-rice", label: "Fried rice", kind: "main", places: ["asian"], query: "Restaurant Chinese fried rice without meat", must: ["fried rice"], portion: /cup/, unitLabel: "1 cup" },
  { id: "lo-mein", label: "Lo mein", kind: "main", places: ["asian"], query: "Restaurant Chinese vegetable lo mein without meat", must: ["lo mein"], portion: /cup/, unitLabel: "1 cup" },
  { id: "pad-thai", label: "Pad thai with chicken", kind: "main", places: ["asian"], query: "Pad Thai with chicken", must: ["pad thai", "chicken"], portion: /cup/, unitLabel: "1 cup" },
  { id: "california-roll", label: "California roll (6 pieces)", kind: "main", places: ["asian"], query: "Sushi roll California", must: ["sushi", "california"], portion: /piece/, unitLabel: "6 pieces", count: 6 },
  { id: "salmon-roll", label: "Salmon roll (6 pieces)", kind: "main", places: ["asian"], query: "Sushi roll salmon", must: ["sushi", "salmon"], not: ["avocado", "cream cheese"], portion: /piece/, unitLabel: "6 pieces", count: 6 },
  { id: "teriyaki-chicken", label: "Teriyaki chicken", kind: "main", places: ["asian"], query: "Chicken teriyaki", must: ["chicken", "teriyaki"], not: ["rice", "sandwich", "bowl", "sub"], portion: /cup/, unitLabel: "1 cup" },
  // Sit-down
  // Generic grilled steak entries are raw cuts or 3 oz; this SR Legacy family-restaurant entry is a served steak.
  { id: "steak", label: "Grilled sirloin steak", kind: "main", places: ["sit_down"], query: "grilled sirloin steak", fdcId: 167670, must: ["sirloin", "steak"], portion: /steak/ },
  { id: "salmon", label: "Salmon fillet", kind: "main", places: ["sit_down"], query: "Salmon baked or broiled", must: ["salmon"], not: ["smoked", "canned", "patty", "roll", "salad", "fish oil", "raw", "sushi"], portion: /fillet|oz/ },
  { id: "spaghetti-meat", label: "Spaghetti with meat sauce", kind: "main", places: ["sit_down"], query: "Spaghetti with tomato sauce and meat", must: ["spaghetti", "meat"], not: ["meatballs", "canned"], portion: /cup|serving/, unitLabel: "1 cup" },
  // USDA has no "fettuccine Alfredo"; FNDDS's restaurant pasta with cream sauce is that dish (the search
  // only finds Alfredo sauces and the dry mix).
  // A restaurant pasta plate is about 2 cups.
  { id: "fettuccine-alfredo", label: "Fettuccine Alfredo", kind: "main", places: ["sit_down"], query: "Pasta with cream sauce restaurant", fdcId: 2708855, must: ["pasta", "cream sauce"], portion: /^1 cup/, unitLabel: "2 cups", count: 2 },
  // The Caesar salad and wrap are combos with Caesar dressing (below); these are their salad parts.
  { id: "caesar-salad-plate", label: "Chicken Caesar salad, no dressing", kind: "part", query: "Chicken caesar salad", fdcId: 2706818, must: ["caesar", "chicken"], portion: /^1 salad$/ },
  { id: "caesar-salad-cup", label: "Chicken Caesar salad, no dressing (1 cup)", kind: "part", query: "Chicken caesar salad", fdcId: 2706818, must: ["caesar", "chicken"], portion: /^1 cup$/ },
  // USDA has only a 1-cup portion; an entrée salad is about 3 cups.
  { id: "cobb-salad", label: "Cobb salad", kind: "main", places: ["sit_down"], query: "Cobb salad", must: ["cobb"], portion: /cup/, unitLabel: "3 cups", count: 3 },
  { id: "fried-fish", label: "Fried fish fillet", kind: "main", places: ["sit_down", "fast_food"], query: "Restaurant family style fish fillet battered or breaded fried", must: ["fish", "fried"], not: ["sandwich", "sticks"], portion: /fillet|piece|serving/, unitLabel: "1 fillet" },
  // Parts of combos (not offered alone)
  { id: "flour-tortilla-xl", label: "Flour tortilla (extra large)", kind: "part", query: "Tortilla flour", fdcId: 2707824, must: ["tortilla", "flour"], portion: /extra large/ },
  { id: "flour-tortilla-large", label: "Flour tortilla (large)", kind: "part", query: "Tortilla flour", fdcId: 2707824, must: ["tortilla", "flour"], portion: /^1 large$/ },
  { id: "grilled-chicken", label: "Grilled chicken breast", kind: "part", query: "Chicken breast grilled without sauce skin not eaten", fdcId: 2705968, must: ["chicken breast", "grilled"], portion: /small breast/ },
  // Sides
  { id: "fries", label: "French fries (medium)", kind: "side", query: "Fast foods potato french fried in vegetable oil", must: ["french fried"], not: ["home", "frozen"], portion: /medium/, unitLabel: "1 medium order" },
  { id: "onion-rings", label: "Onion rings", kind: "side", query: "Fast foods onion rings breaded and fried", must: ["onion rings"], portion: /portion|order|serving|rings/, unitLabel: "1 order" },
  { id: "side-salad", label: "Side salad, no dressing", kind: "side", query: "Lettuce salad made with lettuce tomato and or carrots no dressing", must: ["salad", "no dressing"], not: ["chicken", "cheese", "pasta", "egg", "shrimp", "turkey", "potato", "fruit"], portion: /cup|salad/, portionName: "1 side salad" },
  { id: "coleslaw", label: "Coleslaw", kind: "side", query: "Fast foods coleslaw", must: ["coleslaw"], portion: /cup|serving/, unitLabel: "1 side" },
  { id: "rice", label: "White rice", kind: "side", query: "Rice white long-grain regular enriched cooked", must: ["rice", "white", "cooked"], not: ["fried", "glutinous"], portion: /cup/, unitLabel: "1 cup" },
  { id: "chips-salsa", label: "Tortilla chips", kind: "side", query: "Snacks tortilla chips plain white corn", must: ["tortilla chips", "plain"], portion: /oz|serving/, unitLabel: "1 oz" },
  { id: "mashed-potatoes", label: "Mashed potatoes", kind: "side", query: "White potato mashed NFS", must: ["potato", "mashed"], not: ["dehydrated", "flakes", "sweet", "puffs", "casserole"], portion: /cup|serving/ },
  // Sauces and extras
  { id: "ketchup", label: "Ketchup", kind: "sauce", query: "Catsup", must: ["catsup"], not: ["low sodium"], portion: /tbsp|tablespoon|packet/, unitLabel: "1 tbsp" },
  { id: "ranch", label: "Ranch dressing", kind: "sauce", query: "Salad dressing ranch dressing regular", must: ["ranch"], not: ["fat-free", "reduced", "light"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "mayo", label: "Mayonnaise", kind: "sauce", query: "Salad dressing mayonnaise regular", must: ["mayonnaise", "regular"], not: ["light", "fat-free", "reduced"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "bbq", label: "BBQ sauce", kind: "sauce", query: "Sauce barbecue", must: ["barbecue"], portion: /tbsp|tablespoon|cup/, unitLabel: "1 tbsp" },
  { id: "caesar-dressing", label: "Caesar dressing", kind: "sauce", query: "Salad dressing caesar dressing regular", fdcId: 169055, must: ["caesar"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "italian-dressing", label: "Italian dressing", kind: "sauce", query: "Salad dressing italian dressing commercial regular", fdcId: 171019, must: ["italian"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "blue-cheese-dressing", label: "Blue cheese dressing", kind: "sauce", query: "Salad dressing blue or roquefort cheese dressing commercial regular", fdcId: 173562, must: ["blue"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "thousand-island", label: "Thousand Island dressing", kind: "sauce", query: "Salad dressing thousand island commercial regular", fdcId: 171402, must: ["thousand island"], portion: /2 tbsp/, unitLabel: "2 tbsp" },
  { id: "vinaigrette", label: "Vinaigrette (oil and vinegar)", kind: "sauce", query: "Salad dressing home recipe vinegar and oil", fdcId: 171417, must: ["vinegar and oil"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "honey-mustard", label: "Honey mustard", kind: "sauce", query: "Salad dressing honey mustard dressing", must: ["honey", "mustard"], not: ["reduced", "fat-free", "light"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "sour-cream", label: "Sour cream", kind: "sauce", query: "Cream sour cultured", must: ["sour", "cultured"], not: ["reduced", "light", "fat free", "imitation"], portion: /tbsp|tablespoon/, unitLabel: "1 tbsp" },
  { id: "guacamole", label: "Guacamole", kind: "sauce", query: "Guacamole", must: ["guacamole"], portion: /tbsp|tablespoon|cup/, unitLabel: "2 tbsp" },
  { id: "queso", label: "Queso (cheese dip)", kind: "sauce", query: "Dip cheese queso", must: ["cheese"], not: ["cream cheese", "cottage", "bean"], portion: /tbsp|tablespoon/, unitLabel: "2 tbsp" },
  { id: "salsa", label: "Salsa", kind: "sauce", query: "Sauce salsa ready-to-serve", must: ["salsa"], portion: /tbsp|tablespoon|cup/, unitLabel: "2 tbsp" },
  { id: "extra-cheese", label: "Extra cheese (1 slice)", kind: "sauce", query: "Cheese cheddar sliced", must: ["cheddar"], not: ["reduced", "low", "nonfat", "soup", "sauce"], portion: /slice/, unitLabel: "1 slice" },
];

/** Mains built from two or three USDA entries; each part uses `times` of that entry's portion. */
type Combo = { id: string; label: string; places: Place[]; unitLabel: string; parts: { id: string; times: number }[] };

const COMBOS: Combo[] = [
  { id: "chicken-burrito", label: "Chicken burrito", places: ["mexican"], unitLabel: "1 burrito", parts: [{ id: "burrito-bowl", times: 1 }, { id: "flour-tortilla-xl", times: 1 }] },
  // A salad plate with 2 tbsp of Caesar dressing.
  { id: "chicken-caesar-salad", label: "Chicken Caesar salad", places: ["sit_down", "deli"], unitLabel: "1 salad", parts: [{ id: "caesar-salad-plate", times: 1 }, { id: "caesar-dressing", times: 2 }] },
  // About 2 cups of the salad fills a large (10") tortilla, with 2 tbsp of Caesar dressing.
  { id: "chicken-caesar-wrap", label: "Chicken Caesar wrap", places: ["deli"], unitLabel: "1 wrap", parts: [{ id: "caesar-salad-cup", times: 2 }, { id: "flour-tortilla-large", times: 1 }, { id: "caesar-dressing", times: 2 }] },
  { id: "chicken-alfredo", label: "Chicken Alfredo", places: ["sit_down"], unitLabel: "2 cups pasta + 1 chicken breast", parts: [{ id: "fettuccine-alfredo", times: 1 }, { id: "grilled-chicken", times: 1 }] },
];

type Saved = {
  id: string;
  label: string;
  kind: Kind;
  places?: Place[];
  fdcId: number;
  usda: { description: string; dataType?: string };
  per100g: Record<"calories" | "protein" | "carbs" | "fat" | "fiber", number>;
  portion: { label: string; grams: number; usda: string };
};

/** A combo's entry: both USDA entries listed, nutrition per 100 g of the combined weight. */
function buildCombo(combo: Combo, saved: Saved[]): unknown | string {
  const parts = combo.parts.map((p) => ({ ...p, item: saved.find((s) => s.id === p.id) }));
  const missing = parts.filter((p) => !p.item).map((p) => p.id);
  if (missing.length) return `${combo.id}: missing ${missing.join(", ")}`;
  const grams = parts.reduce((a, p) => a + p.item!.portion.grams * p.times, 0);
  const per100g = Object.fromEntries(
    (["calories", "protein", "carbs", "fat", "fiber"] as const).map((k) => [
      k,
      Math.round((parts.reduce((a, p) => a + (p.item!.per100g[k] * p.item!.portion.grams * p.times) / 100, 0) / grams) * 100 * 1000) / 1000,
    ]),
  );
  return {
    id: combo.id,
    label: combo.label,
    kind: "main",
    places: combo.places,
    parts: parts.map((p) => ({
      id: p.id,
      fdcId: p.item!.fdcId,
      usda: p.item!.usda,
      portion: p.item!.portion,
      times: p.times,
    })),
    per100g,
    portion: {
      label: combo.unitLabel,
      grams: Math.round(grams * 10) / 10,
      usda: parts.map((p) => `${p.times === 1 ? "" : `${p.times} × `}${p.item!.portion.label} ${p.item!.usda.description}`).join(" + "),
    },
  };
}

type Portion = { label: string; grams: number; usda: string };

/** The USDA portion's text, e.g. "1 sandwich", "6 inch sub", "1 tbsp". */
function portionText(p: Record<string, unknown>): string {
  const unit = (p.measureUnit as { name?: string } | undefined)?.name;
  const words = [p.portionDescription, p.modifier, unit && unit !== "undetermined" ? unit : ""]
    .filter((w) => typeof w === "string" && w.trim() !== "")
    .join(" ");
  const amount = typeof p.amount === "number" ? p.amount : "";
  // FNDDS adds a numeric portion code ("1 cup 10205"); drop it.
  return `${/^\d/.test(words) ? "" : amount} ${words}`
    .replace(/undetermined/g, "")
    .replace(/\s\d{4,}\b/g, "")
    .replace(/,?\s*any size/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** gramWeight is the weight of the whole USDA portion (amount included). */
function portionFor(item: Item, portions: Array<Record<string, unknown>> | undefined): Portion | null {
  const count = item.count ?? 1;
  for (const p of portions ?? []) {
    const text = portionText(p);
    const grams = p.gramWeight;
    if (typeof grams !== "number" || !(grams > 0)) continue;
    if (/not specified/i.test(text)) continue;
    if (item.portion.test(text.toLowerCase())) {
      return { label: item.portionName ?? (item.count ? (item.unitLabel ?? `${count} × ${text}`) : text), grams: Math.round(grams * count * 10) / 10, usda: text };
    }
  }
  return null;
}

const matches = (item: Item, description: string) => {
  const d = description.toLowerCase();
  return (
    item.must.every((w) => d.includes(w.toLowerCase())) &&
    (!item.mustAny || item.mustAny.some((w) => d.includes(w.toLowerCase()))) &&
    !(item.not ?? []).some((w) => d.includes(w.toLowerCase()))
  );
};

/** Restaurant brand entries start with an all-caps name ("SUBWAY, …"); generic ones are preferred. */
const branded = (description: string) => /^[A-Z0-9'&. -]{3,},/.test(description);

function pick(item: Item, hits: { fdcId: number; description: string }[]) {
  const ok = hits.filter((h) => matches(item, h.description));
  return ok.find((h) => !branded(h.description)) ?? ok[0];
}

async function main() {
  const apiKey = readKey();
  const target = path.join(root, "src", "data", "quickEstimates.json");
  // --only a,b: fetch just these items and merge them into the saved file.
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  // --only= (empty) fetches nothing and only rebuilds the combos.
  const only = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").filter(Boolean)) : null;
  const kept = only && fs.existsSync(target)
    ? (JSON.parse(fs.readFileSync(target, "utf8")) as { id: string }[]).filter((e) => !only.has(e.id) && ITEMS.some((i) => i.id === e.id))
    : [];
  // Combos are rebuilt from their parts on every run.
  const out: unknown[] = [...kept];
  const skipped: string[] = [];
  for (const item of ITEMS.filter((i) => !only || only.has(i.id))) {
    try {
      let hit = item.fdcId ? { fdcId: item.fdcId, description: item.label } : pick(item, await searchFoods(apiKey, item.query, SR));
      if (!item.fdcId && (!hit || branded(hit.description))) {
        await sleep(250);
        hit = pick(item, await searchFoods(apiKey, item.query, ALL)) ?? hit;
      }
      if (!hit) {
        skipped.push(`${item.id}: no description with ${item.must.join(" + ")}`);
        continue;
      }
      await sleep(250);
      const detail = await fetchFood(apiKey, hit.fdcId);
      const calories = energyAmount(detail);
      const portion = portionFor(item, detail.foodPortions);
      if (calories == null || !portion) {
        skipped.push(`${item.id}: ${hit.description} (${calories == null ? "no energy" : "no matching portion"})`);
        continue;
      }
      out.push({
        id: item.id,
        label: item.label,
        kind: item.kind,
        ...(item.places ? { places: item.places } : {}),
        fdcId: hit.fdcId,
        usda: { description: detail.description ?? hit.description, dataType: detail.dataType },
        per100g: {
          calories,
          protein: nutrientAmount(detail, NUTRIENT.protein) ?? 0,
          carbs: nutrientAmount(detail, NUTRIENT.carbs) ?? 0,
          fat: nutrientAmount(detail, NUTRIENT.fat) ?? 0,
          fiber: nutrientAmount(detail, NUTRIENT.fiber) ?? 0,
        },
        portion: { label: portion.label, grams: portion.grams, usda: portion.usda },
      });
      console.log(`${item.id}: ${hit.fdcId} ${detail.description} · ${portion.usda} = ${portion.grams} g`);
      await sleep(250);
    } catch (error) {
      if (error instanceof Error && error.message === "USDA rate limit") throw error;
      skipped.push(`${item.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const combo of COMBOS) {
    const built = buildCombo(combo, out as Saved[]);
    if (typeof built === "string") skipped.push(built);
    else {
      out.push(built);
      console.log(`${combo.id}: ${(built as { portion: { usda: string; grams: number } }).portion.usda} = ${(built as { portion: { grams: number } }).portion.grams} g`);
    }
  }
  // Keep the list in ITEMS order; each combo follows its first part.
  const order = new Map<string, number>(ITEMS.map((i, n) => [i.id, n]));
  for (const c of COMBOS) order.set(c.id, (order.get(c.parts[0]!.id) ?? 0) + 0.5);
  out.sort((a, b) => (order.get((a as { id: string }).id) ?? 0) - (order.get((b as { id: string }).id) ?? 0));
  fs.writeFileSync(target, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nwrote ${out.length} of ${ITEMS.length + COMBOS.length} items (${COMBOS.length} combos)`);
  if (skipped.length) console.log(`skipped:\n  ${skipped.join("\n  ")}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
