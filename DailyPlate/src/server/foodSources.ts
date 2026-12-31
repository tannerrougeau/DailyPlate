/**
 * Food search sources, used by the Netlify Function (netlify/functions/food-search.mts).
 * Runs on the server only: the USDA key never reaches the browser, and the Open Food Facts
 * User-Agent can be set (browsers don't allow it).
 */
import type { FoodItem, FoodPortion } from "../utils/foodTypes";
import { foodWords as words, nameTier, queryKey } from "../utils/foodWords";
import { commonFormIds, isUnaskedSalt, plainGrain } from "../utils/commonForms";
import { brandInQuery, brandProducts, coreWords, isBrand, maybeBrandWords } from "../utils/brandMatch";
import { impossibleProtein, proteinAsk, proteinProducts, type ProteinAsk } from "../utils/proteinAsk";
import { belowUsualSize } from "../utils/restaurant";
import { normalizeGtin, sameGtin } from "../utils/gtin";
import { roundMicro, toMicroUnit, usdaMicros, type Micros, type UsdaNutrientRow } from "../utils/usdaNutrients";
import type { MicroId } from "../utils/nutrientTargets";
import commonForms from "../data/commonForms.json";
import nutrientData from "../data/nutrients.json";

/** Open Food Facts contact when OFF_CONTACT_EMAIL isn't set on the server. */
export const OFF_DEFAULT_CONTACT = "https://imaginative-starburst-a960e7.netlify.app";
/**
 * The Open Food Facts User-Agent. The contact comes from the server's OFF_CONTACT_EMAIL
 * environment variable, so no address lives in the code.
 */
export function offUserAgent(
  env: Record<string, string | undefined> = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {},
): string {
  const contact = env.OFF_CONTACT_EMAIL?.trim() || OFF_DEFAULT_CONTACT;
  return `DailyPlate/1.0 (${contact})`;
}
export const OFF_CREDIT = "Open Food Facts";
/** Ask Open Food Facts only when USDA has fewer results than this. */
export const USDA_ENOUGH = 5;
const OFF_TIMEOUT_MS = 6000;
/** Pause before retrying USDA or Open Food Facts after a 503 (or a 429 from Open Food Facts). */
export let OFF_RETRY_MS = 600;
/** Tests only: skip the retry pause. */
export function setOffRetryMs(ms: number) {
  OFF_RETRY_MS = ms;
}

type Fetch = typeof fetch;

type UsdaNutrient = { nutrientId?: number; nutrientNumber?: string; value?: number };
type UsdaFood = {
  fdcId: number;
  description: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  gtinUpc?: string;
  foodNutrients?: UsdaNutrient[];
};

function nutrient(food: UsdaFood, ids: number[]): number | null {
  for (const id of ids) {
    const n = food.foodNutrients?.find((x) => x.nutrientId === id);
    if (n && typeof n.value === "number") return n.value;
  }
  return null;
}

/** Words kept upper case when tidying names. */
const KEEP_UPPER = new Set(["US", "USA", "UK", "BBQ", "LLC", "II", "III", "XL"]);

/** "SNICKERS Bar" → "Snickers Bar": all-caps words get normal capitalization; mixed case is kept. */
export function tidyCase(s: string): string {
  return s
    .split(/(\s+|-|\/)/)
    .map((w) => {
      if (!/[A-Z]{2,}/.test(w) || /[a-z]/.test(w) || KEEP_UPPER.has(w)) return w;
      if (/\d/.test(w)) return w.toLowerCase(); // "18TH" → "18th", "2PK" → "2pk"
      return w.charAt(0) + w.slice(1).toLowerCase();
    })
    .join("");
}

const isAllCaps = (s: string) => /[A-Z]/.test(s) && !/[a-z]/.test(s);

/**
 * Readable USDA names, keeping the brand separate:
 * - SR Legacy "Candies, MARS SNACKFOOD US, SNICKERS Bar" → "Snickers Bar"
 * - SR Legacy "Yogurt, Greek, nonfat, vanilla, CHOBANI" → "Yogurt, Greek, nonfat, vanilla" (brand Chobani)
 * - Branded "SNICKERS, SNICKERS MINIS" (brand SNICKERS) → "Snickers Minis"
 * - FNDDS "Nutrition bar (Snickers Marathon Protein Bar)" → "Snickers Marathon Protein Bar"
 */
