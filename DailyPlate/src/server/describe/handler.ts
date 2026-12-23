/**
 * food-describe request handling. POST { text } → { foods } or { error }. Daily caps are counted
 * separately from scans. The text is never stored or logged.
 */
import { DEVICE_HEADER } from "../scan/handler";
import { checkAndCount, sha256Hex, type LimitCheck, type ScanCounter } from "../scan/limits";
import { describeProviderError, providerFailure, type ProviderFailure } from "../scan/providers/claude";
import { DESCRIBE_MAX_CHARS, type DescribeErrorCode, type DescribeProvider, type DescribeResponse } from "./types";

export const DESCRIBE_DEADLINE_MS = 20_000;

export type DescribeDeps = {
  provider: DescribeProvider | null;
  counter: ScanCounter;
  limits: { device: number; total: number };
  /** Caller's IP, used when the app sends no device ID. */
  clientIp?: string;
  log?: (msg: string) => void;
  now?: () => Date;
  deadlineMs?: number;
};

const STATUS: Record<DescribeErrorCode, number> = { bad_request: 400, limit_reached: 429, describe_failed: 502 };
const reply = (body: DescribeResponse, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: DescribeErrorCode, cause?: ProviderFailure) =>
  reply(cause ? { error, cause } : { error }, STATUS[error]);

export async function handleDescribeRequest(req: Request, deps: DescribeDeps): Promise<Response> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (req.method !== "POST" || Number(req.headers.get("content-length") ?? "0") > 4096) return fail("bad_request");
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text.length < 2 || text.length > DESCRIBE_MAX_CHARS) return fail("bad_request");
  const provider = deps.provider;
  if (!provider) {
    log("food-describe: unknown SCAN_PROVIDER; no provider configured");
    return fail("describe_failed", "no_provider");
  }

  const device = (req.headers.get(DEVICE_HEADER) ?? "").trim().slice(0, 100);
  const who = device ? `device:${device}` : `ip:${deps.clientIp ?? "unknown"}`;
  const now = deps.now ?? (() => new Date());
  let limit: LimitCheck = "ok";
  try {
    limit = await checkAndCount(deps.counter, await sha256Hex(who), deps.limits, now());
  } catch (e) {
    // As in food-scan: a broken counter store shouldn't make this unusable.
    log(`food-describe: limit store failed (${e instanceof Error ? e.message : String(e)}); continuing`);
  }
  if (limit !== "ok") {
    log(`food-describe: ${limit} reached`);
    return fail("limit_reached");
  }

  const started = Date.now();
  const deadline = started + (deps.deadlineMs ?? DESCRIBE_DEADLINE_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadline - started);
  try {
    const foods = await provider.split(text, { signal: controller.signal, timeLeftMs: () => deadline - Date.now() });
    return reply({ foods });
  } catch (e) {
    log(`food-describe: ${provider.name}/${provider.model} failed after ${Date.now() - started} ms: ${describeProviderError(e)}`);
    return fail("describe_failed", providerFailure(e));
  } finally {
    clearTimeout(timer);
  }
}
