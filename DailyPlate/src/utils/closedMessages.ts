/**
 * Q7: messages at the top of Today can be closed with ✕. A closed message stays away for about a
 * week, then may come back. Saved on this device only, as message key → when it was closed.
 */
export type ClosedMessages = Record<string, string>;

export const MESSAGE_REST_DAYS = 7;
const REST_MS = MESSAGE_REST_DAYS * 24 * 60 * 60 * 1000;

export function isMessageClosed(closed: ClosedMessages | undefined, key: string, now: Date = new Date()): boolean {
  const at = Date.parse(closed?.[key] ?? "");
  if (Number.isNaN(at)) return false;
  const age = now.getTime() - at;
  return age >= 0 && age < REST_MS;
}

/** Close a message now, dropping entries that have run out. */
export function closeMessageIn(closed: ClosedMessages | undefined, key: string, now: Date = new Date()): ClosedMessages {
  const current = Object.entries(closed ?? {}).filter(([k]) => isMessageClosed(closed, k, now));
  return { ...Object.fromEntries(current), [key]: now.toISOString() };
}