export function tidyUsdaName(food: Pick<UsdaFood, "description" | "dataType" | "brandName" | "brandOwner">): {
  name: string;
  brand?: string;
} {
  // "NFS" (not further specified) is a USDA note, not a brand: "Butter, NFS" → "Butter".
  const desc = food.description
    .trim()
    .replace(/,\s*NFS$/, "")
    .replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/i, "");
  const brandRaw = food.brandName || food.brandOwner || "";
  if (food.dataType === "Branded") {
    const brandKey = brandRaw.trim().toLowerCase();
    const parts = desc.split(/,\s*/).filter(Boolean);
    const kept = parts.filter((p) => p.toLowerCase() !== brandKey);
    // Drop a trailing part whose words are already in the name ("…CREAMER SINGLES, SNICKERS").
    const named = (kept.length > 0 ? kept : parts).filter((p, i, all) => {
      if (i === 0) return true;
      const before = new Set(words(all.slice(0, i).join(" ")));
      return !words(p).every((w) => before.has(w));
    });
    const name = tidyCase(named.join(", "));
    // Brand shown only when the name doesn't already start with it ("Snickers Minis", not "… · Snickers").
    const brand = brandRaw && !name.toLowerCase().startsWith(brandKey) ? tidyCase(brandRaw) : undefined;
    return { name, brand };
  }
  // FNDDS: "Generic (Specific Product Name)" when the parenthetical is a proper name.
  const paren = desc.match(/^[^()]+\(([^()]+)\)$/);
  if (paren && /^[A-Z]/.test(paren[1]!.trim()) && /[A-Z].*\s.*[A-Z]/.test(paren[1]!)) {
    return { name: paren[1]!.trim() };
  }
  const parts = desc.split(/,\s*/);
  // A hot cereal's name in capitals isn't a maker: "Cereals, CREAM OF WHEAT, 1 minute cook time, dry".
  if (/^cereals$/i.test(parts[0]!) && parts.length >= 3 && isAllCaps(parts[1]!) && /^[a-z\d]/.test(parts[2]!)) {
    const product = tidyCase(parts[1]!).replace(/\bOf\b/g, "of");
    return { name: [product, ...parts.slice(2)].join(", ") };
  }
  // SR Legacy branded: "Category, BRAND OWNER, PRODUCT…"
  if (parts.length >= 3 && isAllCaps(parts[1]!) && parts[1]!.split(/\s+/).length >= 2) {
    const owner = parts[1]!.replace(/\s+(US|USA|INC\.?|LLC)$/i, "");
    return { name: tidyCase(parts.slice(2).join(", ")), brand: tidyCase(owner) };
  }
  // Brand at the end: "Yogurt, Greek, nonfat, vanilla, CHOBANI"
  const last = parts[parts.length - 1]!;
  if (parts.length >= 2 && isAllCaps(last) && last.length >= 3) {
    return { name: parts.slice(0, -1).join(", "), brand: tidyCase(last) };
  }
  return { name: desc };
}

// ---------- Ranking and duplicates ----------

/**
 * Lower is closer: exact name, then names starting with the query, then all words present; fewer
 * extra words first. Singular and plural match ("eggs" = "egg").
 */
export function matchScore(query: string, food: Pick<FoodItem, "name">): number {
  const q = words(query);
  const n = words(food.name);
  const tier = nameTier(q, n);
  const extra = n.filter((w) => !q.includes(w)).length;
  return tier * 1000 + extra * 20 + Math.min(n.join(" ").length, 19);
}

type CommonForm = {
  fdcId: number;
  description: string;
  dataType: string;
  per100g: { calories: number; protein: number; carbs: number | null; fat: number | null; fiber: number | null; micros: Micros };
};
const COMMON_FORMS = commonForms as unknown as { foods: Record<string, CommonForm> };

export { commonFormIds };

/** The common prepared forms for a query as generic USDA foods (per 100 g, portions from USDA details). */
export function commonFormItems(query: string): FoodItem[] {
  return commonFormIds(query)
    .map((id) => COMMON_FORMS.foods[id])
    .filter((f): f is CommonForm => f != null)
    .map((f): FoodItem | null => {
      const item = normalizeUsda({
        fdcId: f.fdcId,
        description: f.description,
        dataType: f.dataType,
        foodNutrients: [
          { nutrientId: 1008, value: f.per100g.calories },
          { nutrientId: 1003, value: f.per100g.protein },
          ...(f.per100g.carbs != null ? [{ nutrientId: 1005, value: f.per100g.carbs }] : []),
          ...(f.per100g.fat != null ? [{ nutrientId: 1004, value: f.per100g.fat }] : []),
        ],
      });
      return item && { ...item, fiber: f.per100g.fiber ?? undefined, micros: { ...item.micros, ...f.per100g.micros } };
    })
    .filter((x): x is FoodItem => x != null);
}

/**
 * The same food in two USDA datasets: different datasets, calories per 100 g within 1%, and one
 * name's words contain the other's.
 */
export function isNearDuplicate(a: FoodItem, b: FoodItem): boolean {
  if (a.source !== "usda" || b.source !== "usda" || a.kcalPer100g == null || b.kcalPer100g == null) return false;
  if (!a.dataset || !b.dataset || a.dataset === b.dataset) return false;
  const k = Math.max(a.kcalPer100g, b.kcalPer100g, 1);
  if (Math.abs(a.kcalPer100g - b.kcalPer100g) / k > 0.01) return false;
  const wa = new Set(words(a.name));
  const wb = new Set(words(b.name));
  const [small, big] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  return small.size >= 2 && [...small].every((w) => big.has(w));
}

