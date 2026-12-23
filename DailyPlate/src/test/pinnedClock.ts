/**
 * Import this FIRST in a test file that reads today's date: "now" is pinned before any other
 * module loads (the store captures today when it's created), and again before each test, so a
 * result never depends on the real date, the time of day, or a run crossing midnight.
 * Only Date is faked; timers run as usual. A test can still pin its own time with vi.useFakeTimers.
 */
import { afterAll, beforeEach, vi } from "vitest";

/** The day the test fixtures are built around: Monday 14 Dec 2026, noon. */
export const TEST_NOW = new Date(2026, 11, 14, 12, 0, 0);

const pin = () => vi.useFakeTimers({ now: TEST_NOW, toFake: ["Date"] });

pin();
beforeEach(pin);
afterAll(() => vi.useRealTimers());
