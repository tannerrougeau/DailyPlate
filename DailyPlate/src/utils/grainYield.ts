/**
 * The one source for how much heavier a grain is cooked than dry, used by recipe pages and the grocery list (G7). It comes
 * from USDA's calories for both (src/data/grains.json, scripts/fetchGrains.ts): the water adds none.
 */
import grainJson from "@/data/grains.json";

type Side = { fdcId: number; description: string; kcal: number; cupGrams: number | null };
export type GrainId = keyof typeof grainJson;
export const USDA_GRAINS = grainJson as Record<GrainId, { dry: Side; cooked: Side }>;

/** Cooked weight ÷ dry weight: about 2.81 for white rice, 2.35 for pasta. */
export const grainYield = (id: GrainId) => USDA_GRAINS[id].dry.kcal / USDA_GRAINS[id].cooked.kcal;

/** Grams of a grain as shown to weigh or buy, to the nearest 5 g. */
export const roundDryGrams = (grams: number) => Math.max(5, Math.round(grams / 5) * 5);
