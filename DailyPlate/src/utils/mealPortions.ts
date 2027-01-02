import type { DailyTargets, MealSlotId, MealTrackingEntry, PlannedMeal, Recipe, RecipeIngredient, RoleMultipliers } from "@/types";
import { additionsNutrition, additionsSizingExtra } from "@/utils/freeAdditions";
import { isBoneIn } from "@/utils/ingredientNutrition";
import type { MealSizes, MealSourceSlot, MealTimingPreference } from "@/types/profile";
import { resolveBeverage } from "@/utils/beverages";
import {
  cookedGramsOfLine,
  fitKcalTolerance,
  cookedWeightOfLines,
  nutritionOfLines,
  portionLines,
  scaleNutrients,
  sizePortion,
  UNIFORM_MULTIPLIERS,
  type PortionLine,
} from "@/utils/goalPortions";
import { addNutrients, gramsForIngredient, type NutrientVector } from "@/utils/ingredientNutrition";
import { hasLabelNutrition } from "@/utils/labelNutrition";
import { ADD_ON_NAMES, withSlotAddOns } from "@/utils/slotAddOns";
import { SNACK_PAIR_NAMES, sidesNutrition, snackPairing, suggestSides, type SideSuggestion } from "@/utils/mealSides";
import { isSnackPlanSlot } from "@/utils/planningPrefs";
import { isPickedSnack, pickedSnackMeal, pickedSnackText, type SnackFood } from "@/utils/snackFoods";
import { splitMealTargets, type MealTargetSlot } from "@/utils/mealTargets";
import {
  effectiveCarbVariationId,
  effectiveFatVariationId,
  effectiveVariationId,
  recipeFiberGrams,
  recipeIsMixedBatch,
  resolveRecipeIngredients,
  resolveRecipeMacros,
  shortIngredientName,
} from "@/utils/recipeDisplay";

export function isPackagedRecipe(recipe: Pick<Recipe, "tags">): boolean {
  return recipe.tags.includes("packaged");
}

export function mealIngredients(meal: PlannedMeal): RecipeIngredient[] {
  return resolveRecipeIngredients(
    meal.recipe,
    effectiveVariationId(meal),
    effectiveCarbVariationId(meal),
    effectiveFatVariationId(meal),
  );
}

/** Role multipliers for the user's serving; older saves without a portion use their uniform scale. */
export function mealMultipliers(meal: Pick<PlannedMeal, "portion" | "scale">): RoleMultipliers {
  if (meal.portion) return meal.portion.multipliers;
  const s = meal.scale > 0 ? meal.scale : 1;
  return { protein: s, carb: s, fat: s, vegetable: s };
}

function storedNutrition(meal: PlannedMeal): NutrientVector {
  const variationId = effectiveVariationId(meal);
  const carbId = effectiveCarbVariationId(meal);
  const macros = resolveRecipeMacros(meal.recipe, variationId, carbId, effectiveFatVariationId(meal));
  return {
    calories: macros.calories,
    protein: macros.protein,
    carbs: macros.carbs,
    fat: macros.fat,
    fiber: recipeFiberGrams(meal.recipe, variationId, carbId, effectiveFatVariationId(meal)),
  };
}

const nutritionCache = new WeakMap<Recipe, Map<string, NutrientVector>>();

/**
 * Food nutrition for the user's serving (recipe + sides), from the rounded amounts and ingredients.json.
 * Packaged items use their label; user recipes with an ingredient not in the table use their own values.
 */
