/**
 * Account actions for the UI: sign up, sign in, password reset, sign out, delete, export.
 * Everything returns a plain result; nothing here throws into the UI.
 */
import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";
import { useAppStore } from "@/store/useAppStore";
import { buildExport, downloadJson, exportFileName } from "./exportData";
import { stripLegacyPasswords, takeLegacyState } from "./legacyAccounts";
import { getSupabase, supabaseRemote } from "./supabase";
import { createSyncEngine, useSyncUi, type SyncEngine } from "./syncEngine";

export const MIN_PASSWORD_LENGTH = 8;
/** How often an open, visible tab checks the account for changes from other devices. */
const CATCH_UP_INTERVAL_MS = 2 * 60_000;

export type AuthResult =
  | "ok"
  | "check-email"
  | "exists"
  | "wrong-password"
  | "not-authorized"
  | "unconfirmed"
  | "weak-password"
  | "invalid"
  | "rate-limited"
  | "offline"
  | "unavailable"
  | "error";

let engine: SyncEngine | null = null;
let started = false;

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function redirectTo(): string | undefined {
  return typeof window !== "undefined" ? window.location.origin : undefined;
}

/** Supabase's error (code, status, message) → a result we can explain in plain words. */
export function mapError(error: AuthError | Error | null | undefined): AuthResult {
  if (!error) return "ok";
  if (isAuthRetryableFetchError(error) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return "offline";
  }
  const code = (error as AuthError).code ?? "";
  const status = (error as AuthError).status ?? 0;
  const text = error.message ?? "";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(text)) return "wrong-password";
  if (code === "email_not_confirmed" || /email not confirmed/i.test(text)) return "unconfirmed";
  // Supabase's built-in email sender only reaches the project's team members.
  if (code === "email_address_not_authorized" || /email.*not authorized/i.test(text)) return "not-authorized";
  if (code === "weak_password") return "weak-password";
  if (code === "user_already_exists" || code === "email_exists") return "exists";
  if (code.startsWith("over_") || status === 429) return "rate-limited";
  if (code === "validation_failed" || code === "email_address_invalid") return "invalid";
  if (status === 0 && !code) return "offline";
  // Anything else: say so plainly, and leave the raw code for debugging (never the email or password).
  console.warn(`DailyPlate account error: code=${code || "(none)"} status=${status || "(none)"}`);
  return "error";
}

/** Start accounts once at app start: restore the saved session and keep sync running. */
export function initAccounts(): void {
  if (started) return;
  started = true;
  if (typeof localStorage !== "undefined") stripLegacyPasswords(localStorage);
  const sb = getSupabase();
  if (!sb) return;

  engine = createSyncEngine({
    store: useAppStore,
    remote: supabaseRemote(sb),
    storage: localStorage,
    download: downloadJson,
    legacyStateFor: (email) => takeLegacyState(email, localStorage),
  });

  const onSession = (userId: string | null, email: string | null) => {
    const current = useAppStore.getState().authSession;
    if (!userId) {
      if (current) useAppStore.getState().setAuthSession(null);
      engine?.stop();
      return;
    }
    if (current?.userId !== userId || current.email !== email) {
      useAppStore.getState().setAuthSession({ userId, email: email ?? "" });
    }
    void engine?.start(userId, email ?? "");
  };

  let lastUserId: string | null | undefined;
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") useSyncUi.setState({ recovering: true });
    const userId = session?.user.id ?? null;
    // Token refreshes repeat the same user; start sync only when the user changes.
    if (userId === lastUserId && event !== "SIGNED_IN") return;
    lastUserId = userId;
    // Run outside the auth callback (supabase-js holds a lock while it runs).
    setTimeout(() => onSession(userId, session?.user.email ?? null), 0);
  });

  window.addEventListener("online", () => engine?.wake());
  // A1: a tab that stays open catches up with the account before the user edits in it, so it
  // doesn't save over another device's newer changes with an old copy.
  let lastWake = 0;
  const catchUp = () => {
    // Coming back fires several of these events at once; one look is enough.
    if (document.visibilityState !== "visible" || Date.now() - lastWake < 3_000) return;
    lastWake = Date.now();
    engine?.wake();
  };
  document.addEventListener("visibilitychange", () => {
    // Phones pause a page soon after it's hidden, so a change made just before is saved right away.
    if (document.visibilityState === "hidden") engine?.flush();
    else catchUp();
  });
  window.addEventListener("pagehide", () => engine?.flush());
  window.addEventListener("pageshow", catchUp);
  window.addEventListener("focus", catchUp);
  setInterval(catchUp, CATCH_UP_INTERVAL_MS);
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  if (!isValidEmail(email)) return "invalid";
  if (password.length < MIN_PASSWORD_LENGTH) return "weak-password";
  try {
    const { data, error } = await sb.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: redirectTo() },
    });
    if (error) return mapError(error);
    // With email confirmation on, an existing email comes back with no identities.
    if (data.user && (data.user.identities?.length ?? 0) === 0) return "exists";
    return data.session ? "ok" : "check-email";
  } catch (e) {
    return mapError(e as Error);
  }
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  if (!isValidEmail(email) || !password) return "invalid";
  try {
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    return mapError(error);
  } catch (e) {
    return mapError(e as Error);
  }
}

