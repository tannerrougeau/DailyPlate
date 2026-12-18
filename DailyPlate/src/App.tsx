import { useEffect, useState } from "react";
import { AddToHomeScreenBanner } from "@/components/AddToHomeScreenBanner";
import { UpdateBanner } from "@/components/UpdateBanner";
import { PendingBarcodeNotice } from "@/components/PendingBarcodeNotice";
import { BottomNav } from "@/components/BottomNav";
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
import { ACCOUNT_CHECK_TIMEOUT_MS, accountGate } from "@/sync/accountGate";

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

  useEffect(() => {
    const persistApi = useAppStore.persist;
    const sync = () => useAppStore.getState().ensureTodaySynced();
    if (persistApi.hasHydrated()) sync();
    return persistApi.onFinishHydration(sync);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [nav]);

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
      <AccountSheets />
    </div>
  );
}