export function mealFoodNutrition(meal: PlannedMeal): NutrientVector {
  const m = mealMultipliers(meal);
  const key = [
    effectiveVariationId(meal) ?? "",
    effectiveCarbVariationId(meal),
    effectiveFatVariationId(meal),
    m.protein, m.carb, m.fat, m.vegetable,
    JSON.stringify(meal.sides ?? []),
    JSON.stringify(meal.additions ?? []),
  ].join("|");
  let byRecipe = nutritionCache.get(meal.recipe);
  if (!byRecipe) {
    byRecipe = new Map();
    nutritionCache.set(meal.recipe, byRecipe);
  }
  const hit = byRecipe.get(key);
  if (hit) return hit;
  const ingredients = mealIngredients(meal);
  const label = hasLabelNutrition(meal.recipe, effectiveVariationId(meal));
  // No ingredients (something eaten instead of the plan): the stored numbers are the only ones.
  const matched = !label && ingredients.length > 0 && ingredients.every((ing) => gramsForIngredient(ing) != null);
  const food = matched
    ? (nutritionOfLines(portionLines(ingredients, m)) ?? storedNutrition(meal))
    : scaleNutrients(storedNutrition(meal), (m.protein + m.carb + m.fat) / 3);
  // S9: additions always count in the meal's totals.
  const value = addNutrients(addNutrients(food, sidesNutrition(meal.sides)), additionsNutrition(meal.additions));
  byRecipe.set(key, value);
  return value;
}

/** Rounded lines for `servings` portions (1 = the user's serving). */
export function mealPortionLines(meal: PlannedMeal, servings = 1): PortionLine[] {
  return portionLines(mealIngredients(meal), mealMultipliers(meal), servings);
}

/**
 * Household servings for one day in units of the user's serving. "Size today" shrinks only the
 * user's own serving, so everyone else's share is scaled back up to their normal amount.
 */
export function dayHouseholdServings(meal: Pick<PlannedMeal, "daySize">, householdMult: number): number {
  const d = meal.daySize;
  if (!d || householdMult <= 1) return householdMult;
  return 1 + (householdMult - 1) / d;
}

/** Servings the batch covers: household × planned leftover/batch portions. */
export function batchServings(meal: Pick<PlannedMeal, "mealPrep" | "daySize">, householdMult: number): number {
  return Math.max(1, dayHouseholdServings(meal, householdMult)) * Math.max(1, meal.mealPrep?.portionsCooked ?? 1);
}

/**
 * Size one meal to its target. Packaged items keep their label amounts; snacks are judged on
 * calories only. With `autoSide`, a meal that cannot fit gets one or two sides when that makes it fit.
 */
export function sizeMealToTarget(
  meal: PlannedMeal,
  target: DailyTargets,
  opts: { autoSide?: boolean; /** Size a packaged snack to this target (whole units, maybe a pairing). */ packagedSnackTarget?: DailyTargets } = {},
): PlannedMeal {
  const { generated: _generated, ...rest } = meal;
  if (isPackagedRecipe(meal.recipe)) {
    if (isSnackPlanSlot(meal.slot) && opts.packagedSnackTarget) {
      return sizePackagedSnack(rest, opts.packagedSnackTarget);
    }
    const n = mealFoodNutrition({ ...rest, portion: undefined, scale: 1 });
    return {
      ...rest,
      scale: 1,
      portion: { multipliers: { ...UNIFORM_MULTIPLIERS }, target: toTargets(n), kcalGap: 0, fits: true },
    };
  }
  const ingredients = mealIngredients(meal);
  const stored = storedNutrition(meal);
  const caloriesOnly = isSnackPlanSlot(meal.slot);
  // S9: free additions up to ~100 kcal don't re-size the meal; the rest counts like a side.
  const fixedExtra = addNutrients(sidesNutrition(meal.sides), additionsSizingExtra(meal.additions));
  const r = sizePortion(ingredients, target, stored, {
    extra: fixedExtra,
    caloriesOnly,
  });
  const sized: PlannedMeal = {
    ...rest,
    scale: 1,
    portion: { multipliers: r.multipliers, target, kcalGap: r.kcalGap, fits: r.fits },
  };
  if (!opts.autoSide || r.fits || meal.sides?.length) return sized;
  if (caloriesOnly) {
    // A snack that can't reach its target on its own gets a simple pairing (e.g. + apple).
    const pair = snackPairing(r.nutrition, target);
    if (!pair) return sized;
    const withPair = sizePortion(ingredients, target, stored, {
      extra: addNutrients(pair.nutrition, additionsSizingExtra(meal.additions)),
      caloriesOnly,
    });
    if (Math.abs(withPair.kcalGap) >= Math.abs(r.kcalGap)) return sized;
    return {
      ...sized,
      sides: pair.sides,
      portion: { multipliers: withPair.multipliers, target, kcalGap: withPair.kcalGap, fits: withPair.fits },
    };
  }
  const side = suggestSides(r.nutrition, target, meal.slot);
  if (!side?.fits) return sized;
  const withSide = sizePortion(ingredients, target, stored, {
    extra: addNutrients(side.nutrition, additionsSizingExtra(meal.additions)),
    caloriesOnly,
  });
  if (!withSide.fits) return sized;
  return {
    ...sized,
    sides: side.sides,
    portion: { multipliers: withSide.multipliers, target, kcalGap: withSide.kcalGap, fits: true },
  };
}