/**
 * L3 order for USDA and Open Food Facts results (saved and recent foods come before these, in the app):
 * 0. common prepared forms of a plain food name, in the table's order ("eggs" → scrambled, fried, …);
 * 1. generic USDA foods (Foundation, SR Legacy, FNDDS) whose name matches;
 * 2. other name or brand matches (Branded products, shown with their brand);
 * 3. other USDA results; 4. Open Food Facts.
 * A brand search ("snickers") skips group 1, so branded and generic matches are ranked by name together.
 * Within a group: closest name first (matchScore), then USDA's order. Then duplicates are dropped.
 */
export function rankAndDedupe(query: string, foods: FoodItem[], opts: { brandSearch?: boolean } = {}): FoodItem[] {
  const q = words(query);
  const key = q.join(" ");
  const forms = commonFormIds(query);
  const group = (f: FoodItem) => {
    if (f.source !== "usda") return 4;
    if (forms.includes(f.sourceId)) return 0;
    const matches = nameTier(q, words(f.name)) <= 2;
    if (matches && !opts.brandSearch && f.dataset !== "Branded") return 1;
    const brandMatch = !!f.brand && (words(f.brand).join(" ") === key || words(f.brand).join(" ").startsWith(`${key} `));
    return matches || brandMatch ? 2 : 3;
  };
  const ranked = foods
    .filter((f) => !isUnaskedSalt(query, f) && !impossibleProtein(f) && (opts.brandSearch || !belowUsualSize(query, f)))
    .map((f, i) => {
      const g = group(f);
      const within = g === 0 ? forms.indexOf(f.sourceId) : matchScore(query, f);
      return { f, i, g, within };
    })
    .sort((x, y) => x.g - y.g || x.within - y.within || x.i - y.i)
    .map((x) => x.f);
  const out: FoodItem[] = [];
  for (const f of ranked) {
    if (!out.some((kept) => kept.id === f.id || isNearDuplicate(kept, f))) out.push(f);
  }
  return out;
}

/** "2 Waffles (74g) Per Serving" → "2 Waffles", "11.5 OZA" → "11.5 fl oz"; "" when it only repeats the weight ("76 GRM"). */
function tidyHousehold(text: string | undefined): string {
  const t = (text ?? "")
    .replace(/\(\s*[\d.]+\s*(g|ml)\s*\)/gi, " ")
    .replace(/\bper serving\b/gi, " ")
    .replace(/\bOZA\b/g, "fl oz")
    .replace(/\bONZ\b/g, "oz")
    .replace(/\s+/g, " ")
    .trim();
  return /^[\d.]+\s*(g|grm|ml|mlt)$/i.test(t) ? "" : t;
}

/** The app's own USDA table (N1): added sugar for plain foods, and gaps in newer entries filled from older ones. */
const STORED_MICROS = nutrientData as Record<string, Micros>;

/** Fiber and nutrients per 100 g from a USDA record; a nutrient USDA doesn't report is left out. */
function usdaFoodMicros(fdcId: number, rows: UsdaNutrientRow[] | undefined): { fiber?: number; micros: Micros } {
  const own = usdaMicros(rows);
  return { fiber: own.fiber, micros: { ...STORED_MICROS[String(fdcId)], ...own.micros } };
}

const scaleMicros = (m: Micros, f: number): Micros =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, roundMicro(v * f)])) as Micros;

/** USDA search values are per 100 g; branded foods are converted to their label serving. */
export function normalizeUsda(food: UsdaFood): FoodItem | null {
  const kcal100 = nutrient(food, [1008, 2047, 2048]);
  const protein100 = nutrient(food, [1003]);
  if (kcal100 == null || protein100 == null) return null;
  const carbs100 = nutrient(food, [1005]);
  const fat100 = nutrient(food, [1004]);
  const unit = (food.servingSizeUnit ?? "").toLowerCase();
  const branded = food.dataType === "Branded" && food.servingSize && (unit === "g" || unit === "grm" || unit === "ml" || unit === "mlt");
  const grams = branded ? food.servingSize! : 100;
  const f = grams / 100;
  const amount = `${Math.round(grams)} ${unit === "ml" || unit === "mlt" ? "ml" : "g"}`;
  const household = tidyHousehold(food.householdServingFullText);
  const servingLabel = branded ? (household ? `${household} (${amount})` : amount) : "100 g";
  const tidy = tidyUsdaName(food);
  const { fiber, micros } = usdaFoodMicros(food.fdcId, food.foodNutrients);
  return {
    id: `usda:${food.fdcId}`,
    name: tidy.name,
    brand: tidy.brand,
    sourceName: food.description,
    kcalPer100g: kcal100,
    dataset: food.dataType,
    servingLabel,
    servingGrams: grams,
    calories: Math.round(kcal100 * f),
    protein: Math.round(protein100 * f * 10) / 10,
    carbs: carbs100 != null ? Math.round(carbs100 * f * 10) / 10 : undefined,
    fat: fat100 != null ? Math.round(fat100 * f * 10) / 10 : undefined,
    fiber: fiber != null ? Math.round(fiber * f * 10) / 10 : undefined,
    micros: scaleMicros(micros, f),
    source: "usda",
    sourceId: String(food.fdcId),
    generic: !branded && food.dataType !== "Branded",
  };
}

