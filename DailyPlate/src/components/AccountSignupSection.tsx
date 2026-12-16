import { useState } from "react";
import { accountsAvailable } from "@/sync/supabase";
import { NewPasswordFields, PasswordField, passwordPairProblem } from "@/components/PasswordField";
import {
  authMessage,
  resendConfirmation,
  sendPasswordReset,
  signIn,
  signUp,
  type AuthResult,
} from "@/sync/account";

type Mode = "signup" | "signin" | "forgot";

export const PRIVACY_NOTE =
  "Creating an account saves a copy of your DailyPlate data (profile, plans, logs, recipes, foods and settings) to our database so it can follow you to other devices. Your data is stored in your private account. Other users can't see it. DailyPlate's developer can access stored data only to run and fix the service, and it's never sold or shared. Scan photos stay on this device. You can export or delete it any time in Settings → Account.";

const inputClass =
  "min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-base text-slate-900 outline-none focus:border-[#2563EB]";

/** Sign up, sign in, or reset a password. Used in Settings and on the "log in" screen. */
export function AccountSignupSection({
  title,
  initialMode = "signup",
  bare = false,
}: {
  title?: string;
  initialMode?: Mode;
  /** No card frame (when the parent already draws one). */
  bare?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [result, setResult] = useState<AuthResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (!accountsAvailable()) {
    return (
      <section className={bare ? "space-y-2" : "space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-4"}>
        <h3 className="text-lg font-semibold text-slate-900">Account</h3>
        <p className="text-sm text-slate-600">
          Accounts aren't available in this version of the app. Everything is saved on this device.
        </p>
      </section>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const r =
      mode === "signup"
        ? await signUp(email, password)
        : mode === "signin"
          ? await signIn(email, password)
          : await sendPasswordReset(email);
    setBusy(false);
    setResult(r);
  }

  async function handleResend() {
    setBusy(true);
    setResult(await resendConfirmation(email));
    setBusy(false);
  }

  const switchTo = (next: Mode) => {
    setMode(next);
    setResult(null);
    setConfirm("");
  };

  const heading =
    title ?? (mode === "signup" ? "Save your account" : mode === "signin" ? "Sign in" : "Reset your password");
  const message = result ? authMessage(result) : null;
  const sent = result === "check-email";

  return (
    <section className={bare ? "space-y-3" : "space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4"}>
      {heading && <h3 className="text-lg font-semibold text-slate-900">{heading}</h3>}
      {mode === "signup" && (
        <p className="text-sm text-slate-600">
          Sign up with your email to keep your plans and logs on all your devices. DailyPlate also works
          without an account.
        </p>
      )}
      {mode === "forgot" && (
        <p className="text-sm text-slate-600">We'll email you a link to set a new password.</p>
      )}

      {sent ? (
        <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
          {mode === "forgot"
            ? `If ${email.trim()} has an account, a reset link is on its way.`
            : `We sent a link to ${email.trim()}. Open it to confirm your email, then sign in.`}
        </p>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <input
            type="email"
            autoComplete="email"
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={inputClass}
          />
          {mode === "signup" && (
            <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
          )}
          {mode === "signin" && (
            <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
          )}
          {mode === "signup" && <p className="text-xs leading-relaxed text-slate-500">{PRIVACY_NOTE}</p>}
          {message && (
            <p className="text-sm text-red-700" role="alert">
              {message}
            </p>
          )}
          {result === "unconfirmed" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResend()}
              className="text-sm font-semibold text-[#2563EB] underline-offset-2 hover:underline"
            >
              Resend confirmation email
            </button>
          )}
          <button
            type="submit"
            disabled={busy || (mode === "signup" && passwordPairProblem(password, confirm) !== null)}
            className="min-h-[48px] w-full rounded-2xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {mode === "signup" ? "Create account" : mode === "signin" ? "Sign in" : "Send reset link"}
          </button>
        </form>
      )}

      <div className="flex flex-col gap-1">
        {mode !== "signin" && (
          <button type="button" onClick={() => switchTo("signin")} className={linkClass}>
            {mode === "signup" ? "I already have an account — sign in" : "Back to sign in"}
          </button>
        )}
        {mode === "signin" && (
          <>
            <button type="button" onClick={() => switchTo("forgot")} className={linkClass}>
              Forgot password?
            </button>
            <button type="button" onClick={() => switchTo("signup")} className={linkClass}>
              Need an account? Sign up
            </button>
          </>
        )}
      </div>
    </section>
  );
}

const linkClass = "w-full text-sm font-medium text-slate-500 underline-offset-2 hover:underline";
