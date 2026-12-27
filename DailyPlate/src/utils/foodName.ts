/**
 * Short, readable names for logs, chips and meal cards: "Pork, fresh, loin, separable lean and fat, cooked, broiled"
 * → "Pork loin, broiled". Only words that say nothing about the food are dropped; a name is never cut by length.
 */

/** Commas inside parentheses don't split: "(includes boiling, microwaving)". */
const PARTS = /,\s*(?![^(]*\))/;
/** Notes about USDA's sample, not about what was eaten. */
const NOISE =
  /^(nfs|as ingredient|salad or cooking|from raw|dry heat|no added fat|fat not added|separable lean and fat|trimmed to .*|all grades|meat only|broilers? or fryers|(un)?enriched)$/i;
/** USDA group names before the food: "Nuts, almonds", "Cereals, oats, …". */
const GROUP = /^(fish|crustaceans|mollusks|nuts|seeds|beverages|alcoholic beverages?|cereals|cereals ready-to-eat|snacks|candies|sweeteners|spices|fats and oils)$/i;
const MEAT = /^(pork|beef|lamb|veal|chicken|turkey|bison|duck)$/i;
const CUT =
  /^(loin|tenderloin|sirloin|breast|thigh|drumstick|wing|leg|ribs?|spareribs|shoulder|belly|chuck|brisket|flank|round|shank|rump|top|bottom|eye|short|skirt|liver|back|neck)\b/i;
/** Ways of cooking that make "cooked" redundant. */
const METHOD = /^(pan-)?(broiled|roasted|baked|fried|grilled|boiled|hard-boiled|scrambled|poached|steamed|braised|stewed|microwaved|sauteed|omelet)\b/i;
/** Kinds written after the food: "Oil, olive" → "Olive oil", "Rice, white" → "White rice", "Beef, ground" → "Ground beef". */
const KIND_FIRST: [RegExp, RegExp][] = [
  [/^oil$/i, /^[a-z]+( [a-z]+)?$/i],
  [/^rice$/i, /^(white|brown|wild|black|red)$/i],
  [/^(beef|pork|turkey|chicken|lamb|bison|veal)$/i, /^ground$/i],
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function shortName(name: string): string {
  let parts = name
    .replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/i, "")
    .split(PARTS)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return name.trim();
  // "Restaurant, family style, coleslaw" → "Coleslaw (restaurant)"; "Restaurant, Chinese, …" keeps the kind.
  if (/^restaurant$/i.test(parts[0]!) && parts.length >= 3) {
    const kind = /^family style$/i.test(parts[1]!) ? "restaurant" : `${parts[1]} restaurant`;
    return `${shortName(parts.slice(2).join(", "))} (${kind})`;
  }
  if (/^fast foods?$/i.test(parts[0]!) && parts.length >= 2) return `${shortName(parts.slice(1).join(", "))} (fast food)`;
  if (parts.length > 1 && GROUP.test(parts[0]!)) parts = parts.slice(1);
  const head = parts[0]!;
  // "Egg omelet or scrambled egg" (USDA, no added fat) reads as "Scrambled egg".
  if (/^egg omelet or scrambled egg$/i.test(head)) parts[0] = "Scrambled egg";
  const cookedHow = parts.some((p) => METHOD.test(p));
  parts = parts.filter((p, i) => {
    if (i === 0) return true;
    if (NOISE.test(p) || (cookedHow && /^cooked$/i.test(p))) return false;
    if (MEAT.test(head) && /^fresh$/i.test(p)) return false;
    if (/^eggs?$/i.test(head) && /^whole$/i.test(p)) return false;
    return !(/^rice$/i.test(head) && /^regular$/i.test(p));
  });
  if (parts.length > 1) {
    if (KIND_FIRST.some(([food, kind]) => food.test(parts[0]!) && kind.test(parts[1]!))) {
      parts = [`${parts[1]} ${parts[0]!.toLowerCase()}`, ...parts.slice(2)];
    } else if (MEAT.test(parts[0]!) && CUT.test(parts[1]!)) {
      parts = [`${parts[0]} ${parts[1]}`, ...parts.slice(2)];
    }
  }
  return capital(parts.map((p) => p.replace(/^separable lean only$/i, "lean only")).join(", "));
}