type UsdaPortion = {
  amount?: number;
  modifier?: string;
  portionDescription?: string;
  gramWeight?: number;
  measureUnit?: { name?: string };
};

/** Household portions from a USDA detail record, sensible ones first ("1 sandwich", "1 cup"). */
export function normalizePortions(portions: UsdaPortion[] | undefined): FoodPortion[] {
  const out: FoodPortion[] = [];
  for (const p of portions ?? []) {
    const grams = p.gramWeight;
    if (!(typeof grams === "number" && grams > 1)) continue;
    const unit = p.measureUnit?.name && p.measureUnit.name !== "undetermined" ? p.measureUnit.name : "";
    const label = (p.portionDescription?.trim() || `${p.amount ?? 1} ${p.modifier?.trim() || unit}`).trim();
    if (!label || /quantity not specified|not specified/i.test(label)) continue;
    if (out.some((x) => x.label === label)) continue;
    out.push({ label, grams: Math.round(grams * 10) / 10 });
  }
  return out;
}

/**
 * USDA lists cooked pasta without salt only by shape ("1 cup lasagne", 116 g). Plain "1 cup" is its cup of cooked
 * pasta (FNDDS 2708357, 2708358): 140 g.
 */
const PASTA_IDS = new Set(["169737", "169751", "168910", "168916"]);
const PASTA_CUP: FoodPortion = { label: "1 cup, cooked", grams: 140 };

/** What a food's own record adds to a search result: portions, and nutrients for `grams` of it (null: one serving). */
export type SourceDetails = { portions: FoodPortion[]; nutrients: { grams: number | null; fiber?: number; micros: Micros } | null };

/** A USDA detail record: household portions and nutrients per 100 g. */
export async function usdaDetails(fdcId: string, apiKey: string, fetchImpl: Fetch = fetch): Promise<SourceDetails> {
  const url = new URL(`https://api.nal.usda.gov/fdc/v1/food/${encodeURIComponent(fdcId)}`);
  url.searchParams.set("api_key", apiKey);
  const res = await fetchImpl(url.toString());
  if (!res.ok) throw new Error(`USDA details failed (${res.status})`);
  const body = (await res.json()) as { foodPortions?: UsdaPortion[]; foodNutrients?: UsdaNutrientRow[] };
  return {
    portions: [...(PASTA_IDS.has(fdcId) ? [PASTA_CUP] : []), ...normalizePortions(body.foodPortions)],
    nutrients: body.foodNutrients ? { grams: 100, ...usdaFoodMicros(Number(fdcId), body.foodNutrients) } : null,
  };
}

export async function usdaPortions(fdcId: string, apiKey: string, fetchImpl: Fetch = fetch): Promise<FoodPortion[]> {
  return (await usdaDetails(fdcId, apiKey, fetchImpl)).portions;
}

/** USDA data types for generic foods (whole foods, home-style dishes). */
export const USDA_GENERIC_TYPES = ["Survey (FNDDS)", "SR Legacy", "Foundation"];
/** USDA data types searched: Branded for packaged products, the rest for generic foods. */
export const USDA_DATA_TYPES = ["Branded", ...USDA_GENERIC_TYPES];
/** Results asked for per request. */
export const USDA_GENERIC_PAGE = 25;
export const USDA_BRANDED_PAGE = 10;
/** A named brand's products: enough to reach past its mixes and other flavors. */
export const USDA_BRAND_PAGE = 50;
/** Other products of a named brand to show when none is the food asked for. */
const BRAND_OTHERS = 5;

/**
 * USDA search uses POST with a JSON body: the GET form with "Survey (FNDDS)" in the query string is
 * rejected by USDA's server with HTTP 400.
 */
