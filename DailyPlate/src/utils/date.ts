export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** D14: the app's day starts at 2 am local time. */
export const DAY_START_HOUR = 2;

/** D14: the app's day at `now`: between midnight and 2 am it is still the previous day. */
export function appDay(now: Date = new Date()): Date {
  const d = new Date(now);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return d;
}

/** D14: today's key; between midnight and 2 am, the previous day's. */
export function appTodayKey(now: Date = new Date()): string {
  return toDateKey(appDay(now));
}

/** D15: how far Today's arrows go each way. */
export const DAYS_EACH_WAY = 7;

/** D15: the day `by` days from `key`, or null past the ends. */
export function stepDay(key: string, by: number, todayKey: string): string | null {
  const today = fromDateKey(todayKey);
  const next = toDateKey(addDays(fromDateKey(key), by));
  return next < toDateKey(addDays(today, -DAYS_EACH_WAY)) || next > toDateKey(addDays(today, DAYS_EACH_WAY)) ? null : next;
}

/** Compare YYYY-MM-DD keys (lexicographic order matches chronological). */
export function isDateKeyOnOrAfter(dateKey: string, otherKey: string): boolean {
  return dateKey >= otherKey;
}

export function isDateKeyBefore(dateKey: string, otherKey: string): boolean {
  return dateKey < otherKey;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day + 6) % 7;
  return addDays(d, -diff);
}

export function endOfWeek(date: Date): Date {
  return addDays(startOfWeek(date), 6);
}

export function weekDateKeys(anchor: Date): string[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => toDateKey(addDays(start, i)));
}

export function monthGridDates(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function dateKeysForRange(start: Date, dayCount: number): string[] {
  const n = Math.max(1, Math.round(dayCount));
  return Array.from({ length: n }, (_, i) => toDateKey(addDays(start, i)));
}

export function dateKeysInclusive(a: string, b: string): string[] {
  const startKey = a < b ? a : b;
  const endKey = a < b ? b : a;
  const keys: string[] = [];
  let cursor = fromDateKey(startKey);
  while (toDateKey(cursor) <= endKey) {
    keys.push(toDateKey(cursor));
    cursor = addDays(cursor, 1);
  }
  return keys;
}

export function previousWeekStart(today = appDay()): Date {
  return startOfWeek(addDays(today, -7));
}

export function isWeekOlderThanPrevious(weekStart: Date, today = appDay()): boolean {
  return toDateKey(startOfWeek(weekStart)) < toDateKey(previousWeekStart(today));
}

export function isPreviousCalendarWeek(weekStart: Date, today = appDay()): boolean {
  return toDateKey(startOfWeek(weekStart)) === toDateKey(previousWeekStart(today));
}

export function clampWeekStart(weekStart: Date, today = appDay()): Date {
  const earliest = previousWeekStart(today);
  if (toDateKey(startOfWeek(weekStart)) < toDateKey(earliest)) return earliest;
  return startOfWeek(weekStart);
}

export function monthHasVisibleWeeks(anchor: Date, today = appDay()): boolean {
  const weeks = monthGridDates(anchor);
  for (let i = 0; i < weeks.length; i += 7) {
    if (!isWeekOlderThanPrevious(weeks[i]!, today)) return true;
  }
  return false;
}

/** Previous week plus `futureWeeks` ahead. Default 5 future weeks = 6 visible weeks. */
export function rollingVisibleWeeks(today = appDay(), futureWeeks = 5): Date[][] {
  const start = previousWeekStart(today);
  const weeks: Date[][] = [];
  for (let i = 0; i < futureWeeks + 1; i += 1) {
    const weekStart = addDays(start, i * 7);
    weeks.push(Array.from({ length: 7 }, (_, d) => addDays(weekStart, d)));
  }
  return weeks;
}

export function weekRangeLabel(week: Date[]): string {
  const start = week[0]!;
  const end = week[6] ?? week[week.length - 1]!;
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (start.getMonth() === end.getMonth()) {
    return `${fmt(start)} – ${end.getDate()}`;
  }
  return `${fmt(start)} – ${fmt(end)}`;
}

/** Month heading when a week starts a new month, or for the first visible week. */
export function weekMonthHeading(week: Date[], isFirst: boolean): string | null {
  const firstOfMonth = week.find((d) => d.getDate() === 1);
  if (firstOfMonth) {
    return firstOfMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }
  if (isFirst) {
    return week[0]!.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }
  return null;
}

