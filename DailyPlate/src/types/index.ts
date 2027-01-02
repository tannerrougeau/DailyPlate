import type { MicroGaps, Micros } from "@/utils/micros";
export type RecipeMealSlotId = "breakfast" | "lunch" | "dinner" | "snack";
export type MealSlotId = RecipeMealSlotId | "snack_2" | "snack_3";

export type KitchenEquipmentId =
  | "oven"
  | "stovetop"
  | "microwave"
  | "air_fryer"
  | "slow_cooker"
  | "instant_pot"
  | "grill"
  | "blender"
  | "toaster_oven";

/** How a recipe is cooked. */
export type CookMethod = "oven" | "stovetop" | "microwave" | "no_cook";

/** Equipment and effort, used by cooking limits. */
export interface RecipeEffort {
  /** Ways to make it; each way lists everything it needs (any one way is enough). */
  methods: CookMethod[][];
  chopping: "little" | "moderate";
  /** Hands-on minutes (oven and simmer time are hands-off). */
  activeMinutes: number;
}

/** Lower-calorie swap for white rice in rice-based recipes. */
export type CarbVariationId = "white-rice" | "riced-cauliflower" | "riced-broccoli";

/** Pan fat used to cook: olive oil is the default; butter is a swap, not a new recipe. */
export type FatVariationId = "olive-oil" | "butter";

export type IngredientCategory =
  | "Produce"
  | "Protein"
  | "Dairy"
  | "Pantry"
  | "Grains"
  | "Spices";

/** How an ingredient scales in goal-based portions. Default comes from ingredients.json. */
export type IngredientRole = "protein" | "carb" | "fat" | "vegetable" | "flavor";

export interface RecipeIngredient {
  name: string;
  quantity: number;
  unit: string;
  category: IngredientCategory;
  /** Per-recipe override of the ingredients.json role. */
  role?: IngredientRole;
}

export interface RecipeVariationDetail {
  id: string;
  label: string;
  ingredients: RecipeIngredient[];
  instructions: string[];
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  /** When true, this variation replaces recipe.ingredients/instructions instead of adding to them. */
  replaceBase?: boolean;
  /** Change base ingredient amounts for this build, by ingredient name (e.g. half the vanilla whey). */
  baseQuantities?: Record<string, number>;
  /** Slot tags for this build. Omitted = inherit the recipe's mealSlots. */
  mealSlots?: RecipeMealSlotId[];
  /** When set, overrides recipe-level meal-prep eligibility for this build. */
  mealPrep?: boolean;
  /** Per-serving weight (grams) for this variation when known. */
  servingWeightGrams?: number;
}

export interface Recipe {
  id: string;
  number: number;
  name: string;
  cuisine: string;
  tags: string[];
  mealSlots: RecipeMealSlotId[];
  /** Tools this recipe needs. Omitted = any basic kitchen is fine. */
  equipment?: KitchenEquipmentId[];
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Optional authored fiber (g). When omitted, estimated from ingredients. */
  fiber?: number;
  /** N1: nutrients per serving, for recipes built from searched foods (see micros.ts). */
  micros?: Micros;
  microGaps?: MicroGaps;
  /** One serving's foods, for recipes built from searched foods and meals eaten instead of the plan. */
  foods?: LoggedFood[];
  prepMinutes: number;
  cookMinutes: number;
  /** How many servings the ingredient list makes (default 1). Stored macros are per serving. */
  servings?: number;
  ingredients: RecipeIngredient[];
  instructions: string[];
  /** @deprecated Use variationDetails — labels only. */
  variations?: string[];
  /** Full ingredients and steps per flavor/build. */
  variationDetails?: RecipeVariationDetail[];
  /** Per-serving weight (grams) at recipe base scale. */
  servingWeightGrams?: number;
  /** Total batch weight (grams) for standard jar meal-prep batch. */
  batchWeightGrams?: number;
  /** Standard number of jar/servings in a meal-prep batch. */
  mealPrepBatchServings?: number;
  /** Storage, reheating, and freezing guidance for batch cooking. */
  mealPrepNotes?: string;
  /** Custom photo path under /public (e.g. /recipes/my-dish.png). */
  imageUrl?: string;
  /** Extra search terms (e.g. a former name) so filters still find the recipe. */
  searchAliases?: string[];
  /**
   * mixed = cooked together (show combined batch weight).
   * assembled = parts cooked separately (serving lines, no mixed weight).
   */
  cookStyle?: "mixed" | "assembled";
  /** Saved by the current user; included in generation and the Recipes list. */
  isUserRecipe?: boolean;
  /** Equipment and effort (built-ins get theirs from recipeEffort.ts). */
  effort?: RecipeEffort;
}

