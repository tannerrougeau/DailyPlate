/** Build info for Settings and the Dev panel. Falls back when the build-time values aren't defined (tests). */
export const BUILD_INFO = {
  version: typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev",
  commit: typeof __BUILD_COMMIT__ !== "undefined" ? __BUILD_COMMIT__ : "unknown",
  date: typeof __BUILD_DATE__ !== "undefined" ? __BUILD_DATE__ : "",
};

/** Settings: "Version Dec 22, 2026, 3:04 PM · 5d778eb", so the running build is easy to tell apart. */
export function versionLabel(info: { commit: string; date: string } = BUILD_INFO, locale?: string): string {
  const d = info.date ? new Date(info.date) : null;
  const when =
    d && !Number.isNaN(d.getTime())
      ? d.toLocaleString(locale, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
      : "dev build";
  return `Version ${when} · ${info.commit.slice(0, 7)}`;
}
