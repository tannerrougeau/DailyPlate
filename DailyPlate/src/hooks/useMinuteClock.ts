import { useEffect, useState } from "react";

/**
 * The current time, refreshed every minute and whenever the app comes back on screen (D11:
 * meals become assumed as the day goes on). A phone pauses timers while the app is in the
 * background, so without the refresh a morning clock lingered until the next tick.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const onVisible = () => {
      if (document.visibilityState !== "hidden") tick();
    };
    const id = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, []);
  return now;
}
