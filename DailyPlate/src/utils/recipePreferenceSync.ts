import type { Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import {
  matchingDislikeChips,
  matchingFavoriteChips,
} from "@/utils/chipMatching";
import { CUISINE_OPTIONS, type PersonalizationInsight } from "@/utils/personalizationEngine";

function customTokens(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

function appendCustomToken(existing: string | undefined, token: string): string {
  const norm = token.trim().toLowerCase();
  if (!norm) return existing?.trim() ?? "";
  const tokens = customTokens(existing ?? "");
  if (tokens.includes(norm)) return existing?.trim() ?? "";
  return [...tokens, norm].join(", ");
}

function removeCustomToken(existing: string | undefined, token: string): string {
  const norm = token.trim().toLowerCase();
  return customTokens(existing ?? "")
    .filter((t) => t !== norm)
    .join(", ");
}

function mergeChips(existing: string[], toAdd: string[]): string[] {
  if (toAdd.length === 0) return existing;
  const next = new Set(existing);
  for (const chip of toAdd) next.add(chip);
  next.delete("none");
  return [...next];
}

function normalizeCuisineId(recipe: Recipe): string | null {
  const cuisine = recipe.cuisine?.toLowerCase();
  if (!cuisine) return null;
  return CUISINE_OPTIONS.find((option) => option.id === cuisine)?.id ?? null;
}

export function profileUpdatesForFavorite(
  profile: UserProfile,
  recipe: Recipe,
  isAdding: boolean,
): Partial<UserProfile> {
  if (!isAdding) {
    return {
      favoriteFoodCustom: removeCustomToken(profile.favoriteFoodCustom, recipe.name),
    };
  }

  const favoriteChips = mergeChips(profile.favoriteFoodChips ?? [], matchingFavoriteChips(recipe));
  const cuisine = normalizeCuisineId(recipe);
  const preferredCuisines = profile.preferredCuisines ?? [];
  const updates: Partial<UserProfile> = {
    favoriteFoodChips: favoriteChips,
    favoriteFoodCustom: appendCustomToken(profile.favoriteFoodCustom, recipe.name),
    dislikedFoodCustom: removeCustomToken(profile.dislikedFoodCustom, recipe.name),
  };

  if (cuisine && !preferredCuisines.includes(cuisine)) {
    updates.preferredCuisines = [...preferredCuisines, cuisine];
  }

  return updates;
}

export function profileUpdatesForDislike(
  profile: UserProfile,
  recipe: Recipe,
  isAdding: boolean,
): Partial<UserProfile> {
  if (!isAdding) {
    return {
      dislikedFoodCustom: removeCustomToken(profile.dislikedFoodCustom, recipe.name),
    };
  }

  return {
    dislikedFoodChips: mergeChips(profile.dislikedFoodChips ?? [], matchingDislikeChips(recipe)),
    dislikedFoodCustom: appendCustomToken(profile.dislikedFoodCustom, recipe.name),
    favoriteFoodCustom: removeCustomToken(profile.favoriteFoodCustom, recipe.name),
  };
}

export function buildRecipePreferenceInsight(
  recipe: Recipe,
  action: "favorite" | "unfavorite" | "dislike" | "undislike",
): PersonalizationInsight {
  // Q3: a like or dislike acts on this recipe only.
  const message = {
    favorite: "We'll plan this recipe more often.",
    unfavorite: `${recipe.name} is off your favorites.`,
    dislike: `We won't plan ${recipe.name} again.`,
    undislike: `${recipe.name} can be planned again.`,
  }[action];
  return { id: `pref-${action}-${recipe.id}-${Date.now()}`, message, generatedAt: new Date().toISOString(), plain: true };
}
