import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { MIN_PASSWORD_LENGTH } from "@/sync/account";

const inputClass =
  "min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white py-2 pl-4 pr-14 text-base text-slate-900 outline-none focus:border-[#2563EB]";

/** A password input with a show/hide button. Hidden by default. */
export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  describedBy,
  initiallyShown = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "new-password" | "current-password";
  placeholder?: string;
  describedBy?: string;
  initiallyShown?: boolean;
}) {
  const [shown, setShown] = useState(initiallyShown);
  return (
    <div className="relative">
      <input
        type={shown ? "text" : "password"}
        aria-label={label}
        aria-describedby={describedBy}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? label}
        className={inputClass}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute inset-y-0 right-1 flex min-w-[48px] items-center justify-center rounded-xl text-slate-500 hover:text-slate-800"
      >
        {shown ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
      </button>
    </div>
  );
}

export type PasswordPairProblem = "short" | "mismatch" | null;

/** Why a new password and its confirmation can't be used yet, or null when they can. */
export function passwordPairProblem(password: string, confirm: string): PasswordPairProblem {
  if (password.length < MIN_PASSWORD_LENGTH) return "short";
  if (password !== confirm) return "mismatch";
  return null;
}

export function passwordPairMessage(problem: PasswordPairProblem): string | null {
  if (problem === "short") return `At least ${MIN_PASSWORD_LENGTH} characters`;
  if (problem === "mismatch") return "Passwords don't match";
  return null;
}

/** "Password" + "Confirm password", for sign-up and setting a new password. */
export function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  firstLabel = "Password",
}: {
  password: string;
  confirm: string;
  onPassword: (value: string) => void;
  onConfirm: (value: string) => void;
  firstLabel?: string;
}) {
  const hintId = useId();
  // Say nothing until the user has typed something.
  const hint = password || confirm ? passwordPairMessage(passwordPairProblem(password, confirm)) : null;
  return (
    <>
      <PasswordField
        label={firstLabel}
        value={password}
        onChange={onPassword}
        autoComplete="new-password"
        placeholder={`${firstLabel} (${MIN_PASSWORD_LENGTH}+ characters)`}
      />
      <PasswordField
        label="Confirm password"
        value={confirm}
        onChange={onConfirm}
        autoComplete="new-password"
        describedBy={hint ? hintId : undefined}
      />
      {hint && (
        <p id={hintId} className="-mt-1 text-sm text-slate-600" aria-live="polite">
          {hint}
        </p>
      )}
    </>
  );
}
