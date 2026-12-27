/**
 * USDA and label nutrients in the app's units (N1). Shared by the food-search function, the scan function
 * and the data scripts, so imports are relative. A nutrient that isn't reported is left out, never 0.
 */
import type { MicroId } from "./nutrientTargets";

export type Micros = Partial<Record<MicroId, number>>;

/** USDA search results and detail records spell the same row differently. */
export type UsdaNutrientRow = {
  nutrientId?: number;
  value?: number;
  nutrient?: { id?: number };
  amount?: number;
};

const FIBER = 1079;
const TOTAL_SUGAR = [2000, 1063];
/** USDA nutrient ids already in the app's unit, best first. */
const IDS: Record<Exclude<MicroId, "vitaminD" | "folate">, number[]> = {
  calcium: [1087],
  iron: [1089],
  potassium: [1092],
  magnesium: [1090],
  zinc: [1095],
  vitaminA: [1106], // mcg RAE. 1104 is IU, which can't be turned into RAE without knowing its form.
  vitaminC: [1162],
  vitaminE: [1109], // alpha-tocopherol
  vitaminK: [1185], // phylloquinone
  vitaminB12: [1178],
  sodium: [1093],
  saturatedFat: [1258],
  addedSugar: [1235],
};
const VITAMIN_D_MCG = 1114;
const VITAMIN_D_IU = 1110;
export const VITAMIN_D_IU_PER_MCG = 40;
const VITAMIN_A_IU = 1104;

/** Enough digits that scaling back and forth doesn't drift. */
export const roundMicro = (n: number) => Number(n.toPrecision(6));

/** Fiber, vitamins, minerals, sodium, saturated fat and added sugar, per whatever amount the rows are for (100 g). */
export function usdaMicros(rows: UsdaNutrientRow[] | undefined): { fiber?: number; micros: Micros } {
  const get = (ids: number[]): number | null => {
    for (const id of ids) {
      for (const r of rows ?? []) {
        if ((r.nutrient?.id ?? r.nutrientId) !== id) continue;
        const v = r.amount ?? r.value;
        if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
      }
    }
    return null;
  };
  const micros: Micros = {};
  const put = (id: MicroId, v: number | null) => {
    if (v != null) micros[id] = roundMicro(v);
  };
  for (const [id, ids] of Object.entries(IDS)) put(id as MicroId, get(ids));
  // Older labels print vitamins A and D in IU. No vitamin A is none in any unit.
  if (micros.vitaminA == null && get([VITAMIN_A_IU]) === 0) micros.vitaminA = 0;
  const iu = get([VITAMIN_D_IU]);
  put("vitaminD", get([VITAMIN_D_MCG]) ?? (iu != null ? iu / VITAMIN_D_IU_PER_MCG : null));
  // DFE; total folate is the same number when no folic acid was added.
  put("folate", get([1190, 1177]));
  // USDA doesn't report added sugar for generic foods, but a food without sugar has none added.
  if (micros.addedSugar == null && get(TOTAL_SUGAR) === 0) micros.addedSugar = 0;
  return { fiber: get([FIBER]) ?? undefined, micros };
}

const MG = new Set<MicroId>(["calcium", "iron", "potassium", "magnesium", "zinc", "vitaminC", "vitaminE", "sodium"]);
const GRAMS = new Set<MicroId>(["saturatedFat", "addedSugar"]);

/** An amount in g, mg, mcg or IU (vitamin D only) in the unit the app uses; null when it can't be converted. */
export function toMicroUnit(id: MicroId, amount: number, unit: string): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const u = unit.trim().toLowerCase();
  const mcg =
    u === "g" ? amount * 1e6
    : u === "mg" ? amount * 1e3
    : u === "mcg" || u === "µg" || u === "ug" ? amount
    : u === "iu" && id === "vitaminD" ? amount / VITAMIN_D_IU_PER_MCG
    : null;
  if (mcg == null) return amount === 0 ? 0 : null;
  return roundMicro(GRAMS.has(id) ? mcg / 1e6 : MG.has(id) ? mcg / 1e3 : mcg);
}
