import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/sync/supabase", () => ({ accountsAvailable: () => true, getSupabase: () => null }));

const { AccountSignupSection } = await import("@/components/AccountSignupSection");
const { ResetPasswordSheet } = await import("@/components/AccountSheets");
const { PasswordField, passwordPairMessage, passwordPairProblem } = await import("@/components/PasswordField");

const inputs = (html: string) => [...html.matchAll(/<input[^>]*>/g)].map((m) => m[0]);
const passwordInputs = (html: string) => inputs(html).filter((i) => /type="password"/.test(i));
/** Whether the form's submit button carries the disabled attribute (not just a disabled: style). */
const submitDisabled = (html: string) => /\sdisabled=""/.test(html.match(/<button type="submit"[^>]*>/)![0]);


describe("password fields", () => {
  it("hidden by default, with a show button labeled for screen readers; shown when asked", () => {
    const hidden = renderToStaticMarkup(
      createElement(PasswordField, { label: "Password", value: "x", onChange: () => {}, autoComplete: "current-password" }),
    );
    expect(hidden).toContain('type="password"');
    expect(hidden).toContain('aria-label="Show password"');
    const shown = renderToStaticMarkup(
      createElement(PasswordField, {
        label: "Password",
        value: "x",
        onChange: () => {},
        autoComplete: "current-password",
        initiallyShown: true,
      }),
    );
    expect(shown).toContain('type="text"');
    expect(shown).toContain('aria-label="Hide password"');
  });

  it("sign-up: Password and Confirm password, both new-password, each with show/hide; Create account disabled", () => {
    const html = renderToStaticMarkup(createElement(AccountSignupSection, { initialMode: "signup" }));
    const fields = passwordInputs(html);
    expect(fields).toHaveLength(2);
    expect(fields[0]).toContain('aria-label="Password"');
    expect(fields[1]).toContain('aria-label="Confirm password"');
    for (const f of fields) expect(f).toContain('autoComplete="new-password"');
    expect(html.match(/aria-label="Show password"/g)).toHaveLength(2);
    expect(submitDisabled(html)).toBe(true);
  });

  it("sign-in: one password field, current-password, with show/hide", () => {
    const html = renderToStaticMarkup(createElement(AccountSignupSection, { initialMode: "signin" }));
    const fields = passwordInputs(html);
    expect(fields).toHaveLength(1);
    expect(fields[0]).toContain('autoComplete="current-password"');
    expect(html).toContain('aria-label="Show password"');
    expect(submitDisabled(html)).toBe(false);
  });

  it("set a new password (reset link): new + confirm, both new-password, Save disabled until they match", () => {
    const html = renderToStaticMarkup(createElement(ResetPasswordSheet));
    const fields = passwordInputs(html);
    expect(fields).toHaveLength(2);
    expect(fields[0]).toContain('aria-label="New password"');
    expect(fields[1]).toContain('aria-label="Confirm password"');
    for (const f of fields) expect(f).toContain('autoComplete="new-password"');
    expect(submitDisabled(html)).toBe(true);
  });

  it("the pair is usable only when both match and have at least 8 characters", () => {
    expect(passwordPairProblem("", "")).toBe("short");
    expect(passwordPairProblem("short", "short")).toBe("short");
    expect(passwordPairProblem("longenough", "longenougH")).toBe("mismatch");
    expect(passwordPairProblem("longenough", "")).toBe("mismatch");
    expect(passwordPairProblem("longenough", "longenough")).toBeNull();
    expect(passwordPairMessage("short")).toBe("At least 8 characters");
    expect(passwordPairMessage("mismatch")).toBe("Passwords don't match");
    expect(passwordPairMessage(null)).toBeNull();
  });
});
