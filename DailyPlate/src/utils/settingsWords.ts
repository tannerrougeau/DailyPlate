/** Plain words for Settings confirm screens (calories, goal, weight). */

type Target = { calories: number; protein: number };

const kcal = (n: number) => `${Math.round(n).toLocaleString("en-US")} kcal`;
const grams = (n: number) => `${Math.round(n)} g`;

/**
 * "New daily target: 2,400 kcal, 160 g protein (was 2,100 kcal, 150 g)", or when nothing moves,
 * "Your daily target stays 2,100 kcal, 150 g protein."
 */
export function targetChangeLine(current: Target, next: Target): string {
  const same = Math.round(current.calories) === Math.round(next.calories) && Math.round(current.protein) === Math.round(next.protein);
  if (same) return `Your daily target stays ${kcal(current.calories)}, ${grams(current.protein)} protein.`;
  return `New daily target: ${kcal(next.calories)}, ${grams(next.protein)} protein (was ${kcal(current.calories)}, ${grams(current.protein)})`;
}

/** Under the line: what a Save changes and what it leaves alone. */
export const SAVE_SCOPE_NOTE = "Today and later days change to fit. Past days stay as they are.";
