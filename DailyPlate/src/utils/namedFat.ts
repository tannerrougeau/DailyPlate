/**
 * F6: a fat the user names ("buttered", "with oil") replaces the restaurant's oil for the dish it's named with, and
 * only that one: "restaurant steak and buttered toast" keeps the steak's oil.
 */
import { foodWords } from "@/utils/foodWords";
import { plainIngredient } from "@/utils/plainIngredients";
import { BREAD_FOOD } from "@/utils/sandwich";
import { BUTTER_TBSP } from "@/utils/sandwichPortions";

type Food = { name: string; brand: string | null; amount: number | null; unit: string | null; restaurant?: boolean; fat?: string; fatNamed?: boolean; split?: boolean; typical?: boolean; grams?: number; offers?: number[] };

const OTHER_BUTTER = "peanut|almond|cashew|nut|seed|sunflower|apple|cookie|cocoa|body";
const NOT_FAT = new RegExp(`\\b(${OTHER_BUTTER}) butter\\b`, "i");
const FAT = /^(oil|butter|ghee|margarine|lard|shortening)$/;
const fatOf = (f: { name: string }): string | null => {
  const kind = NOT_FAT.test(f.name) ? null : plainIngredient(f.name);
  return kind && FAT.test(kind) ? kind : null;
};
/** Fats as they're written; not "no butter", "peanut butter" or "butter lettuce". */
const MENTION = new RegExp(`(?<!\\b(?:no|not|without|${OTHER_BUTTER}) )\\b(?:(buttered)|(oil|butter|ghee|margarine|lard|shortening)(?! (?:lettuce|beans?|chicken|cookies?)\\b))\\b`, "g");
/** Where one dish ends and the next begins. "And butter" goes on with the same one. */
const NEXT_DISH = /[,;\n]|\.(?!\d)|\b(?:plus|then|also|and)\b(?! (?:(?:some|a little|melted|olive|vegetable|canola|avocado) )*(?:butter(?!ed)|oil|ghee|margarine)\b)/g;

/** The foods of one dish: a fat among them replaces the oil of them all. */
export function withDishFat<T extends Food>(dish: T[]): T[] {
  return dish.some((f) => fatOf(f)) ? dish.map((f) => (f.restaurant ? { ...f, fatNamed: true } : f)) : dish;
}

/** Bread outside a sandwich that was "buttered": the bread and its butter, 1 tbsp with 2 offered (B3). */
function withBreadButter<T extends Food>(text: string, foods: T[], inDish: (f: T) => boolean): T[] {
  const added = { amount: BUTTER_TBSP[0]!, unit: "tbsp", grams: 14 * BUTTER_TBSP[0]!, typical: true, offers: [...BUTTER_TBSP] };
  const buttered = (f: T) => {
    if (inDish(f) || f.split || f.brand || !BREAD_FOOD.test(f.name.trim())) return false;
    const word = f.name.trim().split(/\s+/).at(-1)!.replace(/s$/i, "");
    return new RegExp(`^buttered\\b|\\bbuttered (?:[\\w-]+ ){0,2}${word}|\\b${word}s? (?:(?:that|which) (?:was|were|is) )?(?:buttered|(?:with|and) (?:some )?butter)\\b`, "i").test(`${f.name}\n${text}`);
  };
  const breads = foods.filter(buttered);
  if (breads.length === 0) return foods;
  const listed = foods.find((f) => !inDish(f) && fatOf(f) === "butter");
  return foods.flatMap((f): T[] => {
    if (f === listed) return [f.amount == null ? { ...f, ...added } : f];
    if (!breads.includes(f)) return [f];
    const { restaurant: _r, ...bread } = { ...f, name: f.name.replace(/^buttered\s+/i, "") };
    const own = [bread as T];
    return listed || f !== breads[0] ? own : [...own, { name: "butter", brand: null, confidence: 1, ...added } as unknown as T];
  });
}

/** "Cooked in butter", "fried with a little olive oil"; not tuna in oil. */
const COOKED_IN = new RegExp(
  `\\b(?:pan[- ]?|stir[- ]?)?(cooked|made|fried|saut[eé]ed|seared|grilled|roasted|baked|broiled|scrambled) (?:in|with) (?:(\\d+(?:\\.\\d+)?) ?(tbsp|tsp|tablespoons?|teaspoons?) (?:of )?)?((?:(?!(?:no|and|or|in|with|${OTHER_BUTTER})\\b)[\\w-]+ ){0,3}?)(oil|butter|ghee|margarine|lard|shortening)\\b(?! (?:sauce|lettuce|beans?|spray))`,
  "i",
);