async function usdaSearchRequest(query: string, apiKey: string, dataType: string[], pageSize: number, fetchImpl: Fetch): Promise<UsdaFood[]> {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(apiKey)}`;
  const request = () =>
    fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, dataType, pageSize }),
    });
  let res = await request();
  if (res.status === 503) {
    // Briefly overloaded, e.g. when "Describe it" searches several foods at once: one retry.
    await new Promise((r) => setTimeout(r, OFF_RETRY_MS));
    res = await request();
  }
  if (!res.ok) throw new Error(`USDA search failed (HTTP ${res.status})`);
  const body = (await res.json()) as { foods?: UsdaFood[] };
  return body.foods ?? [];
}

export type UsdaSearch = {
  foods: FoodItem[];
  /** A Branded result's brand is exactly the query ("snickers"), so it's a search for a product. */
  brandSearch: boolean;
  errors: string[];
  /** At least one of the two requests worked. */
  ok: boolean;
};

/** True when some Branded food's brand name or owner is the query itself (plural ignored). */
export function isBrandSearch(query: string, branded: Pick<UsdaFood, "brandName" | "brandOwner">[]): boolean {
  const key = queryKey(query);
  return key !== "" && branded.some((f) => [f.brandName, f.brandOwner].some((b) => !!b && queryKey(b) === key));
}

/**
 * Two requests in parallel: generic foods and Branded products. In one request USDA ranks Branded
 * first, so for "eggs" generic eggs never made the list (Item 56). If one fails, the other's results are used.
 */
export async function searchUsda(query: string, apiKey: string, fetchImpl: Fetch = fetch): Promise<UsdaSearch> {
  const [generic, branded] = await Promise.allSettled([
    usdaSearchRequest(query, apiKey, USDA_GENERIC_TYPES, USDA_GENERIC_PAGE, fetchImpl),
    usdaSearchRequest(query, apiKey, ["Branded"], USDA_BRANDED_PAGE, fetchImpl),
  ]);
  const errors = [
    ...new Set(
      [generic, branded]
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason))),
    ),
  ];
  const genericFoods = generic.status === "fulfilled" ? generic.value : [];
  const brandedFoods = branded.status === "fulfilled" ? branded.value : [];
  const foods = [...genericFoods, ...brandedFoods].map(normalizeUsda).filter((x): x is FoodItem => x != null);
  return {
    foods: foods.filter((f, i) => foods.findIndex((g) => g.id === f.id) === i),
    brandSearch: isBrandSearch(query, brandedFoods.filter((f) => f.dataType === "Branded")),
    errors,
    ok: generic.status === "fulfilled" || branded.status === "fulfilled",
  };
}

/**
 * A brand's products in USDA Branded. "+word" makes a word required: without it USDA ranks other brands'
 * waffles above Kodiak's. When no product has the food's words, the brand's other products are returned.
 */
export async function searchUsdaBrand(name: string, brand: string, apiKey: string, fetchImpl: Fetch = fetch): Promise<FoodItem[]> {
  const brandWords = words(brand);
  const must = (ws: string[]) => [...new Set(ws)].map((w) => `+${w}`).join(" ");
  const find = async (query: string) =>
    (await usdaSearchRequest(query, apiKey, ["Branded"], USDA_BRAND_PAGE, fetchImpl))
      .map(normalizeUsda)
      .filter((x): x is FoodItem => x != null && isBrand(x, brand));
  const core = coreWords(name).filter((w) => !brandWords.includes(w));
  const exact = core.length > 0 ? await find(must([...brandWords, ...core])) : [];
  return exact.length > 0 ? exact : find(`${must(brandWords)} ${core.join(" ")}`.trim());
}

type OffProduct = {
  code?: string;
  product_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/**
 * Open Food Facts names, all stored in grams whatever the label's unit. Vitamin A is left out: it doesn't say
 * whether the amount is RAE.
 */
const OFF_MICROS: [MicroId, string[]][] = [
  ["saturatedFat", ["saturated-fat"]],
  ["addedSugar", ["added-sugars"]],
  ["calcium", ["calcium"]],
  ["iron", ["iron"]],
  ["potassium", ["potassium"]],
  ["magnesium", ["magnesium"]],
  ["zinc", ["zinc"]],
  ["vitaminC", ["vitamin-c"]],
  ["vitaminD", ["vitamin-d"]],
  ["vitaminE", ["vitamin-e"]],
  ["vitaminK", ["vitamin-k"]],
  ["vitaminB12", ["vitamin-b12"]],
  ["folate", ["vitamin-b9", "folates"]],
];
/** Salt is 40% sodium by weight. */
const SALT_PER_SODIUM = 2.5;

/** Per serving when the label gives one, else per 100 g. */
export function normalizeOff(p: OffProduct): FoodItem | null {
  const n = p.nutriments ?? {};
  const servingG = num(p.serving_quantity);
  const perServing = num(n["energy-kcal_serving"]) != null && num(n["proteins_serving"]) != null;
  const pick = (key: string) => {
    const serving = perServing ? num(n[`${key}_serving`]) : null;
    if (serving != null) return serving;
    const per100 = num(n[`${key}_100g`]);
    if (per100 == null) return null;
    // Per serving without the serving's weight: a per-100 g value can't be converted.
    return servingG ? per100 * (servingG / 100) : perServing ? null : per100;
  };
  const kcal = pick("energy-kcal");
  const protein = pick("proteins");
  if (!p.code || !p.product_name || kcal == null || protein == null) return null;
  const carbs = pick("carbohydrates");
  const fat = pick("fat");
  const fiber = pick("fiber");
  const micros: Micros = {};
  const salt = pick("salt");
  const sodium = pick("sodium") ?? (salt != null ? salt / SALT_PER_SODIUM : null);
  if (sodium != null && sodium >= 0) micros.sodium = toMicroUnit("sodium", sodium, "g")!;
  for (const [id, keys] of OFF_MICROS) {
    const grams = keys.map(pick).find((v) => v != null);
    if (grams != null && grams >= 0) micros[id] = toMicroUnit(id, grams, "g")!;
  }
  if (micros.addedSugar == null && pick("sugars") === 0) micros.addedSugar = 0;
  const servingLabel = perServing || servingG ? p.serving_size || `${servingG} g` : "100 g";
  return {
    id: `off:${p.code}`,
    name: tidyCase(p.product_name),
    brand: p.brands?.split(",")[0]?.trim() ? tidyCase(p.brands.split(",")[0]!.trim()) : undefined,
    sourceName: p.product_name,
    servingLabel,
    servingGrams: servingG ?? (perServing ? null : 100),
    calories: Math.round(kcal),
    protein: Math.round(protein * 10) / 10,
    carbs: carbs != null ? Math.round(carbs * 10) / 10 : undefined,
    fat: fat != null ? Math.round(fat * 10) / 10 : undefined,
    fiber: fiber != null ? Math.round(fiber * 10) / 10 : undefined,
    micros,
    source: "off",
    sourceId: p.code,
    credit: OFF_CREDIT,
  };
}

export async function searchOff(query: string, fetchImpl: Fetch = fetch): Promise<FoodItem[]> {
  const url = new URL("https://world.openfoodfacts.org/cgi/search.pl");
  url.searchParams.set("search_terms", query);
  url.searchParams.set("search_simple", "1");
  url.searchParams.set("action", "process");
  url.searchParams.set("json", "1");
  url.searchParams.set("page_size", "10");
  url.searchParams.set("fields", "code,product_name,brands,serving_size,serving_quantity,nutriments");
  // The function has about 10 seconds: a stuck search mustn't cost the USDA results already found.
  const signal = AbortSignal.timeout(OFF_TIMEOUT_MS);
  let res = await fetchImpl(url.toString(), { headers: { "User-Agent": offUserAgent() }, signal });
  if (res.status === 503 || res.status === 429) {
    // Often briefly overloaded: one retry after a short pause.
    await new Promise((r) => setTimeout(r, OFF_RETRY_MS));
    res = await fetchImpl(url.toString(), { headers: { "User-Agent": offUserAgent() }, signal });
  }
  if (!res.ok) throw new Error(`Open Food Facts search failed (HTTP ${res.status})`);
  const body = (await res.json()) as { products?: OffProduct[] };
  return (body.products ?? []).map(normalizeOff).filter((x): x is FoodItem => x != null);
}

// ---------- Barcode lookup ----------

/** USDA Branded foods whose GTIN/UPC is this code (a search by the code, then an exact GTIN match). */
export async function usdaByGtin(code: string, apiKey: string, fetchImpl: Fetch = fetch): Promise<FoodItem[]> {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(apiKey)}`;
  const queries = [...new Set([code, code.replace(/^0+/, "")])].filter(Boolean);
  const found: FoodItem[] = [];
  for (const query of queries) {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, dataType: ["Branded"], pageSize: 10 }),
    });
    if (!res.ok) throw new Error(`USDA barcode search failed (HTTP ${res.status})`);
    const body = (await res.json()) as { foods?: UsdaFood[] };
    for (const f of body.foods ?? []) {
      if (!f.gtinUpc || !sameGtin(f.gtinUpc, code)) continue;
      const item = normalizeUsda(f);
      if (item && !found.some((x) => x.id === item.id)) found.push(item);
    }
    if (found.length > 0) break;
  }
  return found;
}

