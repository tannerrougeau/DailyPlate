/**
 * POST /api/food-describe   { text }   ("2 scrambled eggs, 4 oz salmon")
 * Splits a typed meal into foods and amounts; never calories. Same provider, model and key as
 * food-scan (SCAN_PROVIDER, SCAN_MODEL, ANTHROPIC_API_KEY), with its own daily caps in Netlify
 * Blobs. The text is not stored or logged. Errors: Netlify → Logs → Functions → food-describe.
 */
import { getStore } from "@netlify/blobs";
import { createClaudeDescriber } from "../../src/server/describe/claude.ts";
import { handleDescribeRequest } from "../../src/server/describe/handler.ts";
import {
  blobCounter,
  DEFAULT_DAILY_LIMIT,
  DEFAULT_DEVICE_DAILY_LIMIT,
  type BlobStoreLike,
} from "../../src/server/scan/limits.ts";

export default async (req: Request, context: { ip?: string }): Promise<Response> => {
  const name = (process.env.SCAN_PROVIDER?.trim() || "claude").toLowerCase();
  return handleDescribeRequest(req, {
    provider: name === "claude" ? createClaudeDescriber({ model: process.env.SCAN_MODEL }) : null,
    counter: blobCounter(getStore({ name: "describe-limits", consistency: "strong" }) as unknown as BlobStoreLike),
    limits: { device: DEFAULT_DEVICE_DAILY_LIMIT, total: DEFAULT_DAILY_LIMIT },
    clientIp: context?.ip,
  });
};

// A rate-limit rule needs a custom path, so this function is served at /api/food-describe.
export const config = {
  path: "/api/food-describe",
  rateLimit: {
    windowLimit: 10,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};
