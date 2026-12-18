import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authMessage, mapError } from "@/sync/account";

const apiError = (message: string, status: number, code?: string) => new AuthApiError(message, status, code);

afterEach(() => vi.restoreAllMocks());

describe("sign-in and sign-up errors in plain words", () => {
  it("wrong email or password, with a hint to sign up", () => {
    const r = mapError(apiError("Invalid login credentials", 400, "invalid_credentials"));
    expect(r).toBe("wrong-password");
    expect(authMessage(r)).toBe("Email or password is incorrect. If you haven't created an account yet, sign up first.");
    expect(mapError(apiError("Invalid login credentials", 400))).toBe("wrong-password");
  });

  it("email not confirmed yet (the form then offers Resend confirmation email)", () => {
    expect(mapError(apiError("Email not confirmed", 400, "email_not_confirmed"))).toBe("unconfirmed");
    expect(mapError(apiError("Email not confirmed", 400))).toBe("unconfirmed");
    expect(authMessage("unconfirmed")).toMatch(/isn't confirmed yet/);
  });

  it("email address not authorized by Supabase's built-in sender", () => {
    const r = mapError(apiError('Email address "x@gmail.com" cannot be used as it is not authorized', 400, "email_address_not_authorized"));
    expect(r).toBe("not-authorized");
    expect(authMessage(r)).toBe("This email can't receive sign-up emails yet.");
    expect(mapError(apiError("Email address not authorized", 400))).toBe("not-authorized");
  });

  it("too many attempts", () => {
    expect(mapError(apiError("Request rate limit reached", 429, "over_request_rate_limit"))).toBe("rate-limited");
    expect(mapError(apiError("Email rate limit exceeded", 429, "over_email_send_rate_limit"))).toBe("rate-limited");
    expect(authMessage("rate-limited")).toBe("Too many tries. Please wait a bit and try again.");
  });

  it("can't reach the server", () => {
    expect(mapError(new AuthRetryableFetchError("Failed to fetch", 0))).toBe("offline");
    expect(authMessage("offline")).toMatch(/Can't reach the server/);
  });

  it("anything else: the generic message, with the raw code (and nothing else) in the console", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = mapError(apiError("Error sending confirmation email for a@b.c", 500, "unexpected_failure"));
    expect(r).toBe("error");
    expect(authMessage(r)).toBe("Something went wrong. Try again.");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("code=unexpected_failure");
    expect(String(warn.mock.calls[0][0])).not.toContain("a@b.c");
  });
});
