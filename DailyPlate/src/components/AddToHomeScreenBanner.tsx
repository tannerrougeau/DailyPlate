import { useEffect, useState } from "react";
import { Smartphone, X } from "lucide-react";

const STORAGE_KEY = "dailyplate-a2hs-dismissed";

function isInstalledPwa(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: fullscreen)").matches
    || window.matchMedia("(display-mode: minimal-ui)").matches;
  const iosStandalone = "standalone" in window.navigator && (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || Boolean(iosStandalone);
}

/** One short line for this device. */
export function homeScreenTip(userAgent: string): string {
  if (/iPhone|iPad|iPod/.test(userAgent)) return "Get the app: in Safari, tap Share, then Add to Home Screen.";
  if (/Android/.test(userAgent)) return "Get the app: in Chrome, tap ⋮, then Install app.";
  return "Get the app: open DailyPlate on your phone.";
}

export function AddToHomeScreenBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isInstalledPwa()) return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "1") return;
    } catch {
      /* ignore */
    }
    setVisible(true);
  }, []);

  if (!visible) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* ignore */
    }
    setVisible(false);
  }

  return (
    <div className="border-b border-sky-200 bg-sky-50 px-4 py-1.5">
      <div className="mx-auto flex max-w-lg items-center gap-3">
        <Smartphone className="h-5 w-5 shrink-0 text-sky-700" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug text-sky-950">{homeScreenTip(navigator.userAgent)}</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sky-800 hover:bg-sky-100"
          aria-label="Dismiss add to home screen tip"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