/**
 * A built-in recipe as authored: nutrition is computed from ingredients.json at load, so only
 * packaged items (label values) carry calories and macros.
 */
export type RecipeSource = Omit<Recipe, "calories" | "protein" | "carbs" | "fat"> &
  Partial<Pick<Recipe, "calories" | "protein" | "carbs" | "fat">>;

/** Links meals cooked in one batch across multiple days. */
export type MealPrepSource = "weekly_prep" | "low_complexity" | "manual";

export interface MealPrepInfo {
  batchId: string;
  portionsCooked: number;
  portionIndex: number;
  source?: MealPrepSource;
  /** First day the batch was cooked (for leftover labeling). */
  cookDateKey?: string;
  /**
   * S10 / G3: on a leftover day, the regular meal the batch took the place of. If the cook day is
   * skipped, it goes back on the plan (and the grocery list).
   */
  replacedMeal?: PlannedMeal;
}

export type BeverageId =
  | "water"
  | "diet"
  | "milk"
  | "fat_free_milk"
  | "sweetened"
  | "protein_drink"
  | "none";

export interface PlannedMeal {
  slot: MealSlotId;
  recipe: Recipe;
  scale: number;
  mealPrep?: MealPrepInfo;
  /** Saved flavor/build for recipes with variationDetails. */
  selectedVariationId?: string;
  /** Carb base swap when the recipe includes white rice. */
  selectedCarbVariationId?: CarbVariationId;
  /** Olive oil (default) or butter for cooking fat. */
  selectedFatVariationId?: FatVariationId;
  /** Drink on this meal card. Default water. */
  beverageId?: BeverageId;
  /** Goal-based role multipliers for the user's own serving (vs. the recipe's base serving). */
  portion?: GoalPortion;
  /** User chose Keep on the "doesn't fit" notice for this meal. */
  kept?: boolean;
  /** F7: a snack made from the foods the user picked, and whose turn it was. It's sized from those foods (snackFoods.ts). */
  pickedSnack?: { turn: number };
  /** Actual cooked batch weight the user entered (g). Shared by every day of the same batch. */
  weighedBatchGrams?: number;
  /** Whole-food sides added to reach the meal target (user's serving only). */
  sides?: RecipeIngredient[];
  /** S9: what the user added to this meal ("Add to this meal"); always counted, re-sizes only past the free allowance. */
  additions?: RecipeIngredient[];
  /** Set by plan generation until goal portions (and any automatic side) are applied. */
  generated?: boolean;
  /** "Size today" for this day only (1/2 or 3/4 of its normal target). Omitted = normal. */
  daySize?: DaySize;
  /**
   * The meal the plan had, when something else was eaten in its place (Swap → Describe it). Only Day details
   * reads it: groceries, sizing and batches use the meal itself. Meals replaced before Jan 2, 2027 have none.
   */
  original?: PlannedMeal;
}

export type DaySize = 0.5 | 0.75;

export interface RoleMultipliers {
  protein: number;
  carb: number;
  fat: number;
  vegetable: number;
}

export interface GoalPortion {
  multipliers: RoleMultipliers;
  /** Meal targets this portion was sized for. */
  target: DailyTargets;
  /** Calories after rounding minus target (negative = under). */
  kcalGap: number;
  /** Within 10% of target calories with protein at target. */
  fits: boolean;
}

export interface DailyTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Daily fiber target (g). Optional in older saves. */
  fiber?: number;
}

