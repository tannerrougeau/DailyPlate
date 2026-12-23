import type { MainGoal } from "@/types/profile";

/** The goal choices, the same in onboarding and Settings. */
export const GOAL_OPTIONS: { id: MainGoal; label: string }[] = [
  { id: "lose", label: "Lose weight" },
  { id: "maintain", label: "Maintain weight" },
  { id: "gain", label: "Gain muscle" },
  { id: "health", label: "Improve energy & health" },
];

export function goalLabel(goal: string | null | undefined): string {
  return GOAL_OPTIONS.find((g) => g.id === goal)?.label ?? (goal ? String(goal) : "Not set");
}
