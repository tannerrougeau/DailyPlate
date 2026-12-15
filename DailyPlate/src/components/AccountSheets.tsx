import { useState } from "react";
import { useSyncUi } from "@/sync/syncEngine";
import type { DataSummary } from "@/sync/syncDoc";
import {
  authMessage,
  cancelChoiceAndSignOut,
  MIN_PASSWORD_LENGTH,
  resolveChoice,
  setNewPassword,
  type AuthResult,
} from "@/sync/account";

/** Sheets the account system can open from anywhere in the app. */
export function AccountSheets() {
  const choice = useSyncUi((s) => s.choice);
  const recovering = useSyncUi((s) => s.recovering);
  if (choice) return <KeepWhichDataSheet local={choice.local} remote={choice.remote} />;
  if (recovering) return <ResetPasswordSheet />;
  return null;
}

function Sheet({ labelledBy, children }: { labelledBy: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-slate-900/40" aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="relative z-[91] max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        {children}
      </div>
    </div>
  );
}

const GOAL_LABEL: Record<string, string> = {
  lose: "Lose weight",
  maintain: "Maintain",
  gain: "Gain weight",
  health: "Eat healthier",
};

export function summaryLines(s: DataSummary): string[] {
  const lines: string[] = [];
  if (s.goal || s.calories) {
    const goal = s.goal ? (GOAL_LABEL[s.goal] ?? s.goal) : null;
    lines.push([goal, s.calories ? `${s.calories.toLocaleString()} kcal a day` : null].filter(Boolean).join(" · "));
  } else {
    lines.push("No profile yet");
  }
  lines.push(`${s.daysPlanned} ${s.daysPlanned === 1 ? "day" : "days"} planned`);
  lines.push(`${s.daysLogged} ${s.daysLogged === 1 ? "day" : "days"} with logs`);
  lines.push(`${s.customRecipes} custom ${s.customRecipes === 1 ? "recipe" : "recipes"}`);
  lines.push(`${s.savedFoods} saved ${s.savedFoods === 1 ? "food" : "foods"}`);
  if (s.lastChanged) lines.push(`Last changed ${new Date(s.lastChanged).toLocaleString()}`);
  return lines;
}

function KeepWhichDataSheet({ local, remote }: { local: DataSummary; remote: DataSummary }) {
  const [busy, setBusy] = useState(false);
  const pick = async (keep: "device" | "account") => {
    setBusy(true);
    await resolveChoice(keep);
    setBusy(false);
  };
  return (
    <Sheet labelledBy="keep-which-title">
      <h2 id="keep-which-title" className="text-xl font-bold text-slate-900">
        Which data do you want to keep?
      </h2>
      <p className="text-sm text-slate-600">
        This device and your account both have DailyPlate data. Pick one to keep; the other is replaced. A copy
        of the one being replaced is downloaded first, just in case.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ["device", "This device", local, "Keep this device's"],
            ["account", "Your account", remote, "Keep the account's"],
          ] as const
        ).map(([keep, label, summary, button]) => (
          <div key={keep} className="space-y-3 rounded-2xl border-2 border-slate-200 p-4">
            <h3 className="font-semibold text-slate-900">{label}</h3>
            <ul className="space-y-1 text-sm text-slate-600">
              {summaryLines(summary).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy}
              onClick={() => void pick(keep)}
              className="min-h-[48px] w-full rounded-2xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {button}
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void cancelChoiceAndSignOut()}
        className="min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700"
      >
        Cancel and sign out
      </button>
      <p className="text-xs text-slate-500">Cancel changes nothing on this device or in your account.</p>
    </Sheet>
  );
}

function ResetPasswordSheet() {
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<AuthResult | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(await setNewPassword(password));
    setBusy(false);
  };
  const message = result ? authMessage(result) : null;
  return (
    <Sheet labelledBy="reset-title">
      <h2 id="reset-title" className="text-xl font-bold text-slate-900">
        Set a new password
      </h2>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <input
          type="password"
          autoComplete="new-password"
          aria-label="New password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={`New password (${MIN_PASSWORD_LENGTH}+ characters)`}
          className="min-h-[48px] w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-base text-slate-900 outline-none focus:border-[#2563EB]"
        />
        {message && (
          <p className="text-sm text-red-700" role="alert">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="min-h-[48px] w-full rounded-2xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          Save password
        </button>
        <button
          type="button"
          onClick={() => useSyncUi.setState({ recovering: false })}
          className="w-full text-sm font-medium text-slate-500 underline-offset-2 hover:underline"
        >
          Not now
        </button>
      </form>
    </Sheet>
  );
}