export type MealTrackingStatus = "all" | "half" | "extra" | "skipped" | "custom";

/**
 * Stable food log. Another app can append entries in this shape.
 * The store groups them as mealTracking[date][slot]; date and slot are
 * also stored on the entry so a flat export stays readable.
 *
 * source: "recipe" (planned or chosen recipe), "manual" (typed kcal/protein),
 *         "scan" (logged from a photo, barcode or label scan; numbers still come from
 *         the recipe, USDA/Open Food Facts or the label, never from the AI).
 * recipeId + variationId: set when source is "recipe".
 * portionMultiplier: 0 skipped, 0.5 half, 1 eaten, 1.5 extra. Manual and scan use 1.
 * calories/protein/carbs/fat/fiber: logged amounts, already multiplied.
 */
/** "estimate": the quick estimate, in logs from before Item 82. */
export type FoodLogSource = "recipe" | "manual" | "scan" | "estimate";

/** One food in a log, at the amount eaten. A value its source doesn't report is absent. */
export interface LoggedFood {
  name: string;
  brand?: string;
  amount: number;
  /** "cup", "slice", "g", … */
  unit: string;
  grams?: number;
  /** "manual" is typed or scanned from a label; "recipe" is a recipe's own numbers. */
  source: "usda" | "off" | "manual" | "recipe";
  /** USDA number (two joined by "+" for a combo), barcode, or the label's or recipe's ID. */
  sourceId: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  micros?: Micros;
  microGaps?: MicroGaps;
}

/** Logs a meal, and the other foods described with it as lines of their own (B6). */
export type LogMeal = (entry: MealTrackingEntry, also?: MealTrackingEntry[]) => void;

export interface MealTrackingEntry {
  /** UI label. Prefer source + portionMultiplier for new readers. */
  status: MealTrackingStatus;
  /** D11: filled in by time of day, not by the user. Doesn't count as logged for follow-ups (T6, Q6). */
  assumed?: boolean;
  note?: string;
  loggedAt: string;
  date?: string;
  slot?: MealSlotId;
  source?: FoodLogSource;
  recipeId?: string;
  variationId?: string;
  portionMultiplier?: number;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  /**
   * N1: vitamins, minerals, sodium, saturated fat and added sugar in the logged amount, from the food's source.
   * A nutrient the source doesn't report is absent, never 0. Older logs have no micros.
   */
  micros?: Micros;
  /** With several foods: calories of the ones that don't report a nutrient the others do (or fiber). */
  microGaps?: MicroGaps;
  /** The separate foods, at the amounts eaten (loggedFoods.ts). Kept for 90 days (foodRetention.ts); logs from before Dec 27, 2026 have none. */
  foods?: LoggedFood[];
  /**
   * The user said Yes to re-balancing the day around this entry: a logged snack counts first and the
   * open meals get smaller (D7), or a skipped meal's calories move to the open meals (D10).
   */
  rebalance?: boolean;
}

/** G7: an amount of an ingredient at home. */
export type PantryAmount = { quantity: number; unit: string };

/** Per-day meal logs keyed by slot. */
export type DayMealTracking = Partial<Record<MealSlotId, MealTrackingEntry>>;

export interface GroceryItem {
  key: string;
  name: string;
  quantity: number;
  unit: string;
  category: IngredientCategory;
  /** G7: a dry grain: the keys of the cooked rows it stands for, which older saves may have marked. */
  from?: string[];
  /** G7: amount needed before the pantry amount was subtracted (set only when some is at home). */
  needed?: number;
  /** G7: the pantry amount, in this item's unit, that was subtracted. */
  have?: number;
  /** G7: what's at home as entered, for a dry grain: "100 g and 300 g cooked". */
  haveShown?: string;
  /** G7: a pantry amount is set but its unit can't be compared with this item's unit. */
  pantryUnitMismatch?: boolean;
  /** G7: with a unit mismatch, the pantry amount as entered (shown next to the full amount). */
  pantryHave?: { quantity: number; unit: string };
}