export async function resendConfirmation(email: string): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  try {
    const { error } = await sb.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: redirectTo() } });
    return error ? mapError(error) : "check-email";
  } catch (e) {
    return mapError(e as Error);
  }
}

export async function sendPasswordReset(email: string): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  if (!isValidEmail(email)) return "invalid";
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo() });
    return error ? mapError(error) : "check-email";
  } catch (e) {
    return mapError(e as Error);
  }
}

export async function setNewPassword(password: string): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  if (password.length < MIN_PASSWORD_LENGTH) return "weak-password";
  try {
    const { error } = await sb.auth.updateUser({ password });
    if (!error) useSyncUi.setState({ recovering: false });
    return mapError(error);
  } catch (e) {
    return mapError(e as Error);
  }
}

export function syncNow(): Promise<void> {
  return engine?.syncNow() ?? Promise.resolve();
}

export function resolveChoice(keep: "device" | "account"): Promise<boolean> {
  return engine?.resolveChoice(keep) ?? Promise.resolve(false);
}

async function endSession(): Promise<void> {
  engine?.stop();
  useAppStore.getState().setAuthSession(null);
  try {
    await getSupabase()?.auth.signOut({ scope: "local" });
  } catch {
    // Offline: the local session is cleared anyway.
  }
}

/** Sign out. Local data stays. Returns false if some changes may not have reached the account. */
export async function signOut(): Promise<boolean> {
  const synced = (await engine?.flushBeforeSignOut()) ?? true;
  await endSession();
  return synced;
}

/** "Cancel" on "Which data do you want to keep?": nothing changes; the user is signed out. */
export async function cancelChoiceAndSignOut(): Promise<void> {
  engine?.cancelChoice();
  await endSession();
}

/** Delete the login and the account's saved copy. Data on this device stays. */
export async function deleteAccount(): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return "unavailable";
  try {
    const { error } = await sb.rpc("delete_my_account");
    if (error) return mapError(error as unknown as Error);
  } catch (e) {
    return mapError(e as Error);
  }
  await endSession();
  return "ok";
}

export function exportMyData(): void {
  const now = new Date();
  downloadJson(exportFileName("this-device", now), buildExport(useAppStore.getState(), "this-device", now));
}

/** Plain-language message for a result, or null when there's nothing to say. */
export function authMessage(result: AuthResult): string | null {
  switch (result) {
    case "ok":
      return null;
    case "check-email":
      return "Check your email for a link to continue.";
    case "exists":
      return "That email already has an account. Sign in instead.";
    case "wrong-password":
      return "Email or password is incorrect. If you haven't created an account yet, sign up first.";
    case "not-authorized":
      return "This email can't receive sign-up emails yet.";
    case "unconfirmed":
      return "Your email isn't confirmed yet. Open the link we sent you, or send a new one.";
    case "weak-password":
      return `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`;
    case "invalid":
      return "Enter a valid email and password.";
    case "rate-limited":
      return "Too many tries. Please wait a bit and try again.";
    case "offline":
      return "Can't reach the server right now. Your data is safe on this device.";
    case "unavailable":
      return "Accounts aren't available in this version of the app.";
    default:
      return "Something went wrong. Try again.";
  }
}
