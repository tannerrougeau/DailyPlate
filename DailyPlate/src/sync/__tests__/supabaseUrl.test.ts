import { describe, expect, it } from "vitest";
import { normalizeSupabaseUrl } from "../supabase";

const base = "https://abcd1234.supabase.co";

describe("normalizeSupabaseUrl", () => {
  it("leaves a plain project URL alone", () => {
    expect(normalizeSupabaseUrl(base)).toBe(base);
  });

  it.each([
    `${base}/`,
    `${base}//`,
    `${base}/rest/v1`,
    `${base}/rest/v1/`,
    `${base}/auth/v1`,
    `${base}/auth/v1/`,
    `  ${base}/rest/v1/  `,
  ])("strips the endpoint path and trailing slash from %s", (pasted) => {
    expect(normalizeSupabaseUrl(pasted)).toBe(base);
  });

  it("keeps a missing value missing, so accounts stay off", () => {
    expect(normalizeSupabaseUrl(undefined)).toBeUndefined();
    expect(normalizeSupabaseUrl("")).toBe("");
  });
});
