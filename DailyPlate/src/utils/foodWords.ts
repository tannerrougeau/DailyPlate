/**
 * Word matching for food search (L3), shared by the server ranking and saved/recent food search.
 * Singular and plural count as the same word: "eggs" = "egg", "berries" = "berry".
 */

/** "eggs" → "egg", "berries" → "berry", "tomatoes" → "tomato"; "glass", "hummus", "swiss" stay. */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (/(ch|sh|x|z|ss|o)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Lower-case words of two or more letters, punctuation removed, each stemmed. */
export function foodWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .map(stem);
}

/** The query as one key ("Chicken Breasts" → "chicken breast"), used for the common forms table. */
export const queryKey = (query: string) => foodWords(query).join(" ");

/**
 * How closely a name matches the query, lower is closer: 0 the same name, 1 starts with the query
 * (at a word boundary, so "egg" doesn't start "eggplant"), 2 contains every query word, 3 no match.
 */
export function nameTier(queryWords: string[], nameWords: string[]): 0 | 1 | 2 | 3 {
  const qs = queryWords.join(" ");
  const ns = nameWords.join(" ");
  if (ns === qs) return 0;
  if (ns.startsWith(`${qs} `)) return 1;
  if (queryWords.every((w) => nameWords.includes(w))) return 2;
  return 3;
}
