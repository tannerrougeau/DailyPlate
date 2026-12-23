/** Sends a typed meal to food-describe: only the text, and the random device ID for the daily cap. */
import type { DescribedFood, DescribeResponse } from "@/server/describe/types";
import { DEVICE_HEADER, deviceId } from "@/utils/scan/scanClient";

export const FOOD_DESCRIBE_URL = "/api/food-describe";
export const DESCRIBE_MESSAGES = {
  offline: "Describing a meal needs a connection. You can still add your recent foods.",
  limit: "That's the limit for now. Search for the foods instead, or try again later.",
  failed: "That isn't working right now. Try again, or search for the foods instead.",
  empty: "No foods found in that. Try something like “2 eggs, 1 slice of toast”.",
};

export type DescribeOutcome =
  | { ok: true; foods: DescribedFood[] }
  | { ok: false; reason: keyof typeof DESCRIBE_MESSAGES };

export async function describeMeal(
  text: string,
  deps: { fetchImpl?: typeof fetch; online?: boolean; device?: string } = {},
): Promise<DescribeOutcome> {
  const online = () => deps.online ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  if (!online()) return { ok: false, reason: "offline" };
  try {
    const res = await (deps.fetchImpl ?? fetch)(FOOD_DESCRIBE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", [DEVICE_HEADER]: deps.device ?? deviceId() },
      body: JSON.stringify({ text: text.trim() }),
    });
    // 429 also comes from Netlify's per-minute burst rule (no JSON body): same message.
    if (res.status === 429) return { ok: false, reason: "limit" };
    const body = (await res.json().catch(() => null)) as DescribeResponse | null;
    if (!res.ok || !body || "error" in body || !Array.isArray(body.foods)) return { ok: false, reason: "failed" };
    return body.foods.length > 0 ? { ok: true, foods: body.foods } : { ok: false, reason: "empty" };
  } catch {
    return { ok: false, reason: online() ? "failed" : "offline" };
  }
}
