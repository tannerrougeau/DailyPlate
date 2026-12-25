import { useEffect, useState } from "react";
import { AddToHomeScreenBanner } from "@/components/AddToHomeScreenBanner";
import { UpdateBanner } from "@/components/UpdateBanner";
import { PendingBarcodeNotice } from "@/components/PendingBarcodeNotice";
import { BottomNav } from "@/components/BottomNav";
import { DislikeUndoToast } from "@/components/DislikeUndoToast";
import { ConfirmHost } from "@/components/ConfirmHost";
import { SideNav } from "@/components/SideNav";
import { GroceryScreen } from "@/screens/GroceryScreen";
import { PlanScreen } from "@/screens/PlanScreen";
import { OnboardingFlow } from "@/onboarding/OnboardingFlow";
import { GuideScreen } from "@/screens/GuideScreen";
import { RecipesScreen } from "@/screens/RecipesScreen";
import { LoginScreen } from "@/screens/LoginScreen";
import { TodayScreen } from "@/screens/TodayScreen";
import { useAppStore } from "@/store/useAppStore";
import { AccountSheets } from "@/components/AccountSheets";
import { accountsAvailable } from "@/sync/supabase";
import { useSyncUi } from "@/sync/syncEngine";
import { syncNow } from "@/sync/account";
import { ACCOUNT_CHECK_TIMEOUT_MS, accountGate, autoPlanReady, caughtUp } from "@/sync/accountGate";
import { appTodayKey } from "@/utils/date";
import { watchSheets } from "@/utils/scrollLock";

export default function App() {
  const nav = useAppStore((s) => s.nav);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const [showLogin, setShowLogin] = useState(false);
  const userId = useAppStore((s) => s.authSession?.userId ?? null);
  const syncStatus = useSyncUi((s) => s.status);
  const checkedAccount = useSyncUi((s) => s.checkedAccount);
  const [checkTimedOut, setCheckTimedOut] = useState<string | null>(null);
  const gate = accountGate(
    userId != null,
    onboardingComplete === true,
    { status: syncStatus, checkedAccount },
    checkTimedOut != null && checkTimedOut === userId,
  );

  // A1: a slow connection can't keep a new device on "Checking your account…".
  useEffect(() => {
    if (gate !== "checking" || !userId) return;
    const id = setTimeout(() => setCheckTimedOut(userId), ACCOUNT_CHECK_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [gate, userId]);

  const [hydrated, setHydrated] = useState(() => useAppStore.persist.hasHydrated());
  useEffect(() => {
    const persistApi = useAppStore.persist;
    const sync = () => {
      useAppStore.getState().ensureTodaySynced();
      setHydrated(true);
    };
    if (persistApi.hasHydrated()) sync();
    return persistApi.onFinishHydration(sync);
  }, []);

  // D12: plan today when it has no plan, on open and when coming back to the app (a new day).
  // A signed-in device waits for its first sync (another device may have planned today), but at
  // most ACCOUNT_CHECK_TIMEOUT_MS, so offline or a stuck sync never leaves Today empty.
  const [planWaitOver, setPlanWaitOver] = useState(false);
  const appReady = hydrated && onboardingComplete === true && gate === "app";
  useEffect(() => {
    if (!appReady || planWaitOver) return;
    const id = setTimeout(() => setPlanWaitOver(true), ACCOUNT_CHECK_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [appReady, planWaitOver]);
  const canAutoPlan =
    appReady && autoPlanReady(userId != null, { status: syncStatus, checkedAccount }, planWaitOver);
  useEffect(() => {
    if (!canAutoPlan) return;
    let stopped = false;
    const plan = () => {
      if (stopped || document.visibilityState === "hidden") return;
      const s = useAppStore.getState();
      s.ensureTodaySynced();
      s.planTodayIfEmpty();
      // Q3, once: recipes disliked before dislikes removed planned meals come off now.
      s.sweepDislikedFromPlan();
    };
    plan();
    // A1: a tab left open looks at the account before it plans the new day, so its own plan
    // doesn't land on a day another device already has.
    const run = () => {
      if (document.visibilityState === "hidden") return;
      useAppStore.getState().ensureTodaySynced();
      void caughtUp(userId != null, syncNow).then(plan);
    };
    document.addEventListener("visibilitychange", run);
    // D14: an app left open rolls over to the new day, and plans it, at 2 am.
    const id = window.setInterval(() => {
      if (useAppStore.getState().todayDateKey !== appTodayKey()) run();
    }, 60_000);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", run);
      window.clearInterval(id);
    };
  }, [canAutoPlan, userId]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [nav]);

  // While any sheet is open, the screen behind it stays still.
  useEffect(() => watchSheets(), []);

  if (showLogin && onboardingComplete !== true) {
    return (
      <div className="min-h-dvh bg-cream">
        <AddToHomeScreenBanner />
        <LoginScreen
          onBack={() => setShowLogin(false)}
          onCreateAccount={() => setShowLogin(false)}
        />
        <AccountSheets />
      </div>
    );
  }

  if (gate === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-cream px-6">
        <p className="text-base text-slate-600" role="status">
          Checking your account…
        </p>
      </div>
    );
  }

  if (onboardingComplete !== true) {
    return (
      <div className="min-h-dvh bg-cream">
        <AddToHomeScreenBanner />
        {gate === "onboardingOffline" && (
          <p className="mx-auto max-w-lg px-4 pt-4 text-sm text-slate-600" role="status">
            Couldn't reach your account. If you've used DailyPlate elsewhere, you'll be asked which data to
            keep once you're back online.
          </p>
        )}
        <OnboardingFlow
          onLogin={accountsAvailable() ? () => setShowLogin(true) : undefined}
          onFinish={(result) => useAppStore.getState().completeOnboarding(result)}
        />
        <AccountSheets />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-cream">
      <UpdateBanner />
      <AddToHomeScreenBanner />
      <PendingBarcodeNotice />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <SideNav />
      <main id="main" className="lg:pl-56">
        {nav === "today" && <TodayScreen />}
        {nav === "plan" && <PlanScreen />}
        {nav === "recipes" && <RecipesScreen />}
        {nav === "grocery" && <GroceryScreen />}
        {nav === "guide" && <GuideScreen />}
      </main>
      <BottomNav />
      <DislikeUndoToast />
      <ConfirmHost />
      <AccountSheets />
    </div>
  );
}
