import { persistedSetting } from "@/lib/persistedSetting";

/**
 * The last complete answer of the shared show calendar: when, and the account, country and follows
 * it was for (Core's `showCalendarKey`). Home asks again a day later, or sooner once this is
 * forgotten. Null when nothing holds the next visit off. Never synced: each phone keeps its own shows.
 */
export const calendarCheck = persistedSetting<{ at: number; key: string } | null>({
  key: "shows.calendarCheck",
  read: (stored) => {
    if (stored === null) return null;
    try {
      const { at, key } = JSON.parse(stored) as { at?: unknown; key?: unknown };
      return typeof at === "number" && typeof key === "string" ? { at, key } : null;
    } catch {
      return null;
    }
  },
  write: (value) => (value === null ? null : JSON.stringify(value)),
  equals: (a, b) => a?.at === b?.at && a?.key === b?.key,
});

/** The next visit asks: the saved shows may no longer be what the last answer left. */
export const forgetCalendarCheck = (): void => calendarCheck.set(null);
