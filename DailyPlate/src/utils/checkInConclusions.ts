/**
 * Q3: conclusions about tastes applied from a pattern and a Yes (avoid a food, prefer a cuisine,
 * a favorite food, take something off the avoid list) are listed at the next check-in with Undo and Adjust.
 */
import type { Checkpoint } from "@/utils/displayPrefs";
import type { TopicId } from "@/utils/personalizeTopics";

/** Conclusions applied after the previous check-in (all of them when there wasn't one), newest first. */
export function conclusionsSince(checkpoints: Checkpoint[], sinceIso: string | null | undefined): Checkpoint[] {
  const since = sinceIso ? new Date(sinceIso).getTime() : -Infinity;
  const restored = new Set(
    checkpoints.filter((c) => c.what.startsWith("Restored: ")).map((c) => c.what.slice("Restored: ".length)),
  );
  return checkpoints
    .filter((c) => c.conclusion && new Date(c.at).getTime() > since && !restored.has(c.what))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** Which Personalize question Adjust opens for a conclusion. */
export function adjustTopicFor(cp: Checkpoint): TopicId {
  if (cp.after.preferredCuisines) return "cuisines";
  if (cp.after.favoriteFoodCustom != null) return "love";
  return "avoid";
}
