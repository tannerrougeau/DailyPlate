/**
 * Named brands in food search and "Describe it" (L3, L10), shared by the server's ranking and the
 * app's matching. Both are loose: "kodiak" is Kodiak Cakes, and "protein waffles" can be Power Waffles.
 */
import type { FoodItem } from "./foodTypes";
import { foodWords } from "./foodWords";

type Named = Pick<FoodItem, "name" | "brand">;

const SMALL_WORDS = new Set(["and", "with", "the", "of", "in", "or", "for"]);
/** Selling words that products add, drop or swap: never needed for a match. */
const LOOSE = new Set(foodWords("protein power high energy nutrition packed frozen toaster"));
/** The unflavored version of a product: comes before a flavor nobody named. */
const PLAIN = new Set(foodWords("plain original classic regular traditional homestyle homestead buttermilk style non nonfat low fat reduced free"));
/** A product made for or from the food, not the food itself: "flapjack & waffle mix" isn't a waffle. */
const OTHER_PRODUCT = new Set(foodWords("mix syrup batter flour sauce dressing powder topping rub seasoning creamer"));
/** Words that start some brand names but usually just describe a food: "organic milk", "greek yogurt". */
const NOT_A_BRAND = new Set([
  ...LOOSE,
  ...PLAIN,
  ...SMALL_WORDS,
  ...foodWords("organic natural fresh whole light lite sweet simple simply good great best healthy homemade large small medium big hot cold half greek american italian mexican"),
]);

/** A product name's words without the small ones. */
const nameWords = (s: string) => foodWords(s).filter((w) => !SMALL_WORDS.has(w));
/** The words a product must have: the name without selling words, unless that's all there is ("protein powder"). */
export function coreWords(name: string): string[] {
  const all = [...new Set(nameWords(name))];
  const core = all.filter((w) => !LOOSE.has(w));
  return core.length > 0 ? core : all;
}

/** Whether a product is the named brand's: "kodiak" is Kodiak Cakes, "Kodiak Cakes" is KODIAK, "rx bar" is RXBAR. */
export function isBrand(food: Named, brand: string): boolean {
  const asked = foodWords(brand);
  if (asked.length === 0) return false;
  // Without a brand of its own, a product's name starts with it ("Chobani Plain Greek Yogurt").
  const own = foodWords(food.brand || food.name);
  const starts = (long: string[], short: string[]) => short.length > 0 && short.every((w, i) => long[i] === w);
  return (
    starts(own, asked) ||
    (Boolean(food.brand) && starts(asked, own)) ||
    (Boolean(food.brand) && own.join("") === asked.join(""))
  );
}

/**
 * How well a brand's product fits the food named, lower is closer; null when it's another product.
 * Flavors nobody named count against it, and a label serving with a count ("2 waffles") is preferred.
 */
export function productFit(name: string, brand: string, food: Named & Partial<Pick<FoodItem, "servingLabel">>): number | null {
  const brandWords = foodWords(`${brand} ${food.brand ?? ""}`);
  const asked = nameWords(name).filter((w) => !brandWords.includes(w) || !foodWords(brand).includes(w));
  const has = [...new Set(nameWords(food.name))];
  const all = [...has, ...brandWords];
  if (!coreWords(asked.join(" ")).every((w) => all.includes(w))) return null;
  const extra = has.filter((w) => !asked.includes(w) && !brandWords.includes(w) && !LOOSE.has(w) && !/\d/.test(w));
  if (extra.some((w) => OTHER_PRODUCT.has(w))) return null;
  const counted = /^\d+(\.\d+)?\s+[a-z]/i.test(food.servingLabel ?? "") && !/^[\d.]+\s*(g|ml|oz|fl oz)\b/i.test(food.servingLabel ?? "");
  return extra.filter((w) => !PLAIN.has(w)).length * 10 + (counted ? 0 : 5) + extra.length * 0.1;
}

/**
 * The brand's products that are the food named, closest first; ties keep the search's order. Label entries
 * come before USDA's per-100 g ones, which don't have the product's own serving.
 */
export function brandProducts<T extends Named & Partial<Pick<FoodItem, "servingLabel" | "generic">>>(name: string, brand: string, foods: T[]): T[] {
  return foods
    .flatMap((f, i) => {
      const fit = isBrand(f, brand) ? productFit(name, brand, f) : null;
      return fit === null ? [] : [{ f, i, fit }];
    })
    .sort((a, b) => Number(a.f.generic ?? false) - Number(b.f.generic ?? false) || a.fit - b.fit || a.i - b.i)
    .map((x) => x.f);
}

/** Words of a typed search that no generic food has, so they may be a brand ("kodiak" in "kodiak waffles"). */
export function maybeBrandWords(query: string, genericNames: string[]): string[] {
  const known = new Set(genericNames.flatMap(foodWords));
  return foodWords(query).filter((w) => w.length >= 3 && !NOT_A_BRAND.has(w) && !known.has(w));
}

/**
 * The brand in a typed search, from the products found: the typed words that start the most common
 * brand name, when most products with those words are that brand's. */
export function brandInQuery(query: string, candidates: string[], foods: Named[]): string | null {
  const typed = foodWords(query);
  const count = new Map<string, number>();
  for (const f of foods) {
    const own = foodWords(f.brand || f.name);
    let n = 0;
    while (n < own.length && typed.includes(own[n]!)) n++;
    const used = own.slice(0, n);
    // "kodiak" of Kodiak Cakes is enough; "nature" alone isn't Nature Valley unless "valley" is typed too.
    if (!used.some((w) => candidates.includes(w)) || (!candidates.includes(own[0]!) && n < own.length)) continue;
    const brand = f.brand ? used : used.filter((w) => candidates.includes(w));
    count.set(brand.join(" "), (count.get(brand.join(" ")) ?? 0) + 1);
  }
  const top = [...count].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  // A food word that also starts some brand ("toast" of Toast Crunch, "keto" of Keto And Co) is mostly in other brands' names.
  const brand = top[0].split(" ");
  const withWord = foods.filter((f) => { const all = foodWords(`${f.brand ?? ""} ${f.name}`); return brand.every((w) => all.includes(w)); });
  return top[1] * 2 > withWord.length ? top[0] : null;
}

/** The choices for "Not sure": the brand's closest products and other packaged ones first, then generic foods. */
export function unsureChoices(item: { name: string; brand: string | null; restaurant?: boolean }, results: FoodItem[]): FoodItem[] {
  const brand = item.brand?.trim();
  if (!brand) return results.slice(0, 3);
  const close = brandProducts(item.name, brand, results);
  const theirs = results.filter((f) => !close.includes(f) && isBrand(f, brand));
  // F6: at a restaurant chain, USDA's restaurant entries (first in `results`) rather than store products.
  const packaged = item.restaurant ? [] : results.filter((f) => !f.generic && !isBrand(f, brand));
  return [...[...close, ...theirs, ...packaged].slice(0, 3), ...results.filter((f) => f.generic && !isBrand(f, brand)).slice(0, 3)];
}
