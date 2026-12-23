import type { UserProfile } from "@/types/profile";
import {
  ACTIVITY_OPTIONS,
  GOAL_OPTIONS,
  SEX_OPTIONS,
  skippedByBranching,
  stepConfig,
  topicConfig,
  PERSONALIZED_TOPICS,
  type PersonalizeTopic,
  type StepId,
} from "@/onboarding/onboardingConfig";
import {
  defaultOnboardingAnswers,
  notReached,
  queuedTopics,
  startingDisplayFor,
  type OnboardingAnswers,
  type OnboardingResult,
  type OnboardingStart,
} from "@/onboarding/onboardingResult";
import { applyTopic, type PersonalizeDraft, type TopicId } from "@/utils/personalizeTopics";
import { heightCmFromFeetInches, weightKgFromInput } from "@/utils/bodyMeasurements";
import { computeDailyTargets } from "@/utils/tdee";

/** A summary line; `change` is where "Change an answer" jumps to (none for rows it can't change). */
export type LabLine = { label: string; text: string; change?: OnboardingStart };
export type LabSection = { title: string; lines: LabLine[] };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const labelOf = <T extends string>(list: { id: T; label: string }[], id: T | null | undefined) =>
  list.find((o) => o.id === id)?.label ?? "Not answered";

function draftOf(a: OnboardingAnswers): PersonalizeDraft {
  return {
    refine: a.refine,
    fit: a.fitAnswers,
    mealSizes: a.mealSizes,
    household: {
      adults: a.householdAdults,
      children: a.householdChildren,
      members: a.householdMembers,
      avoidChips: a.householdAvoidChips,
      avoidCustom: a.householdAvoidCustom,
    },
  };
}

function valueText(v: unknown): string {
  if (v == null || v === "") return "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length === 0 ? "none" : v.map(valueText).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** What one question's answer sets: the profile fields it changes from the untouched defaults. */
export function topicChanges(profile: UserProfile, topic: TopicId, answers: OnboardingAnswers): string {
  const before = applyTopic(profile, topic, draftOf(defaultOnboardingAnswers())) as unknown as Record<string, unknown>;
  const after = applyTopic(profile, topic, draftOf(answers)) as unknown as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null),
  );
  if (keys.length === 0) return "left as is";
  return keys.map((k) => `${k}: ${valueText(after[k])}`).join("; ");
}

function stepStart(r: OnboardingResult, step: StepId): OnboardingStart {
  return { answers: r.answers, step, choice: r.choice, answered: r.answered, skipped: r.skipped };
}

/** Onboarding lab summary: each answer, what branching skipped, the level and the targets. */
export function labSummary(r: OnboardingResult): LabSection[] {
  const a = r.answers;
  const cm = heightCmFromFeetInches(a.heightFeet, a.heightInches);
  const kg = weightKgFromInput(a.weightValue, a.weightUnit);
  const height = cm != null ? `${a.heightFeet} ft ${a.heightInches || 0} in (${Math.round(cm)} cm)` : "Not answered";
  const weight = kg != null ? `${a.weightValue} ${a.weightUnit === "lbs" ? "lb" : "kg"} (${kg} kg)` : "Not answered";
  const avoid = r.profile ? topicChanges(r.profile, "avoid", a) : "—";

  const answers: LabSection = {
    title: "Answers",
    lines: [
      {
        label: stepConfig("household").label,
        text: `${plural(a.householdAdults, "adult", "adults")}, ${plural(a.householdChildren, "child", "children")}`,
        change: stepStart(r, "household"),
      },
      {
        label: stepConfig("stats").label,
        text: [a.age || "Age not answered", labelOf(SEX_OPTIONS, a.sex), height, weight, labelOf(ACTIVITY_OPTIONS, a.activity)].join(" · "),
        change: stepStart(r, "stats"),
      },
      { label: stepConfig("goal").label, text: labelOf(GOAL_OPTIONS, a.goal), change: stepStart(r, "goal") },
      {
        label: stepConfig("meals").label,
        text: `${a.eatenMeals.map(cap).join(", ") || "No meals"} · ${plural(a.snacksPerDay, "snack", "snacks")} · protein ${cap(a.proteinPreference)}`,
        change: stepStart(r, "meals"),
      },
      { label: stepConfig("avoid").label, text: avoid, change: stepStart(r, "avoid") },
      {
        label: stepConfig("choice").label,
        text: r.choice === "basic" ? "Basic" : r.choice === "personalized" ? "Personalized" : "Not chosen yet",
        change: stepStart(r, "choice"),
      },
      { label: '"Save your account" tapped', text: r.openSettingsAfter ? "yes" : "no" },
    ],
  };

  const people = a.householdAdults + a.householdChildren;
  const branched = new Map(skippedByBranching({ householdPeople: people }).map((b) => [b.id, b.rule]));
  const later = new Set(notReached(r));
  const topics: LabSection = {
    title: "Personalized questions",
    lines: PERSONALIZED_TOPICS.map((t): LabLine => {
      const label = t.title;
      const rule = branched.get(t.id);
      if (rule) return { label, text: `Skipped by branching (${rule}; ${plural(people, "person", "people")} here)` };
      if (r.choice !== "personalized") return { label, text: "Not asked (Basic)" };
      const index = r.topics.indexOf(t.id);
      const change: OnboardingStart = {
        answers: a,
        step: "personalize",
        topicIndex: index,
        answered: r.answered,
        skipped: r.skipped,
        choice: "personalized",
      };
      if (r.answered.includes(t.id)) {
        return { label, text: `Answered: ${r.profile ? topicChanges(r.profile, t.id, a) : "—"}`, change };
      }
      if (r.skipped.includes(t.id)) return { label, text: "Skipped by you", change };
      if (later.has(t.id)) return { label, text: `Not reached ("I'm done for now")`, change };
      return { label, text: "Not asked", change };
    }),
  };

  const queued = queuedTopics(r).map((id: PersonalizeTopic) => topicConfig(id).title);
  const level: LabSection = {
    title: "Resulting level",
    lines: [
      { label: "Level", text: r.choice === "basic" ? "Basic" : r.choice === "personalized" ? "Personalized" : "Not chosen yet" },
      { label: "Starting display", text: r.choice ? cap(startingDisplayFor(r)) : "—" },
      { label: "Questions saved for later", text: queued.length > 0 ? queued.join("; ") : "none" },
    ],
  };

  const t = r.profile ? computeDailyTargets(r.profile) : null;
  const targets: LabSection = {
    title: "Targets it would set",
    lines: t
      ? [
          { label: "Calories", text: `${t.calories.toLocaleString()} kcal` },
          { label: "Protein", text: `${t.protein} g` },
          { label: "Carbs", text: `${t.carbs} g` },
          { label: "Fat", text: `${t.fat} g` },
          { label: "Fiber", text: `${t.fiber} g` },
        ]
      : [{ label: "Targets", text: "Not yet: stats and a goal are needed" }],
  };

  return [answers, topics, level, targets];
}

/** Plain text for "Copy summary", ready to paste to Claude. */
export function labSummaryText(r: OnboardingResult): string {
  const out = ["Onboarding lab run (throwaway profile)", ""];
  for (const section of labSummary(r)) {
    out.push(`## ${section.title}`);
    for (const line of section.lines) out.push(`- ${line.label}: ${line.text}`);
    out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