/** Open Food Facts product by barcode (a UPC-A is also tried as EAN-13); null when it isn't there. */
export async function offByBarcode(code: string, fetchImpl: Fetch = fetch): Promise<FoodItem | null> {
  const first = await offProductByCode(code, fetchImpl);
  if (first || code.length !== 12) return first;
  return offProductByCode(`0${code}`, fetchImpl);
}

async function offProductByCode(code: string, fetchImpl: Fetch): Promise<FoodItem | null> {
  const url = new URL(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`);
  url.searchParams.set("fields", "code,product_name,brands,serving_size,serving_quantity,nutriments");
  let res = await fetchImpl(url.toString(), { headers: { "User-Agent": offUserAgent() } });
  if (res.status === 503 || res.status === 429) {
    await new Promise((r) => setTimeout(r, OFF_RETRY_MS));
    res = await fetchImpl(url.toString(), { headers: { "User-Agent": offUserAgent() } });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts product lookup failed (HTTP ${res.status})`);
  const body = (await res.json()) as { status?: number; product?: OffProduct };
  if (body.status !== 1 || !body.product) return null;
  return normalizeOff({ ...body.product, code: body.product.code || code });
}

export type BarcodeLookup = { results: FoodItem[]; errors: string[]; failed: boolean };

/** USDA Branded first, then Open Food Facts. failed = both sources errored (not the same as not found). */
export async function lookupBarcode(
  code: string,
  apiKey: string | undefined,
  fetchImpl: Fetch = fetch,
): Promise<BarcodeLookup> {
  const errors: string[] = [];
  let usdaOk = false;
  if (!apiKey) errors.push("USDA_API_KEY is not set");
  else {
    try {
      const usda = await usdaByGtin(code, apiKey, fetchImpl);
      usdaOk = true;
      if (usda.length > 0) return { results: usda, errors, failed: false };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  try {
    const off = await offByBarcode(code, fetchImpl);
    return { results: off ? [off] : [], errors, failed: false };
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
    return { results: [], errors, failed: !usdaOk };
  }
}

export type RemoteSearch = {
  results: FoodItem[];
  usdaCount: number;
  offCount: number;
  /** What went wrong (missing key, HTTP errors). Logged by the function, never shown verbatim. */
  errors: string[];
  /** Every source that was tried failed, so an empty list means "search is broken", not "no matches". */
  failed: boolean;
};

/** The brand's products that are the food asked for, else a few of its others, then the normal order. */
function brandFirst(asked: string, brand: string, ofBrand: FoodItem[], ranked: FoodItem[]): FoodItem[] {
  const close = brandProducts(asked, brand, ofBrand);
  const first = close.length > 0 ? close : ofBrand.filter((f) => isBrand(f, brand)).slice(0, BRAND_OTHERS);
  const out: FoodItem[] = [];
  const same = (a: FoodItem, b: FoodItem) =>
    a.id === b.id || (!a.generic && !b.generic && a.calories === b.calories && a.servingGrams === b.servingGrams && a.name.toLowerCase() === b.name.toLowerCase() && a.brand?.toLowerCase() === b.brand?.toLowerCase());
  for (const f of [...first, ...ranked]) if (!out.some((kept) => same(kept, f))) out.push(f);
  return out;
}

/** The query without the brand's words: "kodiak power waffles" → "power waffles". */
const withoutBrand = (query: string, brand: string) => {
  const b = words(brand);
  return words(query).filter((w) => !b.includes(w)).join(" ");
};

/** Products to show for "42 g protein shake". */
const PROTEIN_RESULTS = 15;

/**
 * "42 g protein shake" (L10): packaged products only, label protein closest to 42 g first. Two USDA searches, since
 * names may carry the number ("Protein 42 G … Shake") or not.
 */
async function searchProtein(ask: ProteinAsk, apiKey: string | undefined, fetchImpl: Fetch): Promise<RemoteSearch> {
  const errors: string[] = [];
  const note = (e: unknown) => void errors.push(e instanceof Error ? e.message : String(e));
  let found: FoodItem[] = [];
  let ok = false;
  if (!apiKey) errors.push("USDA_API_KEY is not set");
  else {
    const must = words(ask.product).map((w) => `+${w}`).join(" ");
    const both = await Promise.allSettled(
      [`${ask.grams} g ${ask.product}`, must].map((q) => usdaSearchRequest(q, apiKey, ["Branded"], USDA_BRAND_PAGE, fetchImpl)),
    );
    for (const r of both) {
      if (r.status === "rejected") note(r.reason);
      else {
        ok = true;
        found.push(...r.value.map(normalizeUsda).filter((x): x is FoodItem => x != null));
      }
    }
  }
  if (proteinProducts(ask, found).length < USDA_ENOUGH) {
    try {
      found = [...found, ...(await searchOff(ask.product, fetchImpl))];
      ok = true;
    } catch (e) {
      note(e);
    }
  }
  const results = proteinProducts(ask, found).slice(0, PROTEIN_RESULTS);
  const usdaCount = results.filter((f) => f.source === "usda").length;
  return { results, usdaCount, offCount: results.length - usdaCount, errors: [...new Set(errors)], failed: !ok };
}

/**
 * USDA first; Open Food Facts when USDA has fewer than 5 results, has no key, or errors.
 * A named brand (given, or found in the typed words) puts its products first: USDA Branded, then Open
 * Food Facts when USDA has none that are the food asked for (L3, L10).
 */
export async function searchRemote(
  query: string,
  apiKey: string | undefined,
  fetchImpl: Fetch = fetch,
  namedBrand?: string | null,
): Promise<RemoteSearch> {
  const ask = proteinAsk(query);
  if (ask) return searchProtein(ask, apiKey, fetchImpl);
  const errors: string[] = [];
  let usda: FoodItem[] = [];
  let usdaOk = false;
  let brandSearch = false;
  let brand = words(namedBrand ?? "").length > 0 ? namedBrand!.trim() : null;
  let ofBrand: FoodItem[] = [];
  const note = (e: unknown) => void errors.push(e instanceof Error ? e.message : String(e));
  if (!apiKey) {
    errors.push("USDA_API_KEY is not set");
  } else {
    const [r, given] = await Promise.all([
      searchUsda(query, apiKey, fetchImpl),
      brand ? searchUsdaBrand(withoutBrand(query, brand), brand, apiKey, fetchImpl).catch((e) => (note(e), [])) : [],
    ]);
    ofBrand = given;
    usda = r.foods;
    usdaOk = r.ok;
    brandSearch = r.brandSearch;
    errors.push(...r.errors);
    // Typed search: a word no generic food has may be a brand. Its products decide.
    const maybe =
      brand || brandSearch || r.errors.length > 0 || words(query).length < 2 || commonFormIds(query).length > 0
        ? []
        : maybeBrandWords(query, usda.filter((f) => f.generic).map((f) => f.name));
    if (maybe.length > 0) {
      try {
        const core = coreWords(query);
        const all = await usdaSearchRequest(core.map((w) => `+${w}`).join(" "), apiKey, ["Branded"], USDA_BRAND_PAGE, fetchImpl);
        const found = [...all.map(normalizeUsda).filter((x): x is FoodItem => x != null), ...usda.filter((f) => !f.generic)];
        brand = brandInQuery(query, maybe, found);
        if (brand) ofBrand = found.filter((f) => isBrand(f, brand!));
      } catch (e) {
        note(e);
      }
    }
  }
  const asked = brand ? withoutBrand(query, brand) : "";
  const noProduct = brand != null && brandProducts(asked, brand, ofBrand).length === 0;
  let off: FoodItem[] = [];
  let offOk = false;
  if (usda.length < USDA_ENOUGH || noProduct) {
    try {
      off = await searchOff(query, fetchImpl);
      offOk = true;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  // Common prepared forms are saved USDA data, so they show even when USDA is down.
  // "Cream of wheat" is a grain as well as a brand.
  const forms = brandSearch && !plainGrain(query) ? [] : commonFormItems(query);
  const ranked = rankAndDedupe(query, [...forms, ...usda, ...off], { brandSearch });
  const results = brand ? brandFirst(asked, brand, [...ofBrand, ...off], ranked) : ranked;
  return {
    results,
    usdaCount: results.filter((f) => f.source === "usda").length,
    offCount: results.filter((f) => f.source === "off").length,
    errors,
    failed: results.length === 0 && !usdaOk && !offOk,
  };
}

/**
 * The function's request handling (kept here so it can be tested): search with ?q=, portions with
 * ?fdcId= (and that food's nutrients; ?off= for an Open Food Facts code). Errors are logged; when every source fails the response is 502 with error
 * "search_failed", so the app can say search isn't working instead of "no matches".
 */
export async function handleFoodSearchRequest(
  url: string,
  apiKey: string | undefined,
  fetchImpl: Fetch = fetch,
  log: (msg: string) => void = (m) => console.error(m),
): Promise<Response> {
  const params = new URL(url).searchParams;
  const upcRaw = params.get("upc");
  if (upcRaw != null) {
    const code = normalizeGtin(upcRaw);
    if (!code) return Response.json({ error: "bad_request", results: [] }, { status: 400 });
    const r = await lookupBarcode(code, apiKey, fetchImpl);
    for (const err of r.errors) log(`food-search barcode ${code}: ${err}`);
    if (r.failed) return Response.json({ error: "search_failed", upc: code, results: [] }, { status: 502 });
    if (r.results.length === 0) {
      return Response.json({ error: "not_found", upc: code, results: [] }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(
      { upc: code, results: r.results },
      { headers: { "Cache-Control": r.errors.length ? "no-store" : "public, max-age=86400" } },
    );
  }
  const offCode = (params.get("off") ?? "").trim();
  if (offCode) {
    if (!/^\d{1,20}$/.test(offCode)) return Response.json({ error: "bad_request", portions: [] }, { status: 400 });
    try {
      const food = await offByBarcode(offCode, fetchImpl);
      const nutrients = food && { grams: food.servingGrams ?? null, fiber: food.fiber, micros: food.micros ?? {} };
      return Response.json({ off: offCode, portions: [], nutrients }, { headers: { "Cache-Control": "public, max-age=86400" } });
    } catch (e) {
      log(`food-search: Open Food Facts ${offCode} failed: ${e instanceof Error ? e.message : String(e)}`);
      return Response.json({ error: "search_failed", portions: [] }, { status: 502 });
    }
  }
  const fdcId = (params.get("fdcId") ?? "").trim();
  if (fdcId) {
    if (!apiKey) {
      log("food-search: USDA_API_KEY is not set");
      return Response.json({ error: "search_failed", portions: [] }, { status: 502 });
    }
    if (!/^\d{1,10}$/.test(fdcId)) return Response.json({ error: "bad_request", portions: [] }, { status: 400 });
    try {
      const details = await usdaDetails(fdcId, apiKey, fetchImpl);
      return Response.json({ fdcId, ...details }, { headers: { "Cache-Control": "public, max-age=86400" } });
    } catch (e) {
      log(`food-search: portions for ${fdcId} failed: ${e instanceof Error ? e.message : String(e)}`);
      return Response.json({ error: "search_failed", portions: [] }, { status: 502 });
    }
  }
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return Response.json({ error: "Type at least 2 characters." }, { status: 400 });
  const brand = (params.get("brand") ?? "").trim().slice(0, 60);
  const r = await searchRemote(q, apiKey, fetchImpl, brand);
  for (const err of r.errors) log(`food-search "${q}": ${err}`);
  if (r.failed) {
    return Response.json({ error: "search_failed", query: q, results: [] }, { status: 502 });
  }
  return Response.json(
    { query: q, results: r.results, usdaCount: r.usdaCount, offCount: r.offCount },
    // Don't let a CDN keep a partial result (e.g. USDA errored) for a day.
    { headers: { "Cache-Control": r.errors.length ? "no-store" : "public, max-age=86400" } },
  );
}
