import type { MealSlotId, Recipe } from "@/types";
import { recipeLibrary } from "@/recipes/recipeLibrary";
import { foodWords } from "@/utils/foodWords";
import { splitPlace } from "@/utils/mealPlace";
import { isEatenInstead } from "@/utils/mealActions";
import { RECIPE_MIGRATIONS } from "@/utils/recipeMigration";

/** Use the current library recipe so persisted meal snapshots get up-to-date photos. */
export function resolveRecipeForDisplay(recipe: Recipe): Recipe {
  const targetId = RECIPE_MIGRATIONS[recipe.id]?.recipeId ?? recipe.id;
  return recipeLibrary.find((r) => r.id === targetId) ?? recipe;
}

/** The app's own photos a made meal may show: the kind of dish in the name, and the main parts seen in the photo. */
const DISH_PHOTOS: { kind: RegExp; parts: string[]; image: string }[] = [
  { kind: /\bwraps?$/i, parts: ["turkey"], image: "/recipes/turkey-veggie-hummus-wrap.png" },
  { kind: /\bburrito bowl$/i, parts: ["chicken"], image: "/recipes/chicken-burrito-bowl.png" },
  { kind: /\bcaesar salad$/i, parts: ["chicken"], image: "/recipes/chicken-caesar-salad.png" },
  { kind: /\bgreek\b.*\bbowl$/i, parts: ["chicken"], image: "/recipes/greek-chicken-bowl.png" },
  { kind: /\borange chicken\b.*\bbowl$/i, parts: ["chicken"], image: "/recipes/orange-chicken-rice-bowl.png" },
  { kind: /\bteriyaki\b.*\bbowl$/i, parts: ["turkey"], image: "/recipes/teriyaki-turkey-rice-bowls.png" },
  { kind: /\bburger bowl$/i, parts: ["turkey"], image: "/recipes/turkey-burger-bowl.png" },
  { kind: /\b(poke|sushi) bowl$/i, parts: ["salmon", "tuna"], image: "/recipes/high-protein-sushi-bowl.png" },
  { kind: /\bsandwich$/i, parts: ["egg"], image: "/recipes/breakfast-sandwich.png" },
  { kind: /\btacos?$/i, parts: ["egg"], image: "/recipes/breakfast-taco.png" },
  { kind: /\bomelet(te)?$/i, parts: ["ham"], image: "/recipes/omelette.png" },
];
const PARTS = new Set(
  foodWords(
    "chicken turkey beef steak pork ham bacon sausage salami pastrami bologna prosciutto pepperoni brisket lamb veal duck bison meatball salmon tuna lox shrimp fish cod tilapia trout crab lobster egg tofu tempeh falafel hummus cheese bean",
  ),
);

/**
 * B7: the photo for a made meal, from its name: one of a dish with the same name, or the same kind of dish with the same
 * main parts. Null when nothing clearly matches, and no photo is shown then.
 */
export function madeMealPhoto(said: string): string | null {
  const name = splitPlace(said).base;
  const key = [...new Set(foodWords(name))].sort().join(" ");
  const same = recipeLibrary.find((r) => r.imageUrl && [...new Set(foodWords(r.name))].sort().join(" ") === key);
  if (same) return same.imageUrl!;
  const has = [...new Set(foodWords(name))].filter((w) => PARTS.has(w));
  // Hummus and cheese go along with a meat; alone they're the main part.
  const meats = has.filter((w) => !/^(hummus|cheese|bean)$/.test(w));
  const main = (meats.length > 0 ? meats : has).sort().join(" ");
  return DISH_PHOTOS.find((p) => p.kind.test(name.trim()) && p.parts.join(" ") === main)?.image ?? null;
}

/** Made by the user, or logged from what they described. */
const isMade = (recipe: Recipe): boolean => Boolean(recipe.isUserRecipe) || isEatenInstead(recipe);

function primarySlot(recipe: Recipe): MealSlotId {
  return recipe.mealSlots[0] ?? "lunch";
}

/** A library recipe's own photo; a made meal's only when it clearly matches (B7), whatever was saved with it. */
export function recipeImageUrl(recipe: Recipe): string | null {
  const resolved = resolveRecipeForDisplay(recipe);
  return isMade(resolved) ? madeMealPhoto(resolved.name) : (resolved.imageUrl ?? null);
}

export function recipeImageGradient(recipe: Recipe): string {
  const slot = primarySlot(recipe);
  const gradients: Record<MealSlotId, string> = {
    breakfast: "from-amber-100 via-orange-50 to-rose-100",
    lunch: "from-emerald-100 via-teal-50 to-cyan-100",
    dinner: "from-indigo-100 via-violet-50 to-purple-100",
    snack: "from-rose-100 via-pink-50 to-fuchsia-100",
    snack_2: "from-rose-100 via-pink-50 to-fuchsia-100",
    snack_3: "from-rose-100 via-pink-50 to-fuchsia-100",
  };
  return gradients[slot];
}