/** Most units of one packaged snack in a serving; past that, a pairing is added instead. */
export const MAX_PACKAGED_UNITS = 2;
/** A packaged snack under this share of its target gets a pairing. */
const PACKAGED_PAIR_BELOW = 0.75;

/**
 * Packaged snack sized to its target: 1 or 2 units of the item, and when that's still under 75%
 * of the target, a whole-food pairing (e.g. 2 string cheese + apple). Recomputed from scratch each
 * time, so earlier pairings are replaced; next-best-step add-ons are kept.
 */
function sizePackagedSnack(meal: PlannedMeal, target: DailyTargets): PlannedMeal {
  const keptSides = (meal.sides ?? []).filter((s) => ADD_ON_NAMES.has(s.name) || !SNACK_PAIR_NAMES.has(s.name));
  const unit = mealFoodNutrition({ ...meal, sides: undefined, portion: undefined, scale: 1 });
  const extra = sidesNutrition(keptSides);
  const units =
    unit.calories > 0
      ? Math.min(MAX_PACKAGED_UNITS, Math.max(1, Math.round((target.calories - extra.calories) / unit.calories)))
      : 1;
  const base = addNutrients(scaleNutrients(unit, units), extra);
  let sides = keptSides;
  let total = base;
  if (base.calories < target.calories * PACKAGED_PAIR_BELOW) {
    const pair = snackPairing(base, target);
    if (pair) {
      sides = [...keptSides, ...pair.sides];
      total = addNutrients(base, pair.nutrition);
    }
  }
  const multipliers = { protein: units, carb: units, fat: units, vegetable: units };
  const kcalGap = Math.round(total.calories - target.calories);
  return {
    ...meal,
    scale: 1,
    sides: sides.length > 0 ? sides : undefined,
    portion: { multipliers, target, kcalGap, fits: Math.abs(kcalGap) <= fitKcalTolerance(target) },
  };
}

function toTargets(n: NutrientVector): DailyTargets {
  return {
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    carbs: Math.round(n.carbs),
    fat: Math.round(n.fat),
    fiber: Math.round(n.fiber),
  };
}

const ZERO_TARGETS: DailyTargets = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

/** F7: the picked snack for its share of the day. What the user added to it counts like on any meal (S9). */
function sizePickedSnack(meal: PlannedMeal, foods: SnackFood[], target: DailyTargets): PlannedMeal {
  const kcal = Math.max(0, target.calories - additionsSizingExtra(meal.additions).calories);
  const next = pickedSnackMeal(meal.slot, foods, meal.pickedSnack!.turn, kcal, meal);
  return { ...next, portion: { ...next.portion!, target: toTargets(mealFoodNutrition(next)) } };
}

function addTargets(a: DailyTargets, b: Partial<DailyTargets> | null | undefined): DailyTargets {
  if (!b) return a;
  return {
    calories: a.calories + (b.calories ?? 0),
    protein: a.protein + (b.protein ?? 0),
    carbs: a.carbs + (b.carbs ?? 0),
    fat: a.fat + (b.fat ?? 0),
    fiber: (a.fiber ?? 0) + (b.fiber ?? 0),
  };
}

