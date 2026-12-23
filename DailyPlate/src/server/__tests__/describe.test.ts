import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { createClaudeDescriber, DESCRIBE_SCHEMA, DESCRIBE_TOOL_NAME, validateFoods } from "@/server/describe/claude";
import { handleDescribeRequest, type DescribeDeps } from "@/server/describe/handler";
import { DESCRIBE_MAX_CHARS, DESCRIBE_MAX_FOODS } from "@/server/describe/types";
import { DEVICE_HEADER } from "@/server/scan/handler";
import { memoryCounter } from "@/server/scan/limits";

const eggs = { name: "scrambled eggs", brand: null, amount: 2, unit: null, confidence: 0.95 };
const TEXT = "2 scrambled eggs";

const toolReply = (foods: unknown): Partial<Anthropic.Message> => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "t", name: DESCRIBE_TOOL_NAME, input: { foods } } as Anthropic.ToolUseBlock],
});

function setup(replies: Partial<Anthropic.Message>[], over: Partial<DescribeDeps> = {}) {
  const create = vi.fn(async (..._args: unknown[]) => {
    const next = replies.shift();
    if (!next) throw new Error("no more replies");
    return { content: [], ...next } as Anthropic.Message;
  });
  const log = vi.fn();
  const client = { messages: { create } } as unknown as Pick<Anthropic, "messages">;
  const deps: DescribeDeps = {
    provider: createClaudeDescriber({ client }),
    counter: memoryCounter(),
    limits: { device: 30, total: 300 },
    log,
    ...over,
  };
  const post = async (body: unknown, device = "d1") => {
    const res = await handleDescribeRequest(
      new Request("https://x.test/api/food-describe", { method: "POST", headers: { [DEVICE_HEADER]: device }, body: JSON.stringify(body) }),
      deps,
    );
    return { status: res.status, body: await res.json() };
  };
  return { post, create, log };
}

describe("food-describe (mocked provider)", () => {
  it("returns foods and amounts, sending only the typed text", async () => {
    const { post, create } = setup([toolReply([eggs])]);
    expect(await post({ text: ` ${TEXT} ` })).toEqual({ status: 200, body: { foods: [eggs] } });
    expect((create.mock.calls[0]![0] as { messages: unknown }).messages).toEqual([{ role: "user", content: TEXT }]);
  });

  it("P1/L4: there is no field for calories or grams, and any that come back are dropped", () => {
    expect(Object.keys(DESCRIBE_SCHEMA.properties.foods.items.properties)).toEqual(["name", "brand", "amount", "unit", "confidence"]);
    expect(validateFoods({ foods: [{ ...eggs, calories: 180, grams: 122 }] })).toEqual([eggs]);
  });

  it("malformed foods fail; odd amounts are left empty; long lists are cut", () => {
    expect(validateFoods({})).toBeNull();
    expect(validateFoods({ foods: [{ ...eggs, name: " " }] })).toBeNull();
    expect(validateFoods({ foods: [{ ...eggs, confidence: 3 }] })).toBeNull();
    expect(validateFoods({ foods: [{ ...eggs, amount: -1 }] })![0]!.amount).toBeNull();
    expect(validateFoods({ foods: Array(40).fill(eggs) })).toHaveLength(DESCRIBE_MAX_FOODS);
  });

  it("bad input never reaches the provider or counts toward the cap", async () => {
    const counter = memoryCounter();
    const { post, create } = setup([], { counter });
    for (const body of [{}, { text: "" }, { text: 5 }, { text: "x".repeat(DESCRIBE_MAX_CHARS + 1) }]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(create).not.toHaveBeenCalled();
    expect(counter.counts.size).toBe(0);
  });

  it("stops at the device cap and at the total cap", async () => {
    const replies = () => Array.from({ length: 5 }, () => toolReply([eggs]));
    const a = setup(replies(), { limits: { device: 1, total: 300 } });
    expect((await a.post({ text: TEXT })).status).toBe(200);
    expect(await a.post({ text: TEXT })).toEqual({ status: 429, body: { error: "limit_reached" } });
    expect((await a.post({ text: TEXT }, "d2")).status).toBe(200);
    const b = setup(replies(), { limits: { device: 30, total: 1 } });
    await b.post({ text: TEXT });
    expect((await b.post({ text: TEXT }, "d2")).status).toBe(429);
  });

  it("retries once without a tool call; a refusal fails; the text is never logged", async () => {
    const retry = setup([{ stop_reason: "end_turn" }, toolReply([eggs])]);
    expect((await retry.post({ text: TEXT })).status).toBe(200);
    expect(retry.create).toHaveBeenCalledTimes(2);
    const refused = setup([{ stop_reason: "refusal" }]);
    expect(await refused.post({ text: TEXT })).toEqual({ status: 502, body: { error: "describe_failed", cause: "bad_reply" } });
    expect(refused.log).toHaveBeenCalled();
    expect(JSON.stringify(refused.log.mock.calls)).not.toContain(TEXT);
  });

  it("a failure says why (key, billing, model, rate limit), never the key or the text (Item 61)", async () => {
    const { default: AnthropicSdk } = await import("@anthropic-ai/sdk");
    const err = (status: number, message: string) => AnthropicSdk.APIError.generate(status, { error: { message } }, message, new Headers());
    const cases: [unknown, string][] = [
      [err(401, "invalid x-api-key"), "auth"],
      [err(400, "Your credit balance is too low to access the Anthropic API."), "billing"],
      [err(404, "model: claude-old"), "model_not_found"],
      [err(429, "rate limited"), "rate_limited"],
      [err(529, "Overloaded"), "overloaded"],
      [new Error("boom"), "other"],
    ];
    for (const [e, cause] of cases) {
      const provider = { name: "claude", model: "m", split: () => Promise.reject(e) };
      const { post } = setup([], { provider });
      expect(await post({ text: TEXT })).toEqual({ status: 502, body: { error: "describe_failed", cause } });
    }
    const none = setup([], { provider: null });
    expect(await none.post({ text: TEXT })).toEqual({ status: 502, body: { error: "describe_failed", cause: "no_provider" } });
  });

  it("gives up at the deadline", async () => {
    const provider = {
      name: "slow",
      model: "m",
      split: (_t: string, o?: { signal?: AbortSignal }) =>
        new Promise<never>((_, reject) => o!.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
    };
    const { post } = setup([], { provider, deadlineMs: 20 });
    expect((await post({ text: TEXT })).status).toBe(502);
  });
});
