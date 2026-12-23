/**
 * P8: plain confirmations. Each confirm says what will change in one short line of everyday
 * words, and its buttons name the action. Kept here so the wording is easy to review and test.
 */
import type { ConfirmRequest, NoticeRequest } from "@/components/ConfirmHost";
import type { Question } from "@/utils/questionQueue";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Plan → Select days → Plan these days, when some already have meals or are locked. */
export function planDaysConfirm(withMeals: number, locked: number): ConfirmRequest | null {
  if (withMeals === 0 && locked === 0) return null;
  const parts: string[] = [];
  if (withMeals > 0) parts.push(`New meals replace the ones on ${days(withMeals)}.`);
  if (locked > 0) parts.push(`${locked === 1 ? "1 locked day stays" : `${locked} locked days stay`} as ${locked === 1 ? "it is" : "they are"}.`);
  return withMeals > 0
    ? { line: parts.join(" "), confirm: "Replace", cancel: "Keep" }
    : { line: parts.join(" "), confirm: "Plan the rest", cancel: "Cancel" };
}

/** Plan → Select days with nothing that can be planned. */
export function planDaysNotice(locked: number): NoticeRequest {
  return locked > 0
    ? { line: `${locked === 1 ? "That day is" : "Those days are"} locked, so nothing changes.`, ok: "OK" }
    : { line: "Pick the days to plan first.", ok: "OK" };
}

/** Day details → Generate, on a day that already has meals. */
export function replaceDayConfirm(dayHeading: string): ConfirmRequest {
  return { line: `New meals replace the ones on ${dayHeading}.`, confirm: "Replace", cancel: "Keep" };
}

/** Day details → Clear day. */
export function clearDayConfirm(dayHeading: string): ConfirmRequest {
  return { line: `All meals come off ${dayHeading}.`, confirm: "Remove", cancel: "Keep", destructive: true };
}

/** Today → Regenerate today. */
export const REGENERATE_TODAY = {
  line: "New meals replace today's plan and grocery list. Meals you kept or ate stay.",
  confirm: "Replace",
  cancel: "Keep",
} as const;

/** Settings → Sign out, when some changes hadn't reached the account yet. */
export const SIGN_OUT_UNSYNCED: NoticeRequest = {
  line: "Changes that haven't synced stay on this device and sync when you sign in again.",
  ok: "OK",
};

/** Settings → Delete account. */
export const DELETE_ACCOUNT: ConfirmRequest = {
  line: "Your account and everything saved in it are deleted for good.",
  confirm: "Delete",
  cancel: "Keep",
  destructive: true,
};

/** Signing in when this device and the account both have data. */
export const KEEP_WHICH_DATA_LINE = "This device and your account have different plans. Pick one to keep.";

/** Scan, first time: the privacy note, then the button that opens the camera or the photo picker. */
export function scanNoticeButton(kind: "camera" | "upload"): string {
  return kind === "camera" ? "Open camera" : "Choose a photo";
}

/**
 * P8: what the first button on a question says, named after the action. Worked out from the
 * question when it's shown (not saved with it), so older queued questions get it too.
 */
export function questionAction(q: Question): string {
  const c = q.change;
  switch (c.kind) {
    case "openCheckIn":
      return "Open a check-in";
    case "avoid":
      return "Leave them out";
    case "unavoid":
      return `Take ${c.label} off`;
    case "preferCuisine":
    case "favoriteFood":
      return "Show more like these";
    case "variety":
      return "Add variety";
    case "shorterBatches":
      return "Use shorter batches";
    case "display":
      return Object.values(c.set).some(Boolean) ? "Show them" : "Simplify cards";
    case "askTopic":
      return "Answer";
    case "planSettings":
      if (c.set.prioritizeMinProtein) return "Put protein first";
      if (c.set.weeklyMealPrepEnabled) return "Batch-cook a meal";
      if (c.set.prioritizeMinimalPrep) return "Use quicker meals";
      return "Use this";
    case "profile": {
      const s = c.set;
      if (q.id.startsWith("next:protein:")) return c.what.replace(/^Added (.+?) to .*$/, "Add $1");
      if (s.easyMeals) return "Make them quicker";
      if (q.id.startsWith("next:skip:")) return `Plan without ${q.id.slice("next:skip:".length)}`;
      if (s.customShares) return "Use this split";
      if (s.minimumProteinGrams != null) return `Use ${s.minimumProteinGrams} g`;
      return "Use this";
    }
  }
}