function drinkTotals(meals: PlannedMeal[]): DailyTargets {
  return meals.reduce<DailyTargets>(
    (acc, m) => {
      const d = resolveBeverage(m.beverageId);
      return {
        calories: acc.calories + d.calories,
        protein: acc.protein + d.protein,
        carbs: acc.carbs + d.carbs,
        fat: acc.fat + d.fat,
        fiber: (acc.fiber ?? 0) + d.fiber,
      };
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
  );
}

/**
 * Size every meal of a day to its share of the daily targets. Drinks, packaged snacks, and fixed
 * meals count first. Fixed meals are never changed: locked meals, meals already logged as eaten
 * (`fixedSlots`), and kept meals. Meals fresh from plan generation get an automatic side when
 * that makes them fit.
 */
export function applyGoalPortions(
  meals: PlannedMeal[],
  daily: DailyTargets,
  opts: {
    timing?: MealTimingPreference | null;
    /** Light / Normal / Large per meal (overrides timing). */
    sizes?: MealSizes;
    lockedSlots?: Set<MealSlotId>;
    fixedSlots?: Set<MealSlotId>;
    /** Fixed add-ons per meal from a "next best step" Yes, sized in like sides. */
    addOns?: Partial<Record<MealSlotId, RecipeIngredient[]>>;
    /** D4: freed share declined (the day ends lower). */
    declineFreed?: boolean;
    /** D9: Spread out for this main meal. */
    spread?: MealSourceSlot | null;
    /** D10: meals skipped today with a Yes to moving their calories; left as they are, take no share. */
    movedSlots?: Set<MealSlotId>;
    /** D7: food added today with a Yes to re-balancing (e.g. logged snacks); counts first. */
    extraFixed?: Partial<DailyTargets> | null;
    /** Internal: movedSlots after those meals were set aside. */
    movedList?: MealSlotId[];
    /** F3: main meals get sides automatically only when the user allowed it; otherwise they're offered. */
    autoAddSides?: boolean;
    /** D2: the user's own split. */
    customShares?: import("@/utils/mealTargets").CustomShares | null;
    /**
     * D1: what a logged meal actually came to, when it differs from the planned meal (something
     * else, or another number of servings). Fixed slots without an entry here count at the plan.
     */
    fixedNutrition?: Map<MealSlotId, DailyTargets>;
    /** D2: day pattern. */
    pattern?: import("@/types/profile").DayPattern | null;
    /** F7: the foods picked snacks are made from; without them (or on a locked day) they stay as they are. */
    snackFoods?: SnackFood[] | null;
  } = {},
): PlannedMeal[] {
  if (meals.length === 0 || !(daily.calories > 0)) return meals;
  const moved = opts.movedSlots;
  if (moved && moved.size > 0 && meals.some((m) => moved.has(m.slot))) {
    const open = meals.filter((m) => !moved.has(m.slot));
    const sized = applyGoalPortions(open, daily, {
      ...opts,
      movedSlots: undefined,
      movedList: meals.filter((m) => moved.has(m.slot)).map((m) => m.slot),
    });
    const bySlot = new Map(sized.map((m) => [m.slot, m] as const));
    return meals.map((m) => bySlot.get(m.slot) ?? m);
  }
  const movedList = opts.movedList;
  if (opts.addOns !== undefined || meals.some((m) => m.sides?.some((s) => ADD_ON_NAMES.has(s.name)))) {
    meals = meals.map((m) => {
      if (opts.lockedSlots?.has(m.slot) || opts.fixedSlots?.has(m.slot)) return m;
      const sides = withSlotAddOns(m.sides, opts.addOns?.[m.slot]);
      return JSON.stringify(sides ?? null) === JSON.stringify(m.sides ?? null) ? m : { ...m, sides };
    });
  }
  const isFixed = (m: PlannedMeal) =>
    opts.lockedSlots?.has(m.slot) ||
    opts.fixedSlots?.has(m.slot) ||
    (isPickedSnack(m) && opts.snackFoods ? false : m.kept === true && m.portion != null);
  const drinks = addTargets(drinkTotals(meals), opts.extraFixed);
  const split = {
    daily,
    drinks,
    timing: opts.timing,
    sizes: opts.sizes,
    declineFreed: opts.declineFreed,
    spread: opts.spread,
    movedSlots: movedList,
    custom: opts.customShares,
    pattern: opts.pattern,
  };
  const slotFor = (m: PlannedMeal, packaged?: Map<MealSlotId, PlannedMeal>): MealTargetSlot => {
    const pkg = packaged?.get(m.slot);
    if (isFixed(m) || pkg) {
      const logged = !pkg && opts.fixedSlots?.has(m.slot) ? opts.fixedNutrition?.get(m.slot) : undefined;
      return { slot: m.slot, kind: "fixed", nutrition: logged ?? toTargets(mealFoodNutrition(pkg ?? m)) };
    }
    return { slot: m.slot, kind: "cooked", daySize: m.daySize };
  };
  // Pass 1: picked snacks (F7), then packaged items, share the day like cooked meals and are sized to their share
  // (whole units, maybe a pairing). Pass 2 counts them at what they came to, so the main meals take the rest.
  const packaged = new Map<MealSlotId, PlannedMeal>();
  const isPicked = (m: PlannedMeal) => isPickedSnack(m) && !isFixed(m);
  let unreached: DailyTargets | null = null;
  if (meals.some(isPicked)) {
    const first = splitMealTargets({ ...split, slots: meals.map((m) => slotFor(m)) });
    for (const m of meals.filter(isPicked)) {
      const t = first[m.slot] ?? daily;
      const sized = sizePickedSnack(m, opts.snackFoods!, t);
      packaged.set(m.slot, sized);
      const n = sized.portion!.target;
      unreached = addTargets(unreached ?? ZERO_TARGETS, {
        calories: t.calories - n.calories,
        protein: t.protein - n.protein,
        carbs: t.carbs - n.carbs,
        fat: t.fat - n.fat,
        fiber: (t.fiber ?? 0) - (n.fiber ?? 0),
      });
    }
  }
  if (meals.some((m) => isPackagedRecipe(m.recipe) && !isFixed(m))) {
    const first = splitMealTargets({ ...split, slots: meals.map((m) => slotFor(m, packaged)) });
    for (const m of meals) {
      if (!isPackagedRecipe(m.recipe) || isFixed(m)) continue;
      const t = first[m.slot];
      packaged.set(m.slot, sizeMealToTarget(m, t ?? daily, { packagedSnackTarget: t }));
    }
  }
  // With freed share declined (D4) each meal keeps its own share, so what the snack can't reach is passed on here.
  const targets = splitMealTargets({ ...split, slots: meals.map((m) => slotFor(m, packaged)), passOn: opts.declineFreed ? unreached : null });
  return meals.map((m) => {
    if (isFixed(m)) return m;
    const pkg = packaged.get(m.slot);
    if (pkg) return pkg;
    const t = targets[m.slot];
    // F3: sides on main meals only with the setting on; F5 snack pairings stay automatic.
    const autoSide = m.generated === true && (isSnackPlanSlot(m.slot) || opts.autoAddSides === true);
    return t ? sizeMealToTarget(m, t, { autoSide }) : m;
  });
}

/** True when the portion signature differs (used to avoid store update loops). */
export function samePortions(a: PlannedMeal[], b: PlannedMeal[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((m, i) => {
    const o = b[i]!;
    if (m.slot !== o.slot || m.recipe.id !== o.recipe.id || m.scale !== o.scale) return false;
    return (
      m.generated === o.generated &&
      m.daySize === o.daySize &&
      JSON.stringify(m.portion ?? null) === JSON.stringify(o.portion ?? null) &&
      JSON.stringify(m.sides ?? null) === JSON.stringify(o.sides ?? null)
    );
  });
}

// ---------- Serving guidance ----------

const COUNT_DISH = /burrito|taco|wrap|quesadilla|sandwich/i;
const DISH_NOUN: [RegExp, string, string][] = [
  [/burrito/i, "burrito", "burritos"],
  [/taco/i, "taco", "tacos"],
  [/quesadilla/i, "quesadilla", "quesadillas"],
  [/wrap/i, "wrap", "wraps"],
  [/sandwich/i, "sandwich", "sandwiches"],
];

/** Parts cooked separately (bowls over rice, plated breakfasts) get per-component amounts. */
export function servedAsComponents(recipe: Recipe, lines: PortionLine[]): boolean {
  if (!recipeIsMixedBatch(recipe)) return true;
  const separateStarch = lines.some(
    (l) => l.role === "carb" && /rice|pasta|quinoa/i.test(l.ingredient.name),
  );
  if (!separateStarch) return false;
  if (/casserole|soup|stew|chili|skillet|bake|fried rice/i.test(recipe.name)) return false;
  const steps = recipe.instructions.join(" ").toLowerCase();
  return !/stir in (the )?(cooked )?(rice|pasta)|toss .*pasta|add (the )?(cooked )?(rice|pasta)|fold in (the )?(rice|pasta)/.test(
    steps,
  );
}

function dishCount(recipe: Recipe, lines: PortionLine[]): string | null {
  if (!COUNT_DISH.test(recipe.name)) return null;
  const noun = DISH_NOUN.find(([re]) => re.test(recipe.name));
  if (!noun) return null;
  const base = lines.find((l) => l.count != null && /tortilla|bagel|biscuit|croissant|bread|bun|english muffin/i.test(l.ingredient.name));
  if (!base || base.count == null) return null;
  const isBread = /bread/i.test(base.ingredient.name);
  const n = isBread ? Math.max(1, Math.round(base.count / 2)) : base.count;
  return `${n} ${n === 1 ? noun[1] : noun[2]}`;
}

function componentPart(line: PortionLine, cookedTogether: boolean): string {
  const short = shortIngredientName(line.ingredient.name);
  const label = short.charAt(0).toUpperCase() + short.slice(1);
  if (line.count != null) {
    const unit = line.ingredient.unit.toLowerCase();
    const n = line.count;
    if (/egg/i.test(line.ingredient.name)) return `${n} ${n === 1 ? "egg" : "eggs"}`;
    if (unit.startsWith("slice")) return `${n} ${n === 1 ? "slice" : "slices"} ${short}`;
    return `${n} ${short}`;
  }
  const cooked = cookedGramsOfLine(line, cookedTogether);
  const g = Math.round(cooked / 5) * 5;
  const cookedLabel = line.state === "raw" || line.state === "dry" || line.state === "cooked" ? " cooked" : "";
  // S7: say so when the weight includes bone.
  const bone = isBoneIn(line.ingredient.name) ? ", with bone" : "";
  return `${label} ${g} g${cookedLabel}${bone}`;
}

const PART_ORDER: PortionLine["role"][] = ["protein", "carb", "vegetable"];

/** Main parts of a serving cooked separately, e.g. ["Turkey 120 g cooked", "Rice 150 g cooked"]. */
export function servingParts(meal: PlannedMeal, servings = 1): string[] {
  return mealPortionLines(meal, servings)
    .filter((l) => PART_ORDER.includes(l.role) && (l.nutritionGrams ?? 0) > 0)
    .sort((a, b) => PART_ORDER.indexOf(a.role) - PART_ORDER.indexOf(b.role) || (b.nutritionGrams ?? 0) - (a.nutritionGrams ?? 0))
    .slice(0, 4)
    .map((l) => componentPart(l, false));
}

/** Cooked weight of one serving when the dish is cooked together; null when served as parts or counted. */
export function mixedServingGrams(meal: PlannedMeal): number | null {
  if (isPackagedRecipe(meal.recipe)) return null;
  const lines = mealPortionLines(meal, 1);
  if (lines.length === 0 || dishCount(meal.recipe, lines) || servedAsComponents(meal.recipe, lines)) return null;
  const g = cookedWeightOfLines(lines, true);
  return g > 0 ? g : null;
}

export type ServingSummary = {
  /** Short line for the meal card. */
  text: string;
  /** Combined cooked weight of the user's serving when the dish is cooked together. */
  grams: number | null;
};

/**
 * "Your serving: about 430 g", per-component amounts, or a count ("2 burritos").
 * A weighed batch replaces the estimate with the user's share of the real weight.
 */
export function servingSummary(meal: PlannedMeal, householdMult = 1): ServingSummary | null {
  if (isPackagedRecipe(meal.recipe)) return null;
  if (meal.pickedSnack) return { text: `Your serving: ${pickedSnackText(meal.recipe)}`, grams: null };
  const lines = mealPortionLines(meal, 1);
  if (lines.length === 0) return null;
  const count = dishCount(meal.recipe, lines);
  if (count) return { text: `Your serving: ${count}`, grams: null };
  if (!servedAsComponents(meal.recipe, lines)) {
    const estimate = cookedWeightOfLines(lines, true);
    const grams = meal.weighedBatchGrams
      ? meal.weighedBatchGrams / batchServings(meal, householdMult)
      : estimate;
    if (!(grams > 0)) return null;
    return { text: `Your serving: about ${Math.round(grams / 10) * 10} g`, grams };
  }
  const parts = lines
    .filter((l) => (l.role === "protein" || l.role === "carb") && (l.nutritionGrams ?? 0) > 0)
    .sort((a, b) => (b.nutritionGrams ?? 0) - (a.nutritionGrams ?? 0))
    .slice(0, 3)
    .map((l) => componentPart(l, false));
  if (parts.length === 0) return null;
  return { text: `Your serving: ${parts.join(" · ")}`, grams: null };
}

/** Estimated cooked weight of the whole batch (for the "Weigh your batch" hint). */
export function estimatedBatchCookedGrams(meal: PlannedMeal, householdMult = 1): number {
  const lines = mealPortionLines(meal, batchServings(meal, householdMult));
  return cookedWeightOfLines(lines, true);
}

/**
 * Short notice when the meal is outside the fit range and the user has not kept it. On Today, `dayGap` is what the day
 * is missing once the meals still planned are counted (D7): the meal is only under or over when the day is, and by no
 * more than that.
 */
export function fitNotice(meal: PlannedMeal, dayGap?: number): string | null {
  const p = meal.portion;
  if (!p || p.fits || meal.kept || isPackagedRecipe(meal.recipe)) return null;
  const tolerance = fitKcalTolerance(p.target);
  const off = Math.abs(p.kcalGap) > tolerance;
  // dayGap is above 0 when the day is under; kcalGap is below 0 when the meal is.
  if (off && dayGap != null && (Math.abs(dayGap) <= tolerance || dayGap > 0 !== p.kcalGap < 0)) return null;
  const gap = Math.round(Math.min(Math.abs(p.kcalGap), Math.abs(dayGap != null && off ? dayGap : p.kcalGap)) / 10) * 10;
  if (p.kcalGap < 0 && Math.abs(p.kcalGap) > tolerance) {
    return `This meal is about ${gap} kcal under your target.`;
  }
  if (p.kcalGap > 0 && p.kcalGap > tolerance) {
    return `This meal is about ${gap} kcal over your target.`;
  }
  return "This meal is a little under your protein target.";
}

/** Side to offer on the notice when the meal is under its calorie target by more than the fit tolerance. */
export function sideSuggestionFor(meal: PlannedMeal): SideSuggestion | null {
  const p = meal.portion;
  if (!p || p.fits || meal.kept || isPackagedRecipe(meal.recipe)) return null;
  return suggestSides(mealFoodNutrition(meal), p.target, meal.slot);
}

/**
 * D1: what a logged meal counts as when the rest of the day is split, or null to count the planned
 * meal as it is. Something else counts at what was logged; the planned recipe at another number of
 * servings counts at that many. The meal's drink is counted separately, so it's left out here.
 */
export function loggedFixedNutrition(meal: PlannedMeal, entry: MealTrackingEntry | undefined): DailyTargets | null {
  if (!entry || entry.status === "skipped" || entry.assumed) return null;
  const planned = (entry.source ?? "recipe") === "recipe" && (entry.recipeId ?? meal.recipe.id) === meal.recipe.id;
  if (planned) {
    const mult = entry.portionMultiplier ?? 1;
    if (!(mult > 0) || Math.abs(mult - 1) < 1e-9) return null;
    const n = toTargets(mealFoodNutrition(meal));
    return {
      calories: n.calories * mult,
      protein: n.protein * mult,
      carbs: n.carbs * mult,
      fat: n.fat * mult,
      fiber: (n.fiber ?? 0) * mult,
    };
  }
  if (typeof entry.calories !== "number") return null;
  return {
    calories: entry.calories,
    protein: entry.protein ?? 0,
    carbs: entry.carbs ?? 0,
    fat: entry.fat ?? 0,
    fiber: entry.fiber ?? 0,
  };
}
