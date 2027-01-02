import type { PortionLine } from "@/utils/goalPortions";
import { cookedPerMeasured, normalizeUnit } from "@/utils/ingredientNutrition";
import { formatPracticalQty } from "@/utils/practicalScaling";

/** An amount in words for a prep tip, e.g. "210 g", "3", "2 tbsp", "195 g cooked". */
function inlineAmount(line: PortionLine): string | null {
  const ing = line.ingredient;
  const unit = normalizeUnit(ing.unit);
  if (line.grams == null) return null;
  if (unit === "pinch") return null;
  if (line.count != null) {
    if (/egg/i.test(ing.name) || unit === "large" || unit === "medium" || unit === "small" || unit === "each") {
      return formatPracticalQty(line.count);
    }
    return `${formatPracticalQty(line.count)} ${ing.unit}`;
  }
  if (unit === "tsp" || unit === "tbsp") return `${formatPracticalQty(ing.quantity)} ${ing.unit}`;
  if (line.stateLabel === "dry" && line.state === "cooked" && line.nutritionGrams != null) {
    // Steps handle the cooked food (e.g. "portion with rice"); the list shows the dry amount to weigh.
    return `${Math.round(line.nutritionGrams / 5) * 5} g cooked`;
  }
  return `${line.grams} g`;
}

export type PrepTip = { id: string; title: string; detail: string };

/** Short prep notes where technique changes the nutrition. */
export function prepTips(lines: PortionLine[]): PrepTip[] {
  const tips: PrepTip[] = [];
  const names = lines.map((l) => l.ingredient.name.toLowerCase());
  const has = (re: RegExp) => names.some((n) => re.test(n));

  const fat = lines.find((l) => /olive oil|\boil\b|butter/i.test(l.ingredient.name) && !/peanut|almond/i.test(l.ingredient.name));
  if (fat) {
    const amount = inlineAmount(fat);
    tips.push({
      id: "measure-oil",
      title: "Measure the oil instead of free-pouring",
      detail: `Use a measuring spoon${amount ? ` (${amount})` : ""}. Oil is about 120 kcal per tablespoon, and a free pour is often two or three times that.`,
    });
  }
  if (has(/ground (turkey|beef|chicken|pork)|lean ground/)) {
    tips.push({
      id: "drain-meat",
      title: "Drain the fat from the ground meat",
      detail: "After browning, tilt the pan and spoon off the melted fat, or blot with a paper towel. The numbers assume lean meat; draining keeps you at or under them.",
    });
  }
  if (has(/thigh/) && has(/skin|bone-in/)) {
    tips.push({
      id: "remove-skin",
      title: "Remove the skin",
      detail: "Most of the fat in a chicken thigh is in the skin. Take it off before eating to stay close to the planned fat.",
    });
  }
  const rice = lines.find((l) => l.stateLabel === "dry" && /rice/i.test(l.ingredient.name));
  if (rice && rice.grams != null) {
    const cooked = Math.round((rice.nutritionGrams ?? rice.grams * cookedPerMeasured(rice.ingredient.name)) / 5) * 5;
    tips.push({
      id: "weigh-rice",
      title: "Weigh the rice dry",
      detail: `Weigh ${rice.grams} g of dry rice before cooking. It cooks to about ${cooked} g; cooked weight varies with the water used, so the dry weight is the reliable measure.`,
    });
  }
  const pasta = lines.find((l) => l.state === "dry" && /pasta|spaghetti|penne|noodle/i.test(l.ingredient.name));
  if (pasta && pasta.grams != null) {
    tips.push({
      id: "weigh-pasta",
      title: "Weigh the pasta dry",
      detail: `Weigh ${pasta.grams} g of dry pasta before boiling. It cooks to about ${Math.round((pasta.grams * cookedPerMeasured(pasta.ingredient.name)) / 5) * 5} g, depending on how long it cooks.`,
    });
  }
  if (has(/peanut butter|almond butter|cheese|cheddar|parmesan|feta/)) {
    tips.push({
      id: "level-measure",
      title: "Level off nut butter and cheese",
      detail: "Use a level spoon or cup. A heaping tablespoon of nut butter can be close to double the amount.",
    });
  }
  return tips;
}
