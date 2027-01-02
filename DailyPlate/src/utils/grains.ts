/**
 * G7: rice, pasta and other grains are bought dry, and recipes often list them cooked. How much they gain is in
 * grainYield.ts.
 */
import { USDA_GRAINS, type GrainId } from "@/utils/grainYield";
import { foodWords } from "@/utils/foodWords";
import { formatPracticalQty } from "@/utils/practicalScaling";
import { firstIngredientOption, normalizeUnit } from "@/utils/ingredientNutrition";

/** What each grain is called. The first names are the plain food; after "|" come kinds of it. */
const NAMES: Record<GrainId, string> = {
  rice: "rice, white rice | jasmine rice, basmati rice, sushi rice, arborio rice",
  "brown rice": "brown rice | brown basmati rice, brown jasmine rice",
  "wild rice": "wild rice",
  pasta:
    "pasta | spaghetti, penne, penne pasta, macaroni, elbow macaroni, elbow pasta, fusilli, rigatoni, rotini, linguine, fettuccine, farfalle, ziti, orzo, orzo pasta, angel hair, angel hair pasta, lasagna noodles, noodles, protein pasta, chickpea pasta, lentil pasta",
  "whole wheat pasta": "whole wheat pasta, whole pasta | whole wheat spaghetti, whole wheat penne",
  "egg noodles": "egg noodles",
  "rice noodles": "rice noodles",
  soba: "soba, soba noodles",
  oats: "oats, oatmeal",
  quinoa: "quinoa | red quinoa, white quinoa",
  couscous: "couscous | pearl couscous, whole wheat couscous",
  bulgur: "bulgur, bulgur wheat",
  barley: "barley",
  millet: "millet",
  farro: "farro, spelt",
  buckwheat: "buckwheat, buckwheat groats, kasha",
  amaranth: "amaranth",
  teff: "teff",
  grits: "grits, corn grits, polenta",
  farina: "farina, cream wheat",
};
const wordKey = (words: string[]) => [...new Set(words)].sort().join(" ");
const byName = new Map<string, { id: GrainId; plain: boolean }>();
for (const [id, names] of Object.entries(NAMES) as [GrainId, string][])
  names.split("|").forEach((part, i) => part.split(",").forEach((name) => byName.set(wordKey(foodWords(name)), { id, plain: i === 0 })));

/** Said when it's already cooked, as with leftovers. */
const COOKED = /\b(cooked|left[- ]?overs?|steamed|boiled)\b/gi;
/** Sold already cooked, in a pouch. */
const READY = /\b(microwave|microwavable|pre-?cooked|ready[- ]to[- ](eat|heat|serve)|ready(?= rice)|pouch)\b/gi;
const DRY = /\b(dry|dried|uncooked|raw)\b/gi;
/** Says nothing about which grain it is. */
const DETAIL = new Set(foodWords("long medium short grain grains regular enriched unenriched parboiled converted instant quick old fashioned rolled steel cut organic plain pearled roasted hulled microwave microwavable precooked ready to eat heat serve pouch cereal cereals and of the some nfs"));

export type Grain = {
  id: GrainId;
  cooked: boolean;
  /** Just "rice" or "pasta", not a kind such as basmati or penne. */
  plain: boolean;
  /** The name without "cooked" or "dry": "white rice". */
  bare: string;
  kind: string;
  /** Bought cooked, in a pouch. */
  pouch: boolean;
};

const tidy = (s: string) => s.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/^[\s,]+|[\s,]+$/g, "");

const known = new Map<string, Grain | null>();
/** The grain a name stands for, or null: "rice vinegar" and "pasta sauce" are other foods. Planning asks often, so it's kept. */
export function grainOf(name: string): Grain | null {
  if (!known.has(name)) known.set(name, readGrain(name));
  return known.get(name)!;
}

function readGrain(name: string): Grain | null {
  const text = firstIngredientOption(name).toLowerCase();
  const plainText = text.replace(/\bwith(out)?\b.*$/, " ").replace(/\([^)]*\)/g, " ").replace(COOKED, " ").replace(DRY, " ");
  const words = foodWords(plainText);
  const kind = wordKey(words.filter((w) => !DETAIL.has(w)));
  const found = byName.get(kind) ?? byName.get(wordKey(words));
  if (!found) return null;
  // "Cooked rice" says cooked; "uncooked" doesn't. Dry unless it says so.
  const pouch = text.search(READY) >= 0;
  return { ...found, kind, cooked: pouch || text.search(COOKED) >= 0, bare: tidy(plainText), pouch };
}

/** The same grain, whatever its state; a kind covers the plain food ("basmati rice" for rice), not another kind. */
export const grainCovers = (have: Grain, need: Grain) => have.id === need.id && (need.plain || have.kind === need.kind);

/** Weight of a cup, dry or cooked; null when USDA has none. */
export const grainCupGrams = (g: Grain) => USDA_GRAINS[g.id][g.cooked ? "cooked" : "dry"].cupGrams;

/** Beans are canned unless the user says dried. */
const BEANS = /\b(black|kidney|pinto|navy|cannellini|garbanzo|lima|great northern|butter|white|mixed) beans?\b|^\s*(canned |dried |dry |cooked )*beans?\b|\bchickpeas?\b/i;
export const isBeans = (name: string) => BEANS.test(name);
const saysDried = (name: string) => name.search(DRY) >= 0;
export const isDriedBeans = (name: string) => isBeans(name) && saysDried(name);