/** A fat the food was cooked in is a food of its own (L10), also when the AI left it in the name or out of the list. */
export function withCookingFats<T extends Food>(text: string, foods: T[]): T[] {
  let out = foods.map((f) => {
    const m = COOKED_IN.exec(f.name);
    if (!m || f.brand || m.index === 0) return f;
    const food = f.name.slice(0, m.index).replace(/[\s,]+$/, "");
    return { ...f, name: /cooked|made/i.test(m[1]!) ? food : `${m[1]!.toLowerCase()} ${food}` };
  });
  for (const m of text.matchAll(new RegExp(COOKED_IN.source, "gi"))) {
    const kind = m[5]!.toLowerCase();
    const said = m[2] ? { amount: Number(m[2]), unit: /^t(ea)?s/i.test(m[3]!) ? "tsp" : "tbsp" } : { amount: 1, unit: "tbsp", typical: true, offers: [...BUTTER_TBSP] };
    const listed = out.find((f) => fatOf(f) === kind);
    if (listed) {
      if (listed.amount == null) out = out.map((f) => (f === listed ? { ...f, ...said } : f));
      continue;
    }
    const before = foodWords(text.slice(0, m.index));
    const at = (f: T) => Math.max(...foodWords(f.name).map((w) => before.lastIndexOf(w)));
    const owner = [...out].sort((a, b) => at(b) - at(a))[0];
    if (!owner || at(owner) < 0) continue;
    const fat = { name: `${/\b(olive|vegetable|canola|avocado|coconut|sesame) $/i.exec(m[4]!)?.[0].toLowerCase() ?? ""}${kind}`, brand: null, confidence: 1, ...said } as unknown as T;
    out = out.flatMap((f) => (f === owner ? [f, fat] : [f]));
  }
  return out;
}

/** Marks the foods whose dish has a fat named with it, so neither a restaurant's nor frying oil is added too. `dish`: the foods listed as one dish's parts. */
export function withNamedFats<T extends Food>(text: string, listed: T[], dish: T[]): T[] {
  const t = text.toLowerCase();
  const inDish = (f: T) => dish.includes(f);
  const foods = withBreadButter(t, listed, inDish);
  const fats = new Set(foods.map(fatOf).filter(Boolean));
  const named = new Set<T>(dish.some((f) => fatOf(f)) ? dish : []);

  // The dishes as written, each with its foods.
  const cuts = [...t.matchAll(NEXT_DISH)].map((m) => m.index);
  const pieces = [0, ...cuts].map((from, i) => ({ from, to: cuts[i] ?? t.length }));
  const others = foods.filter((f) => !fatOf(f));
  const words = pieces.map((p) => foodWords(t.slice(p.from, p.to)));
  const pieceOf = new Map(
    others.map((f) => {
      const hits = words.map((ws) => foodWords(f.name).filter((w) => ws.includes(w)).length);
      const most = Math.max(...hits);
      return [f, most > 0 ? hits.indexOf(most) : -1] as const;
    }),
  );
  /** Where a food is written, by the last of its words. */
  const at = (f: T, from: number, to: number) => {
    const ws = foodWords(f.name);
    return Math.max(-1, ...[...t.slice(from, to).matchAll(/[a-z0-9]+/g)].filter((m) => ws.includes(foodWords(m[0])[0] ?? "")).map((m) => from + m.index));
  };
  for (const m of t.matchAll(MENTION)) {
    // A fat that isn't in the list would be lost, so the restaurant's stays.
    if (!fats.has(m[1] ? "butter" : m[2]!)) continue;
    let i = pieces.findIndex((p) => m.index >= p.from && m.index < p.to);
    const here = (n: number) => others.filter((f) => pieceOf.get(f) === n);
    // "Salmon, cooked in butter": with the food before it.
    while (i > 0 && here(i).length === 0) i--;
    const { from, to } = pieces[i]!;
    const mine = here(i).map((f) => ({ f, at: at(f, from, to) }));
    const before = mine.filter((x) => x.at < m.index).sort((a, b) => b.at - a.at)[0];
    const next = mine.filter((x) => x.at > m.index).sort((a, b) => a.at - b.at)[0];
    // "Buttered toast" and "toast with butter" are the bread's own; "steak with mushrooms in butter" is one dish.
    const own = m[1] && next ? next : before && BREAD_FOOD.test(before.f.name.trim()) ? before : !before && next ? next : null;
    for (const f of own ? [own.f] : mine.map((x) => x.f)) for (const g of inDish(f) ? dish : [f]) named.add(g);
  }
  return foods.map((f) => ((f.restaurant || f.fat === "fried") && named.has(f) ? { ...f, fatNamed: true } : f));
}
