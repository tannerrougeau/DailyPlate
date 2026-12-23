import { ArrowLeft } from "lucide-react";
import { AccountSignupSection } from "@/components/AccountSignupSection";
import { useAppStore } from "@/store/useAppStore";
import { useSyncUi } from "@/sync/syncEngine";

type LoginScreenProps = {
  onBack: () => void;
  onCreateAccount: () => void;
};

/** "I already have an account": sign in and the account's data comes down to this device. */
export function LoginScreen({ onBack, onCreateAccount }: LoginScreenProps) {
  const authSession = useAppStore((s) => s.authSession);
  const status = useSyncUi((s) => s.status);

  return (
    <div className="min-h-dvh bg-[#f5f5f4] px-4 pb-10 pt-8">
      <div className="mx-auto max-w-lg">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 flex min-h-[44px] items-center gap-2 rounded-xl px-2 text-sm font-semibold text-slate-600 hover:bg-white/80"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back
        </button>

        <div className="rounded-3xl border border-slate-200/80 bg-white px-6 py-10 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Welcome back</h1>
          {authSession ? (
            <div className="mt-4 space-y-3 text-base leading-relaxed text-slate-600" role="status">
              <p>Signed in as {authSession.email}.</p>
              {status === "syncing" || status === "pending" ? (
                <p>Getting your plans…</p>
              ) : status === "notSynced" ? (
                <p>Can't reach the server right now. We'll keep trying; you can also start a plan on this device.</p>
              ) : (
                <p>Your account doesn't have a plan yet. Create one and it will be saved to your account.</p>
              )}
            </div>
          ) : (
            <>
              <p className="mt-2 text-base leading-relaxed text-slate-600">
                Sign in to pick up your meal plans and preferences.
              </p>
              <div className="mt-6">
                <AccountSignupSection initialMode="signin" title="" bare />
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-sm text-slate-600">
          New to DailyPlate?{" "}
          <button
            type="button"
            onClick={onCreateAccount}
            className="font-semibold text-[#2563EB] underline-offset-2 hover:underline"
          >
            Create your plan
          </button>
        </p>
      </div>
    </div>
  );
}
