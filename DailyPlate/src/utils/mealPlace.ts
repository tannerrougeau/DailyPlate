/** B6: where a restaurant meal is from, kept in its name: "Deli Turkey + Bacon + Avocado Sandwich (The Worx)". */
import type { SavedSnack } from "@/utils/snackItems";

const PLACE = /^(.*\S)\s*\(([^()]+)\)\s*$/;
/** Brackets that describe the food, not where it's from: "Coleslaw (restaurant)", "Fries (large)". */
const NOT_A_PLACE = /\b(restaurant|fast food|small|medium|large|regular|homemade|leftovers?)$|\d/i;

export function splitPlace(name: string): { base: string; place: string } {
  const m = PLACE.exec(name.trim());
  return m && !NOT_A_PLACE.test(m[2]!.trim()) ? { base: m[1]!, place: m[2]!.trim() } : { base: name.trim(), place: "" };
}

/** The name with the place in brackets, in place of another one. Without a place it stays as it is. */
export function withPlace(name: string, place: string): string {
  const from = place.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  return from ? `${splitPlace(name).base} (${from})` : name;
}

/** The name for what's in the restaurant name box; emptied, the name has no place. */
export const namedFrom = (name: string, place: string): string => (place.replace(/[()\s]/g, "") ? withPlace(name, place) : splitPlace(name).base);

/** The places of the meals saved as Restaurant, the last one first. */
export function recentPlaces(saved: SavedSnack[], most = 3): string[] {
  const names = [...saved].filter((s) => s.meal).sort((a, b) => b.meal!.savedAt.localeCompare(a.meal!.savedAt)).map((s) => splitPlace(s.name).place);
  return names.filter((p, i) => p && names.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i).slice(0, most);
}