/**
 * The name a pantry food is kept under. Dry grains keep just their name, so a save from before this rule ("rice") reads as
 * dry; leftovers start with "cooked" and dried beans with "dried".
 */
export function pantryName(name: string): string {
  const grain = grainOf(name);
  if (grain?.pouch) return grain.bare.search(READY) >= 0 ? grain.bare : `precooked ${grain.bare}`;
  if (grain) return grain.cooked ? `cooked ${grain.bare}` : grain.bare;
  if (isBeans(name)) {
    const bare = tidy(name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(DRY, " ").replace(/\bcanned\b/g, " "));
    return saysDried(name) ? `dried ${bare}` : bare;
  }
  return name;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** What a pantry row or chip says: "Rice (dry)", "Cooked rice", "Black beans (canned)". */
export function pantryLabel(name: string): string {
  const kept = pantryName(name);
  const grain = grainOf(kept);
  if (grain) return grain.cooked ? capital(kept) : `${capital(grain.bare)} (dry)`;
  return capital(kept) + (isBeans(kept) && !isDriedBeans(kept) ? " (canned)" : "");
}

/** How a dry grain is listed to buy: "Rice (dry)", "Basmati rice (dry)". */
export const dryGrainName = (g: Grain) => `${capital(g.plain ? g.id : g.bare)} (dry)`;

// ── Package sizes (G5) ───────────────────────────────────────────────────────

type Package = { grams: number; size: string; kind: string };
const LB_BAG: Package[] = [{ grams: 454, size: "1 lb", kind: "bag" }, { grams: 907, size: "2 lb", kind: "bag" }];
const PACKAGES: Partial<Record<GrainId, Package[]>> = {
  rice: [...LB_BAG, { grams: 2268, size: "5 lb", kind: "bag" }],
  "brown rice": [...LB_BAG, { grams: 2268, size: "5 lb", kind: "bag" }],
  "wild rice": [{ grams: 227, size: "8 oz", kind: "bag" }, { grams: 454, size: "1 lb", kind: "bag" }],
  pasta: [{ grams: 454, size: "1 lb", kind: "box" }],
  "whole wheat pasta": [{ grams: 454, size: "1 lb", kind: "box" }],
  "egg noodles": [{ grams: 340, size: "12 oz", kind: "bag" }],
  "rice noodles": [{ grams: 227, size: "8 oz", kind: "pack" }, { grams: 454, size: "1 lb", kind: "pack" }],
  soba: [{ grams: 227, size: "8 oz", kind: "pack" }],
  oats: [{ grams: 510, size: "18 oz", kind: "canister" }, { grams: 1191, size: "42 oz", kind: "canister" }],
  couscous: [{ grams: 283, size: "10 oz", kind: "box" }],
};
/** Pasta made from beans or with added protein comes in smaller boxes. */
const SMALL_PASTA: Package[] = [{ grams: 227, size: "8 oz", kind: "box" }];

/** The common package, or packages, that hold this much: "1 lb bag", "2 × 1 lb boxes". */
export function grainPackage(g: Grain, grams: number): string {
  const sizes = /\b(protein|chickpea|lentil)\b/.test(g.kind) ? SMALL_PASTA : (PACKAGES[g.id] ?? LB_BAG);
  const one = sizes.find((p) => p.grams >= grams);
  if (one) return `${one.size} ${one.kind}`;
  const big = sizes[sizes.length - 1]!;
  return `${Math.ceil(grams / big.grams)} × ${big.size} ${big.kind}${/x$/.test(big.kind) ? "es" : "s"}`;
}

/** A pouch of ready-cooked rice or another grain, as usually sold. */
const POUCH = { grams: 250, size: "8.8 oz" };

/** How much of a pouch to use: "⅔ of an 8.8 oz pouch", "2 pouches (8.8 oz each)". */
export function pouchShare(grams: number): string {
  const share = grams / POUCH.grams;
  if (share > 1.125) return `${formatPracticalQty(Math.round(share * 2) / 2)} pouches (${POUCH.size} each)`.replace(/^1 pouches \((.*) each\)$/, "one $1 pouch");
  const parts: [number, string][] = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];
  const [, text] = parts.reduce((a, b) => (Math.abs(b[0] - share) < Math.abs(a[0] - share) ? b : a));
  return text ? `${text} of an ${POUCH.size} pouch` : `one ${POUCH.size} pouch`;
}

/** Pouches to buy: "1 × 8.8 oz pouch". */
export function pouchesToBuy(grams: number): string {
  const n = Math.max(1, Math.ceil(grams / POUCH.grams));
  return `${n} × ${POUCH.size} ${n === 1 ? "pouch" : "pouches"}`;
}

/** Grams in an amount of a dry or cooked grain by weight or cup; the caller gives the units it knows. */
export function grainGrams(g: Grain, quantity: number, unit: string, mass: Record<string, number>, volume: Record<string, number>): number | null {
  const u = normalizeUnit(unit);
  if (mass[u]) return quantity * mass[u]!;
  if (g.pouch && u === "pouch") return quantity * POUCH.grams;
  const cup = grainCupGrams(g);
  return volume[u] && cup != null ? (quantity * cup * volume[u]!) / volume.cup! : null;
}
